# Forma

Простой 3D-редактор, в котором модель создаёт ИИ. Опишите предмет словами, а затем двигайте, красьте и правьте его мышкой.

**Открыть в браузере: https://forma-3d.github.io**

## Что умеет

- Создаёт 3D-модель по описанию и меняет готовую: выберите её и напишите, что поправить.
- Работает с Google Gemini, OpenRouter, Groq, OpenAI, Anthropic, DeepSeek, xAI, Mistral и локальными моделями (Ollama, LM Studio).
- Понимает голос: нажмите на микрофон и говорите. Речь распознаёт служба Chrome, звук при этом уходит в Google.
- Сохраняет в GLB (Blender, игры), STL (3D-печать) и PNG.

## Где взять бесплатный ключ

- [Google AI Studio](https://aistudio.google.com/apikey)
- [OpenRouter](https://openrouter.ai/settings/keys)
- [Groq](https://console.groq.com/keys)

Ключ хранится в вашем браузере и отправляется только на выбранную платформу. Своего сервера у сайта нет.

## Версия для Linux

Нужны Python 3 и Chrome или Chromium. В ней дополнительно работает NVIDIA: её API не принимает запросы с сайтов.

```bash
./install.sh
```

## Как устроено

| Папка | Что внутри |
|---|---|
| `web/` | интерфейс и 3D-редактор |
| `server.py`, `providers.py` | локальный сервер и список платформ |
| `site/` | замена сервера для работы в браузере |
| `docs/` | готовый сайт, собирается командой `python3 build_site.py` |

3D-движок: [three.js](https://threejs.org) (MIT).
