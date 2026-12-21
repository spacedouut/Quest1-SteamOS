#!/bin/sh
# Run as the Steam user on the headset. Keep the optional games out of the OS image.
set -eu
test "$(id -u)" != 0 || { echo "Run as the Steam user." >&2; exit 1; }
cd "$(dirname "$0")"
data=${XDG_DATA_HOME:-$HOME/.local/share}
dest=$data/quest1-puzzles
apps=$data/applications
mkdir -p "$apps" "$dest"
tmp=$(mktemp -d "$dest/.install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
url=https://deb.debian.org/debian/pool/main/s/sgt-puzzles/sgt-puzzles_20230410.71cf891-2+b2_arm64.deb
if [ "$#" -gt 0 ]; then
    cp "$1" "$tmp/pack.deb"
else
    curl --fail --location --max-time 90 "$url" -o "$tmp/pack.deb"
fi
echo "72c9693c379988980735eb124d68812045a3ede6b8402c35d58d38f053f6b651  $tmp/pack.deb" | sha256sum -c -
ar p "$tmp/pack.deb" data.tar.xz > "$tmp/pack.tar.xz"
tar -xJf "$tmp/pack.tar.xz" -C "$tmp" ./usr/games ./usr/share/applications ./usr/share/icons ./usr/share/doc ./usr/share/sgt-puzzles
python3 -c 'import gi; gi.require_version("Gtk","3.0"); from gi.repository import Gtk'
"$tmp/usr/games/sgt-fifteen" --generate 1 >/dev/null
if [ ! -d "$dest/20230410-2b2" ]; then mv "$tmp/usr" "$dest/20230410-2b2"; fi
install -m755 picker.py "$tmp/picker.py"
mv "$tmp/picker.py" "$dest/picker.py"
cat > "$tmp/play" <<'EOF'
#!/bin/sh
# Steam's runtime has its own GTK and GPU libraries. Use the same X display with the system libraries.
unset LD_LIBRARY_PATH LD_PRELOAD PYTHONHOME PYTHONPATH GTK_PATH GTK_MODULES GIO_EXTRA_MODULES
export GDK_BACKEND=x11 GDK_SCALE=1 DISPLAY=${DISPLAY:-:1}
exec /usr/bin/python3 "$(dirname "$0")/picker.py" "$@"
EOF
chmod 755 "$tmp/play"
mv "$tmp/play" "$dest/play"
cat > "$tmp/quest1-puzzles.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Puzzle Arcade
Comment=Simon Tatham's Portable Puzzle Collection
Exec="$dest/play"
Icon=$dest/20230410-2b2/share/icons/hicolor/96x96/apps/sgt-samegame.png
Categories=Game;LogicGame;
Terminal=false
StartupNotify=false
EOF
mv "$tmp/quest1-puzzles.desktop" "$apps/"
echo 'Installed Puzzle Arcade for Steam’s + menu.'
