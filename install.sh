#!/usr/bin/env bash
# Ставит Forma в меню приложений текущего пользователя. Права администратора не нужны.
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
base="${XDG_DATA_HOME:-$HOME/.local/share}"
app="$base/forma/app"
mkdir -p "$app" "$base/applications" "$HOME/.local/bin"
rm -rf "$app/web"
cp -r "$src/web" "$src/server.py" "$src/providers.py" "$src/install.sh" "$app/"
printf '#!/bin/sh\nexec python3 "%s/server.py" "$@"\n' "$app" > "$HOME/.local/bin/forma"
chmod +x "$HOME/.local/bin/forma"
cat > "$base/applications/forma.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Forma
GenericName=3D-редактор с ИИ
Comment=Создание 3D-моделей по описанию
Exec="$HOME/.local/bin/forma"
Icon=$app/web/icon.svg
Terminal=false
Categories=Graphics;3DGraphics;
Keywords=3d;blender;ai;модель;
StartupWMClass=chrome-127.0.0.1__-Default
DESKTOP
command -v update-desktop-database >/dev/null && update-desktop-database "$base/applications" 2>/dev/null || true
echo "Готово: Forma появилась в меню приложений."
