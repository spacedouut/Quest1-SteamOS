#!/bin/bash
# Install LBreakoutHD for the Steam user. Optional argument: offline archive directory.
set -euo pipefail
test "$(id -u)" != 0 || { echo "Run as the Steam user." >&2; exit 1; }
src=$(cd "$(dirname "$0")" && pwd)
offline=
if [[ -n ${1:-} ]]; then offline=$(cd "$1" && pwd); fi
data=${XDG_DATA_HOME:-$HOME/.local/share}
base=$data/quest1-arcade
prefix=$base/lbreakouthd-1.2.4-r2
mkdir -p "$base" "$data/applications"
tmp=$(mktemp -d "$base/.install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"

get() {
    if [[ -n $offline ]]; then
        cp "$offline/$1" "$1"
    else
        curl -fSL --max-time 120 "$2" -o "$1"
    fi
    echo "$3  $1" | sha256sum -c -
}

if [[ ! -d $prefix ]]; then
    get game.tar.gz https://deb.debian.org/debian/pool/main/l/lbreakouthd/lbreakouthd_1.2.4.orig.tar.gz \
        4732c3852ba0030fecca65689591ac582c86af46b1a21b274640ffc6cd8fc826
    get mixer.tar.gz https://www.libsdl.org/projects/SDL_mixer/release/SDL2_mixer-2.8.1.tar.gz \
        cb760211b056bfe44f4a1e180cc7cb201137e4d1572f2002cc1be728efd22660
    repo=https://holo-packages.steamos.cloud/holo-core-aarch64-preview/mash-20251118/extra/os/aarch64
    get sdl2_image-2.8.8-1.1.zst "$repo/sdl2_image-2.8.8-1.1-aarch64.pkg.tar.zst" \
        4d513db472764538be3c4e2c3044263e1c603a1add330f1cb6af22d6b9fc46a9
    get sdl2_ttf-2.24.0-2.zst "$repo/sdl2_ttf-2.24.0-2-aarch64.pkg.tar.zst" \
        e93c8d9e4893896eaf6dca44ea01f0d5f35854b6ab60422c68d55f7e422719d7

    for f in sdl2_*.zst; do bsdtar -xf "$f" usr; done
    tar xzf mixer.tar.gz
    tar xzf game.tar.gz
    deps=$tmp/usr
    export LD_LIBRARY_PATH="$deps/lib"
    (
        cd SDL2_mixer-2.8.1
        ./configure --prefix="$deps" --disable-static --disable-music-cmd --disable-music-mod \
            --disable-music-midi --disable-music-gme --disable-music-ogg --disable-music-mp3 \
            --disable-music-flac --disable-music-opus --disable-music-wavpack
        make -j2
        make install
    )
    (
        cd lbreakouthd-1.2.4
        # The default 60 fps setting skips the menu delay entirely. Pace the menu separately.
        sed -i '/if (config.fps)/,+1c\        SDL_Delay(30);' src/view.cpp
        # This release saves the fade setting but always reads the screen back and draws
        # 51 intermediate frames. Still wait for the trigger release between screens.
        sed -i '/^void View::fade(int style)$/ { n; a\
        if (!config.fade) { if (style == FADE_IN) SDL_RenderPresent(mrc); waitForInputRelease(); return; }
        }' src/view.cpp
        CPPFLAGS="-I$deps/include -I$deps/include/SDL2" CFLAGS=-O2 CXXFLAGS=-O2 LDFLAGS="-L$deps/lib" \
            ./configure --disable-nls --prefix="$prefix"
        make -j2
        make install DESTDIR="$tmp/stage"
    )
    game=$tmp/stage$prefix
    mkdir "$game/lib"
    cp -a usr/lib/libSDL2*.so* "$game/lib/"
    cp -a usr/share/licenses "$game/share/"
    cp SDL2_mixer-2.8.1/LICENSE.txt "$game/share/licenses/SDL2_mixer.txt"
    cp lbreakouthd-1.2.4/COPYING "$game/share/licenses/LBreakoutHD.txt"
    chmod 600 "$game/var/lbreakouthd.hscr"
    LD_LIBRARY_PATH="$game/lib" ldd "$game/bin/lbreakouthd" > deps.txt
    if grep 'not found' deps.txt; then exit 1; fi
    mv -T "$game" "$prefix"
fi

cfg=$HOME/.lbreakouthd
mkdir -p "$cfg/themes" "$cfg/levels"
if [[ ! -e $cfg/lbreakouthd.conf ]]; then
    # 720p window, absolute pointer, no grab. Leave existing saves and preferences alone.
    printf '%s\n' mode=2 grab=0 rel_motion=0 sound=0 fade=0 fps=0 > "$cfg/lbreakouthd.conf"
fi
install -m755 "$src/q1-sdl" "$tmp/q1-sdl"
mv "$tmp/q1-sdl" "$base/q1-sdl"
cat > play <<'PLAY'
#!/bin/sh
base=$(dirname "$0")
game=$base/lbreakouthd-1.2.4-r2
export Q1_SDL_LIB="$game/lib"
exec "$base/q1-sdl" "$game/bin/lbreakouthd" "$@"
PLAY
chmod 755 play
mv play "$base/play"
cat > quest1-lbreakouthd.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=LBreakoutHD
Comment=Brick breaking with the controller pointer
Exec="$base/play"
Icon=$prefix/share/icons/hicolor/256x256/apps/lbreakouthd.png
Categories=Game;ArcadeGame;
Terminal=false
StartupNotify=false
DESKTOP
mv quest1-lbreakouthd.desktop "$data/applications/"
echo 'Installed LBreakoutHD for Steam’s + menu.'
