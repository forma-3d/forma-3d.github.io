#!/usr/bin/env python3
"""Forma: маленький локальный сервер. Нужен только Python, ставить ничего не надо.

Слушает только 127.0.0.1. Ключи лежат в ~/.config/forma/keys.json (доступ только
вам) и уходят лишь на ту платформу, которой принадлежат.
"""
import argparse
import http.client
import ipaddress
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from providers import BY_ID, NOT_CHAT, PROVIDERS

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
PORT = 47813
HOME = Path.home()
CONFIG = Path(os.environ.get("FORMA_CONFIG") or Path(os.environ.get("XDG_CONFIG_HOME") or HOME / ".config") / "forma")
DATA = Path(os.environ.get("FORMA_DATA") or Path(os.environ.get("XDG_DATA_HOME") or HOME / ".local/share") / "forma" / "data")
PROJECTS = DATA / "projects"
TOKEN = secrets.token_urlsafe(24)
MAX_BODY = 200 * 1024 * 1024
UA = "Forma/1.0"
MIME = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8",
}
last_seen = time.time()
store_lock = threading.Lock()


# ---------- файлы ----------

def read_json(path, default):
    try:
        return json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return default


def write_private(path, data):
    """Пишет файл целиком и сразу с правами «только владелец»."""
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(4)}")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def write_json(path, obj):
    write_private(path, json.dumps(obj, ensure_ascii=False).encode("utf-8"))


def keys():
    return read_json(CONFIG / "keys.json", {})


def settings():
    return read_json(CONFIG / "settings.json", {})


def safe_name(name, fallback="модель"):
    name = re.sub(r'[\x00-\x1f/\\:*?"<>|]+', " ", str(name or "")).strip(" .")
    return re.sub(r"\s+", " ", name)[:60] or fallback


def downloads_dir():
    try:
        out = subprocess.run(["xdg-user-dir", "DOWNLOAD"], capture_output=True, text=True, timeout=3).stdout.strip()
        if out and Path(out).is_dir():
            return Path(out)
    except (OSError, subprocess.SubprocessError):
        pass
    path = HOME / "Downloads"
    path.mkdir(exist_ok=True)
    return path


# ---------- запросы к ИИ ----------

class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Не ходим по перенаправлениям, чтобы ключ не ушёл на чужой адрес."""
    def redirect_request(self, *args, **kwargs):
        return None


class KeepAliveConnection(http.client.HTTPSConnection):
    """Пока модель думает, данных нет. Проверки связи не дают роутеру закрыть тихое соединение."""
    def connect(self):
        super().connect()
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        for name, value in (("TCP_KEEPIDLE", 20), ("TCP_KEEPINTVL", 20), ("TCP_KEEPCNT", 6)):
            if hasattr(socket, name):
                self.sock.setsockopt(socket.IPPROTO_TCP, getattr(socket, name), value)


class KeepAliveHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(KeepAliveConnection, req, context=self._context)


opener = urllib.request.build_opener(NoRedirect, KeepAliveHandler)


class UserError(Exception):
    def __init__(self, text, detail="", status=0):
        super().__init__(text)
        self.text, self.detail, self.status = text, detail, status


def check_custom_url(url):
    url = str(url or "").strip().rstrip("/")
    url = re.sub(r"/chat/completions$", "", url)
    p = urllib.parse.urlsplit(url)
    if p.scheme not in ("http", "https") or not p.hostname or p.username or p.query or p.fragment:
        raise UserError("Адрес должен выглядеть так: http://localhost:11434/v1")
    if p.scheme == "http":
        host = p.hostname
        local = host == "localhost" or host.endswith((".local", ".localhost"))
        try:
            local = local or ipaddress.ip_address(host).is_private
        except ValueError:
            pass
        if not local:
            raise UserError("Для сайтов в интернете нужен адрес с https://, иначе ключ могут перехватить.")
    return url


def access(pid):
    """Возвращает (описание платформы, адрес, ключ)."""
    p = BY_ID.get(pid)
    if not p:
        raise UserError("Не знаю такой платформы.")
    key = keys().get(pid, "")
    base = p["base"] or settings().get("custom_url", "")
    if pid == "custom":
        if not base:
            raise UserError("Сначала укажите адрес модели.")
    elif not key:
        raise UserError(f"Нет ключа для {p['name']}. Добавьте его в разделе «API-ключи».", status=401)
    return p, base, key


def call(p, base, key, path, body=None, timeout=30, retry=True):
    headers = {"User-Agent": UA, "Accept": "application/json"}
    if p.get("kind") == "anthropic":
        headers.update({"x-api-key": key, "anthropic-version": "2023-06-01"})
    elif key:
        headers["Authorization"] = f"Bearer {key}"
    if p["id"] == "openrouter":
        headers["X-Title"] = "Forma"
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(base + path, data=data, headers=headers)
    t0 = time.monotonic()
    try:
        return opener.open(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        try:
            raw = e.read(20000).decode("utf-8", "replace")
        except (OSError, http.client.HTTPException):
            raw = ""
        raise explain(p, e.code, raw) from None
    except (urllib.error.URLError, OSError, http.client.HTTPException) as e:
        cause = getattr(e, "reason", e)
        slow = isinstance(cause, TimeoutError)
        if retry and not slow and p["id"] != "custom":
            time.sleep(1)
            return call(p, base, key, path, body, timeout, retry=False)
        sec = round(time.monotonic() - t0)
        reason = f"{type(cause).__name__}: {cause} (через {sec} с)"
        if p["id"] == "custom":
            raise UserError("Модель не отвечает. Проверьте, что программа с ней запущена и адрес верный.", reason) from None
        if sec >= 10:
            raise UserError(f"{p['name']} не ответил за {sec} с. Попробуйте ещё раз или возьмите модель побыстрее.", reason) from None
        raise UserError(f"Не получилось связаться с {p['name']}. Проверьте интернет.", reason) from None
    except ValueError as e:
        raise UserError("Ключ содержит недопустимые символы. Скопируйте его ещё раз.", str(e)[:0]) from None


def error_text(raw):
    try:
        j = json.loads(raw)
        if isinstance(j, list) and j:
            j = j[0]
        e = j.get("error", j) if isinstance(j, dict) else j
        if isinstance(e, dict):
            meta = e.get("metadata") if isinstance(e.get("metadata"), dict) else {}
            text = e.get("message") or e.get("detail") or json.dumps(e, ensure_ascii=False)
            return f"{text} {meta.get('raw') or ''}".strip()[:600]
        return str(e)[:600]
    except ValueError:
        return re.sub(r"<[^>]+>", " ", raw).strip()[:300]


def explain(p, code, raw):
    detail = error_text(raw)
    low = detail.lower()
    name = p["name"]
    if "location is not supported" in low or "unsupported_country" in low or "not available in your" in low:
        text = f"{name} не работает в вашей стране. Попробуйте другую платформу, например OpenRouter."
    elif code == 401 or "api key not valid" in low or "valid api key" in low or "invalid api key" in low or "incorrect api key" in low or "api_key_invalid" in low:
        text = f"Ключ {name} не подошёл. Скопируйте его ещё раз целиком, без пробелов."
    elif code == 402 or "insufficient" in low or "credit balance" in low:
        text = f"На счёте {name} нет денег. Выберите бесплатную модель или другую платформу."
    elif code == 403:
        text = f"{name} не пускает к этой модели. Выберите другую модель или проверьте ключ."
    elif code == 404:
        text = "Этой модели больше нет. Выберите другую в списке."
    elif code == 413 or "too large" in low or "context length" in low:
        text = "Запрос слишком большой для этой модели. Возьмите другую модель или упростите сцену."
    elif code == 429:
        text = "Бесплатный лимит на сейчас закончился. Подождите минуту или выберите другую модель."
    elif code in (500, 502, 503, 504, 529):
        text = f"{name} сейчас перегружен. Попробуйте ещё раз или возьмите другую модель."
    else:
        text = f"{name} вернул ошибку {code}."
    return UserError(text, detail, code)


def list_models(pid):
    p, base, key = access(pid)
    path = "/models?limit=1000" if p.get("kind") == "anthropic" else "/models"
    with call(p, base, key, path) as r:
        try:
            data = json.loads(r.read(30_000_000))
        except ValueError:
            raise UserError("По этому адресу отвечает не ИИ. Проверьте адрес.") from None
    items = data.get("data") if isinstance(data, dict) else data
    out, seen = [], set()
    for m in items if isinstance(items, list) else []:
        if not isinstance(m, dict) or not m.get("id"):
            continue
        mid = str(m["id"]).removeprefix("models/")
        if mid in seen or mid.startswith("~") or re.search(NOT_CHAT, mid, re.I):
            continue
        arch = m.get("architecture")
        if isinstance(arch, dict) and arch.get("output_modalities") not in (None, ["text"]):
            continue
        seen.add(mid)
        rule = p.get("free_models")
        free = rule == "all" or (isinstance(rule, list) and mid in rule) or \
            (rule == ":free" and (mid.endswith(":free") or mid == "openrouter/free"))
        name = str(m.get("display_name") or m.get("name") or mid).removeprefix("models/")
        name = re.sub(r"\s*\(free\)$", "", name)
        created = m.get("created") if isinstance(m.get("created"), (int, float)) else 0
        out.append({"id": mid, "name": name, "free": free, "best": mid in p["best"], "created": created})
    rank = {m: i for i, m in enumerate(p["best"])}
    out.sort(key=lambda m: (rank.get(m["id"], 99), not m["free"], -m["created"], m["id"]))
    return out


def verify_key(pid):
    """Проверяет ключ. У части платформ список моделей открыт всем, поэтому нужен отдельный запрос."""
    p, base, key = access(pid)
    how = p.get("check")
    if how == "chat":
        body = {"model": p["best"][0], "messages": [{"role": "user", "content": "hi"}], "max_tokens": 1}
        try:
            call(p, base, key, "/chat/completions", body, 60).close()
        except UserError as e:
            if e.status in (401, 403):
                raise UserError(f"Ключ {p['name']} не подошёл. Скопируйте его ещё раз целиком.", e.detail, e.status) from None
            if e.status not in (400, 404, 422, 429, 500, 502, 503, 504):
                raise
    elif how:
        call(p, base, key, how).close()
    return list_models(pid)


def sse(resp):
    """Разбирает поток server-sent events, отдаёт словари."""
    while True:
        line = resp.readline(4_000_000)
        if not line:
            return
        line = line.strip()
        if not line.startswith(b"data:"):
            continue
        data = line[5:].strip()
        if data == b"[DONE]":
            return
        try:
            item = json.loads(data)
        except ValueError:
            continue
        if isinstance(item, dict):
            yield item


def ask_model(p, base, key, path, model, body, effort):
    """Отправляет запрос с настройками размышлений. Что платформа не понимает, убирает по одному.
    Возвращает (ответ, удалось ли выставить глубину размышлений)."""
    extras = {}
    for prefix, extra in p.get("extra", {}).items():
        if model.startswith(prefix):
            extras.update(extra)
    levels = p.get("effort", {}).get(effort, [])
    tries = [body | extras | level for level in levels] + ([body | extras] if extras else []) + [body]
    for i, attempt in enumerate(tries):
        try:
            return call(p, base, key, path, attempt, None), not levels or i < len(levels)
        except UserError as e:
            if attempt is tries[-1] or e.status not in (400, 422) or e.text.startswith("Ключ"):
                raise


def chat(pid, model, system, prompt, effort=""):
    """Генератор событий: t - текст, r - размышления, x - глубина размышлений не меняется, d - конец."""
    p, base, key = access(pid)
    if p.get("kind") == "anthropic":
        body = {"model": model, "max_tokens": p["max_tokens"], "stream": True, "system": system,
                "messages": [{"role": "user", "content": prompt}]}
        resp, tuned = ask_model(p, base, key, "/messages", model, body, effort)
        if not tuned:
            yield {"x": 1}
        reason = ""
        with resp:
            for ev in sse(resp):
                kind = ev.get("type")
                if kind == "content_block_delta":
                    d = ev.get("delta") or {}
                    if d.get("type") == "text_delta":
                        yield {"t": d.get("text", "")}
                    else:
                        yield {"r": d.get("thinking") or ""}
                elif kind == "message_delta":
                    reason = (ev.get("delta") or {}).get("stop_reason") or reason
                elif kind == "error":
                    code = {"overloaded_error": 529, "rate_limit_error": 429}.get((ev.get("error") or {}).get("type"), 500)
                    raise explain(p, code, json.dumps(ev))
        yield {"d": {"max_tokens": "length", "refusal": "refusal"}.get(reason, "stop")}
        return

    body = {"model": model, "stream": True,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}]}
    for field in ("max_tokens", "max_completion_tokens"):
        if p.get(field):
            body[field] = p[field]
    resp, tuned = ask_model(p, base, key, "/chat/completions", model, body, effort)
    if not tuned:
        yield {"x": 1}
    reason = "stop"
    with resp:
        for ev in sse(resp):
            if ev.get("error"):
                err = ev["error"]
                code = err.get("code") if isinstance(err, dict) and isinstance(err.get("code"), int) else 500
                raise explain(p, code, json.dumps(ev))
            for ch in ev.get("choices") or []:
                d = ch.get("delta") or {}
                google = (d.get("extra_content") or {}).get("google") or {}
                thought = d.get("reasoning") or d.get("reasoning_content")
                if d.get("content"):
                    yield {"r" if google.get("thought") else "t": d["content"]}
                elif thought or d.get("reasoning_details"):
                    yield {"r": thought if isinstance(thought, str) else ""}
                reason = ch.get("finish_reason") or reason
    yield {"d": reason}


# ---------- HTTP ----------

def public_state():
    ks, st = keys(), settings()
    items = []
    for p in PROVIDERS:
        k = ks.get(p["id"], "")
        ready = bool(st.get("custom_url")) if p["id"] == "custom" else bool(k)
        items.append({f: p.get(f) for f in ("id", "name", "free", "note", "steps", "caveat", "url", "best", "scene_chars")}
                     | {"ready": ready, "masked": f"••••{k[-4:]}" if len(k) > 12 else ("••••" if k else "")})
    return {"providers": items, "model": st.get("model"), "effort": st.get("effort") or "normal", "custom_url": st.get("custom_url", ""),
            "welcomed": bool(st.get("welcomed"))}


class WindowGone(Exception):
    """Окно закрыло запрос: нажали «Стоп»."""


class Handler(BaseHTTPRequestHandler):
    server_version = "Forma"
    sys_version = ""

    def log_message(self, *args):
        pass

    def allowed_host(self):
        port = self.server.server_address[1]
        return self.headers.get("Host", "") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def send(self, code, body, ctype="application/json; charset=utf-8", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def reply(self, obj, code=200):
        self.send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def do_GET(self):
        if not self.allowed_host():
            return self.send(403, b"{}")
        path = urllib.parse.urlsplit(self.path).path
        if path == "/":
            nonce = secrets.token_urlsafe(16)
            html = (WEB / "index.html").read_text("utf-8").replace("%NONCE%", nonce).replace("%TOKEN%", TOKEN)
            csp = (f"default-src 'none'; script-src 'self' 'nonce-{nonce}'; style-src 'self' 'unsafe-inline'; "
                   "img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
            return self.send(200, html.encode("utf-8"), MIME[".html"], {"Content-Security-Policy": csp})
        target = (WEB / urllib.parse.unquote(path).lstrip("/")).resolve()
        if not target.is_relative_to(WEB) or not target.is_file():
            return self.send(404, b"{}")
        self.send(200, target.read_bytes(), MIME.get(target.suffix, "application/octet-stream"))

    def do_POST(self):
        global last_seen
        last_seen = time.time()
        if not self.allowed_host() or not secrets.compare_digest(self.headers.get("X-Forma-Token", "").encode(), TOKEN.encode()):
            return self.reply({"error": "Нет доступа. Перезапустите приложение."}, 403)
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            size = -1
        if not 0 <= size <= MAX_BODY:
            return self.reply({"error": "Слишком большой файл."}, 413)
        raw = self.rfile.read(size)
        url = urllib.parse.urlsplit(self.path)
        try:
            if url.path == "/api/export":
                q = urllib.parse.parse_qs(url.query)
                return self.reply(self.export(q.get("name", [""])[0], q.get("ext", [""])[0], raw))
            body = json.loads(raw or b"{}")
            if not isinstance(body, dict):
                raise ValueError
            if url.path == "/api/chat":
                return self.stream_chat(body)
            action = getattr(self, "api_" + url.path.removeprefix("/api/").replace("/", "_"), None)
            if not action:
                return self.reply({"error": "Нет такой команды."}, 404)
            self.reply(action(body))
        except UserError as e:
            self.reply({"error": e.text, "detail": e.detail}, 400)
        except (ValueError, KeyError, TypeError) as e:
            self.reply({"error": "Не получилось разобрать данные.", "detail": type(e).__name__}, 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError as e:
            self.reply({"error": "Не получилось сохранить файл.", "detail": str(e)}, 500)

    # --- ключи и модели ---

    def api_state(self, _):
        return public_state()

    def api_ping(self, _):
        return {}

    def api_settings(self, b):
        with store_lock:
            st = settings()
            for k in ("model", "effort", "welcomed"):
                if k in b:
                    st[k] = b[k]
            write_json(CONFIG / "settings.json", st)
        return {}

    def api_key_save(self, b):
        pid = b["provider"]
        if pid not in BY_ID:
            raise UserError("Не знаю такой платформы.")
        key = re.sub(r"\s+", "", str(b.get("key") or "")).strip("\"'")
        if not key.isascii():
            raise UserError("В ключе есть лишние символы. Скопируйте его ещё раз.")
        with store_lock:
            old_keys, old_set = keys(), settings()
            new_keys, new_set = dict(old_keys), dict(old_set)
            if pid == "custom":
                new_set["custom_url"] = check_custom_url(b.get("url"))
                write_json(CONFIG / "settings.json", new_set)
            elif not key:
                raise UserError("Вставьте ключ в поле.")
            if key:
                new_keys[pid] = key
            write_json(CONFIG / "keys.json", new_keys)
            try:
                models = verify_key(pid)
            except UserError as e:
                # Неверный ключ не сохраняем, а при сбое сети или лимите оставляем.
                if e.status in (429, 500, 502, 503, 504, 529):
                    return {"state": public_state(), "models": [], "warn": e.text}
                write_json(CONFIG / "keys.json", old_keys)
                write_json(CONFIG / "settings.json", old_set)
                raise
        return {"state": public_state(), "models": models}

    def api_key_delete(self, b):
        with store_lock:
            ks, st = keys(), settings()
            ks.pop(b["provider"], None)
            if b["provider"] == "custom":
                st.pop("custom_url", None)
            if (st.get("model") or {}).get("provider") == b["provider"]:
                st.pop("model", None)
            write_json(CONFIG / "keys.json", ks)
            write_json(CONFIG / "settings.json", st)
        return {"state": public_state()}

    def api_models(self, b):
        return {"models": list_models(b["provider"])}

    def api_open(self, b):
        """Открывает страницу платформы в обычном браузере. Только адреса из нашего списка."""
        url = (BY_ID.get(b["provider"]) or {}).get("url")
        if url:
            detached(["xdg-open", url])
        return {}

    def stream_chat(self, b):
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

        def emit(obj):
            try:
                self.wfile.write(json.dumps(obj, ensure_ascii=False).encode("utf-8") + b"\n")
                self.wfile.flush()
            except OSError:
                raise WindowGone from None

        try:
            for ev in chat(b["provider"], str(b["model"]), str(b["system"]), str(b["prompt"]), str(b.get("effort", ""))):
                emit(ev)
        except UserError as e:
            emit({"e": e.text, "detail": e.detail})
        except WindowGone:
            pass  # нажали «Стоп»
        except (OSError, http.client.HTTPException, KeyError, TypeError, AttributeError) as e:
            emit({"e": "Связь с моделью оборвалась. Попробуйте ещё раз.", "detail": f"{type(e).__name__}: {e}"})

    # --- проекты ---

    def api_autosave_load(self, _):
        return {"doc": read_json(DATA / "autosave.json", None)}

    def api_autosave_save(self, b):
        write_json(DATA / "autosave.json", b["doc"])
        return {}

    def api_projects_list(self, _):
        out = []
        for f in PROJECTS.glob("*.json"):
            j = read_json(f, None)
            if isinstance(j, dict):
                out.append({"name": f.stem, "thumb": j.get("thumb", ""), "time": f.stat().st_mtime})
        return {"projects": sorted(out, key=lambda p: -p["time"])}

    def api_projects_save(self, b):
        name = safe_name(b["name"], "Без названия")
        path = PROJECTS / f"{name}.json"
        if path.exists() and not b.get("overwrite"):
            return {"exists": True, "name": name}
        write_json(path, {"doc": b["doc"], "thumb": b.get("thumb", "")})
        return {"name": name}

    def api_projects_load(self, b):
        j = read_json(PROJECTS / f"{safe_name(b['name'])}.json", None)
        if not j:
            raise UserError("Не нашёл этот проект.")
        return {"doc": j["doc"]}

    def api_projects_delete(self, b):
        """Убирает проект в корзину системы, а не стирает навсегда."""
        path = PROJECTS / f"{safe_name(b['name'])}.json"
        if path.is_file():
            try:
                done = subprocess.run(["gio", "trash", str(path)], capture_output=True, timeout=10).returncode == 0
            except (OSError, subprocess.SubprocessError):
                done = False
            if not done:
                (DATA / "deleted").mkdir(parents=True, exist_ok=True)
                os.replace(path, DATA / "deleted" / path.name)
        return {}

    def export(self, name, ext, raw):
        if ext not in ("glb", "stl", "png"):
            raise UserError("Не знаю такого формата.")
        folder, stem = downloads_dir(), safe_name(name)
        n = 1
        while True:
            path = folder / (f"{stem}.{ext}" if n == 1 else f"{stem} ({n}).{ext}")
            try:
                with open(path, "xb") as f:
                    f.write(raw)
                return {"path": str(path).replace(str(HOME), "~", 1)}
            except FileExistsError:
                n += 1

    def api_downloads(self, _):
        detached(["xdg-open", str(downloads_dir())])
        return {}


# ---------- запуск ----------

def detached(cmd):
    try:
        subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError:
        pass


def browser_command(url):
    for name in ("google-chrome-stable", "google-chrome", "chromium", "brave", "brave-browser", "vivaldi-stable", "microsoft-edge-stable"):
        exe = shutil.which(name)
        if exe:
            return [exe, f"--app={url}", f"--user-data-dir={DATA.parent / 'browser'}", "--class=forma", "--no-first-run",
                    "--no-default-browser-check", "--disable-sync", "--disable-features=Translate", "--window-size=1440,900"]
    return None


def instance_file():
    return Path(os.environ.get("XDG_RUNTIME_DIR") or DATA) / "forma.json"


def running_instance():
    info = read_json(instance_file(), None)
    if not isinstance(info, dict) or not isinstance(info.get("port"), int):
        return None
    try:
        with socket.create_connection(("127.0.0.1", info["port"]), 1) as s:
            s.sendall(f"GET / HTTP/1.0\r\nHost: 127.0.0.1:{info['port']}\r\n\r\n".encode())
            if b"Server: Forma" in s.recv(400):
                return f"http://127.0.0.1:{info['port']}/"
    except OSError:
        pass
    return None


def main():
    ap = argparse.ArgumentParser(description="Forma: 3D-объекты по описанию")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--no-window", action="store_true", help="только сервер, без окна")
    args = ap.parse_args()

    if not args.no_window:
        url = running_instance()
        if url:
            cmd = browser_command(url)
            detached(cmd or ["xdg-open", url])
            return

    DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
    # Адрес постоянный, иначе Chrome спрашивал бы доступ к микрофону при каждом запуске.
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port or PORT), Handler)
    except OSError:
        if args.port:
            raise
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    if args.no_window:
        print(url, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        return

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    write_json(instance_file(), {"port": server.server_address[1]})
    try:
        cmd = browser_command(url)
        if cmd:
            subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            # Нет Chrome: открываем обычный браузер и выключаемся, когда вкладку закроют.
            detached(["xdg-open", url])
            global last_seen
            last_seen = time.time()
            while time.time() - last_seen < 150:
                time.sleep(5)
    finally:
        instance_file().unlink(missing_ok=True)


if __name__ == "__main__":
    main()
