"""Список платформ с ИИ. Чтобы добавить новую, допишите сюда ещё один блок."""

# free:  "yes"   - есть бесплатный ключ без карты
#        "paid"  - нужно пополнять счёт
#        "local" - модель крутится на вашем компьютере
# free_models: "all", список id или суффикс вида ":free"

# effort: как попросить модель думать быстрее или глубже. Варианты пробуются по порядку,
# пока платформа не примет один из них. Не приняла ни одного: модель думает как обычно.

def _levels(*names):
    return [{"reasoning_effort": n} for n in names]


def _gemini(**config):
    return {"extra_body": {"google": {"thinking_config": {"include_thoughts": True, **config}}}}


PROVIDERS = [
    {
        "id": "gemini",
        "name": "Google Gemini",
        "free": "yes",
        "note": "Лучший вариант для старта. Нужен только аккаунт Google.",
        "steps": ["Войдите в аккаунт Google", "Нажмите «Create API key»", "Скопируйте ключ и вставьте сюда"],
        "caveat": "На бесплатном тарифе Google может использовать запросы для улучшения своих моделей.",
        "url": "https://aistudio.google.com/apikey",
        "base": "https://generativelanguage.googleapis.com/v1beta/openai",
        "best": ["gemini-helium", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash"],
        "free_models": [
            "gemini-helium", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash",
            "gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite",
            "gemini-2.5-flash-lite",
        ],
        # Просим присылать ход мыслей. Сколько думать, модель решает сама.
        "extra": {"gemini-": _gemini()},
        "effort": {
            "fast": [_gemini(thinking_level="low"), _gemini(thinking_budget=1024)],
            "max": [_gemini(thinking_level="xhigh"), _gemini(thinking_level="high"), _gemini(thinking_budget=24576)],
        },
        "scene_chars": 24000,
    },
    {
        "id": "openrouter",
        "name": "OpenRouter",
        "free": "yes",
        "note": "Один ключ, много разных моделей. Бесплатные помечены.",
        "steps": ["Зарегистрируйтесь по почте или через Google", "Нажмите «Create key»", "Скопируйте ключ и вставьте сюда"],
        "caveat": "Без пополнения счёта: до 50 бесплатных запросов в день.",
        "url": "https://openrouter.ai/settings/keys",
        "base": "https://openrouter.ai/api/v1",
        "best": ["z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "google/gemma-4-31b-it:free", "openrouter/free"],
        "free_models": ":free",
        "check": "/key",
        "effort": {"fast": [{"reasoning": {"effort": "low"}}],
                   "max": [{"reasoning": {"effort": e}} for e in ("max", "xhigh", "high")]},
        "scene_chars": 24000,
    },
    {
        "id": "nvidia",
        "name": "NVIDIA",
        "free": "yes",
        "note": "Сильные открытые модели: Kimi, GLM, Nemotron.",
        "steps": ["Зарегистрируйтесь и подтвердите телефон", "Нажмите «Generate API Key»", "Скопируйте ключ (начинается с nvapi-)"],
        "caveat": "Подтверждение телефона срабатывает не во всех странах.",
        "url": "https://build.nvidia.com/settings/api-keys",
        "base": "https://integrate.api.nvidia.com/v1",
        "best": ["moonshotai/kimi-k3.1-pro", "z-ai/glm-5.3-flash", "nvidia/nemotron-3-ultra-550b-a55b", "qwen/qwen4-35b-a3b"],
        "free_models": "all",
        "check": "chat",
        "max_tokens": 16384,
        "extra": {"": {"max_tokens": 65536}},  # если модель столько не умеет, запрос повторится с 16384
        "effort": {"fast": _levels("low"), "max": _levels("high")},
        "scene_chars": 24000,
    },
    {
        "id": "groq",
        "name": "Groq",
        "free": "yes",
        "note": "Очень быстрый, но лимиты маленькие. Для простых предметов.",
        "steps": ["Войдите через Google или GitHub", "Нажмите «Create API Key»", "Скопируйте ключ (начинается с gsk_)"],
        "caveat": "Около 100 запросов в день и короткие ответы: сложные сцены могут не поместиться.",
        "url": "https://console.groq.com/keys",
        "base": "https://api.groq.com/openai/v1",
        "best": ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
        "free_models": "all",
        # Бесплатный тариф Groq даёт 8000 токенов в минуту вместе с запросом, больше он не примет.
        "max_completion_tokens": 4500,
        "extra": {"openai/gpt-oss": {"reasoning_effort": "low"}},
        "effort": {"fast": _levels("low"), "max": _levels("high")},
        "scene_chars": 2500,
    },
    {
        "id": "openai",
        "name": "OpenAI (ChatGPT)",
        "free": "paid",
        "note": "Подписка ChatGPT Plus сюда не подходит, счёт API отдельный.",
        "url": "https://platform.openai.com/api-keys",
        "base": "https://api.openai.com/v1",
        "best": [],
        "effort": {"fast": _levels("low"), "max": _levels("xhigh", "high")},
        "scene_chars": 24000,
    },
    {
        "id": "anthropic",
        "name": "Anthropic (Claude)",
        "free": "paid",
        "note": "Подписка Claude Pro сюда не подходит, счёт API отдельный.",
        "url": "https://platform.claude.com/settings/keys",
        "base": "https://api.anthropic.com/v1",
        "kind": "anthropic",
        "extra": {"claude-": {"thinking": {"type": "adaptive", "display": "summarized"}, "max_tokens": 64000}},
        "best": ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"],
        "max_tokens": 32000,
        "effort": {"fast": [{"output_config": {"effort": "low"}}],
                   "max": [{"output_config": {"effort": e}} for e in ("max", "high")]},
        "scene_chars": 24000,
    },
    {
        "id": "deepseek",
        "name": "DeepSeek",
        "free": "paid",
        "note": "Обычно недорогой.",
        "url": "https://platform.deepseek.com/api_keys",
        "base": "https://api.deepseek.com/v1",
        "best": [],
        "effort": {"fast": _levels("low"), "max": _levels("max")},
        "scene_chars": 24000,
    },
    {
        "id": "xai",
        "name": "xAI (Grok)",
        "free": "paid",
        "note": "Модели Grok.",
        "url": "https://console.x.ai",
        "base": "https://api.x.ai/v1",
        "best": [],
        "effort": {"fast": _levels("low"), "max": _levels("xhigh", "high")},
        "scene_chars": 24000,
    },
    {
        "id": "mistral",
        "name": "Mistral",
        "free": "paid",
        "note": "Бесплатный доступ к API закрыли, нужен платный тариф.",
        "url": "https://console.mistral.ai/api-keys",
        "base": "https://api.mistral.ai/v1",
        "best": ["mistral-large-latest", "mistral-medium-latest"],
        "effort": {"fast": _levels("none"), "max": _levels("high")},
        "scene_chars": 24000,
    },
    {
        "id": "custom",
        "name": "Своя модель или другой сайт",
        "free": "local",
        "note": "Ollama, LM Studio, TurboLLM или любой адрес в формате OpenAI.",
        "url": "",
        "base": "",
        "best": [],
        "free_models": "all",
        "effort": {"fast": _levels("low"), "max": _levels("max", "high")},
        "scene_chars": 12000,
    },
]

BY_ID = {p["id"]: p for p in PROVIDERS}

# Модели, которые не умеют писать текст: их в списке не показываем.
NOT_CHAT = (
    "embed|whisper|tts|guard|safety|safeguard|rerank|clip|image|imagen|veo|lyria|audio|-live|live-|transcri|"
    "translat|detector|moderation|dall-e|sora|realtime|retriever|orpheus|gliner|riva|cosmos|"
    "calibration|decision|decider|parse|ocr|robotics|aqa|computer-use|starcoder|toolcall|video|"
    "babbage|davinci|instruct-v2|search-|deep-research"
)
