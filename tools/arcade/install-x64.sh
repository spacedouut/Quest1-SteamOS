#!/bin/bash
# Optional x86-64 SDL runtime and two small Linux games. Run as the Steam user.
set -euo pipefail
test "$(id -u)" != 0 || { echo "Run as the Steam user." >&2; exit 1; }
src=$(cd "$(dirname "$0")" && pwd)
offline=
if [[ -n ${1:-} ]]; then offline=$(cd "$1" && pwd); fi
data=${XDG_DATA_HOME:-$HOME/.local/share}
base=$data/quest1-arcade
apps=$data/applications
dest=$base/x64-0.4.3
mkdir -p "$base" "$apps"
tmp=$(mktemp -d "$base/.x64.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"

fetch() {
    if [[ -n $offline ]]; then
        cp "$offline/$1" "$1"
    else
        curl -fsSL --max-time 120 "$2" -o "$1"
    fi
    echo "$3  $1" | sha256sum -c -
}
deb() {
    fetch "$1.deb" "https://deb.debian.org/debian/pool/main/$2" "$3"
    # Extract only the user files, never binfmt.d, system config or maintainer scripts.
    ar p "$1.deb" data.tar.xz | tar -xJf - -C stage ./usr
}

if [[ ! -d $dest ]]; then
    mkdir stage
    deb box64 b/box64/box64_0.4.3-3+dfsg-1_arm64.deb \
        136cf47a54345d180cdcdb61ac320717d50047d6c0d13ca5e3f6335cd7e1bdbf
    deb gcc-14-base g/gcc-14/gcc-14-base_14.2.0-19_amd64.deb \
        5b6825de4263824b78c4c51f6476414f3b4e89c2ab63e81dc8b9b5501e867cf6
    deb libgcc-s1 g/gcc-14/libgcc-s1_14.2.0-19_amd64.deb \
        3c71917b490d1a17aed43196a2787a256ecf060526cdb20216a74bedc061b150
    deb libstdc++6 g/gcc-14/libstdc++6_14.2.0-19_amd64.deb \
        ab1fa05837aa7a92aae748fd07a18a35f7d18bb4a71c4724fe2bbf0e32089de0
    deb pipewalker p/pipewalker/pipewalker_1.1-1_amd64.deb \
        bc98aa6fe8b3a815b83ae36ba5c027137a464d749e32211053b265c12d736b59
    deb sopwith s/sopwith/sopwith_2.8.0-1_amd64.deb \
        f1173d46ff4e5525eec40261df30a57b5b21d8b373e20081ea8a422a769bfbff
    fetch image.zst https://holo-packages.steamos.cloud/holo-core-aarch64-preview/mash-20251118/extra/os/aarch64/sdl2_image-2.8.8-1.1-aarch64.pkg.tar.zst \
        4d513db472764538be3c4e2c3044263e1c603a1add330f1cb6af22d6b9fc46a9
    bsdtar -xf image.zst -C stage usr/lib usr/share/licenses
    # PipeWalker 1.1 scans "data/" but appends each filename to "data" without a slash.
    ln -s ../share/games/pipewalker stage/usr/games/data
    for file in stage/usr/games/data/*; do
        ln -s "data/${file##*/}" "stage/usr/games/data${file##*/}"
    done
    export BOX64_LD_LIBRARY_PATH=$tmp/stage/usr/lib/x86_64-linux-gnu
    for game in pipewalker sopwith; do
        LD_LIBRARY_PATH=$tmp/stage/usr/lib timeout 12 stage/usr/bin/box64 "$tmp/stage/usr/games/$game" --version
    done
    mv -T stage "$dest"
fi

for launcher in q1-sdl q1-x64; do
    install -m755 "$src/$launcher" "$launcher"
    mv "$launcher" "$base/"
done
entry() {
    ln -s q1-x64 "play-$1"
    mv -f "play-$1" "$base/"
    cat > "quest1-$1.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=$2
Exec="$base/play-$1"
Icon=$dest/usr/share/$3
Categories=Game;$4;
Terminal=false
StartupNotify=false
DESKTOP
    mv "quest1-$1.desktop" "$apps/"
}
entry pipewalker PipeWalker icons/hicolor/64x64/apps/pipewalker.png LogicGame
entry sopwith 'SDL Sopwith' pixmaps/sopwith.png ArcadeGame
echo 'Installed PipeWalker and SDL Sopwith for Steam’s + menu.'
