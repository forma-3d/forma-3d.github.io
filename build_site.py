#!/usr/bin/env python3
"""Собирает версию для GitHub Pages в папку docs/."""
import base64
import hashlib
import json
import re
import shutil
from pathlib import Path

from providers import NOT_CHAT, PROVIDERS

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "docs"
URL = "https://forma-3d.github.io/"
ABOUT = "Простой 3D-редактор в браузере: опишите предмет словами, и ИИ построит модель. Работает с бесплатными API-ключами."

shutil.rmtree(OUT, ignore_errors=True)
shutil.copytree(ROOT / "web", OUT)
shutil.copy(ROOT / "site/transport.js", OUT / "transport.js")
(OUT / ".nojekyll").touch()

# NVIDIA не разрешает запросы с чужих сайтов, поэтому на сайте её нет.
shown = [p for p in PROVIDERS if p["id"] != "nvidia"]
(OUT / "providers.js").write_text(
    f"// Собрано из providers.py\nexport const NOT_CHAT = {json.dumps(NOT_CHAT)};\n"
    f"export const PROVIDERS = {json.dumps(shown, ensure_ascii=False, indent=1)};\n", "utf-8")

html = (OUT / "index.html").read_text("utf-8")
html = re.sub(r'<script nonce="%NONCE%">window\.FORMA_TOKEN.*?</script>\n', "", html).replace(' nonce="%NONCE%"', "")
importmap = re.search(r'<script type="importmap">(.*?)</script>', html, re.S)[1]
digest = base64.b64encode(hashlib.sha256(importmap.encode()).digest()).decode()
csp = (f"default-src 'none'; script-src 'self' 'sha256-{digest}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "connect-src https: http://localhost:* http://127.0.0.1:*; base-uri 'none'; form-action 'none'")
head = f"""<meta http-equiv="Content-Security-Policy" content="{csp}">
<title>Forma: 3D-модели по описанию</title>
<meta name="description" content="{ABOUT}">
<link rel="canonical" href="{URL}">
<meta property="og:type" content="website">
<meta property="og:title" content="Forma: 3D-модели по описанию">
<meta property="og:description" content="{ABOUT}">
<meta property="og:url" content="{URL}">"""
html = html.replace("<title>Forma</title>", head)
html, n = re.subn(r'(id="keysLead">).*?</p>', r"\1Ключ даёт доступ к ИИ, достаточно одного. Он хранится только в этом браузере и отправляется только на выбранную платформу. На чужом компьютере ключ лучше не вводить.</p>", html)
assert n == 1 and "%" + "NONCE" not in html and "TOKEN" not in html
# Номер версии в адресах файлов: после обновления браузер не возьмёт старый файл из кэша.
own = sorted(OUT.glob("*.js")) + [OUT / "style.css"]
version = hashlib.sha256(b"".join(f.read_bytes() for f in own)).hexdigest()[:8]
for f in own:
    if f.suffix == ".js":
        f.write_text(re.sub(r"(from '\./[\w-]+\.js)'", rf"\1?v={version}'", f.read_text("utf-8")), "utf-8")
html, n = re.subn(r'="(\./(?:app\.js|style\.css))"', rf'="\1?v={version}"', html)
assert n == 2
(OUT / "index.html").write_text(html, "utf-8")
print("Готово:", OUT)
