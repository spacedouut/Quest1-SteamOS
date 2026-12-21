"""Exercise the per-user launcher without a running headset or Steam installation."""
import os
from pathlib import Path
import shutil
import subprocess

import pytest


@pytest.mark.skipif(os.name == "nt", reason="POSIX shell")
def test_sdl_scope(root, tmp_path):
    script = tmp_path / "q1-sdl"
    shutil.copy(Path(root) / "tools/arcade/q1-sdl", script)
    env = {"PATH": os.environ["PATH"], "Q1_SDL_LIB": "/game/lib", "SDL_RENDER_DRIVER": "software"}
    for private in (False, True):
        if private:
            (tmp_path / "vk").mkdir()
            (tmp_path / "vk/libvulkan.so.1").touch()
            env["DISPLAY"] = ":42"
        vk = tmp_path / "vk" if private else Path("/usr/local/lib/quest1-vk-steam")
        result = subprocess.run(["sh", script, "env"], env=env, capture_output=True, text=True, check=True)
        out = dict(line.split("=", 1) for line in result.stdout.splitlines() if "=" in line)
        assert out["DISPLAY"] == env.get("DISPLAY", ":1")
        assert out["SDL_RENDER_DRIVER"] == "vulkan"
        assert out["LD_LIBRARY_PATH"] == f"/game/lib:{vk}:/opt/hybris/lib"
        assert out["SDL_VULKAN_LIBRARY"] == f"{vk}/libvulkan.so.1"
        assert out["QUEST1_WSI_DIRECT"] == out["QUEST1_VKSHIM_WSI"] == "1"
        assert out["QUEST1_VKSHIM_LAYER"] == "none"


@pytest.mark.skipif(os.name == "nt" or os.getuid() == 0, reason="per-user bash installer")
def test_arcade_config_and_reinstall(root, tmp_path):
    data = tmp_path / "data"
    # Skip the native build as on a second install.
    base = data / "quest1-arcade"
    (base / "lbreakouthd-1.2.4-r2/bin").mkdir(parents=True)
    env = dict(os.environ, HOME=str(tmp_path), XDG_DATA_HOME=str(data))
    install = Path(root) / "tools/arcade/install.sh"
    cfg = tmp_path / ".lbreakouthd/lbreakouthd.conf"
    subprocess.run(["bash", install], env=env, check=True)
    assert {"mode=2", "grab=0", "rel_motion=0", "sound=0", "fps=0", "fade=0"} <= set(cfg.read_text().splitlines())
    cfg.write_text("sound=1\n")
    subprocess.run(["bash", install], env=env, check=True)
    assert cfg.read_text() == "sound=1\n"
    entry = (data / "applications/quest1-lbreakouthd.desktop").read_text()
    assert f'Exec="{base}/play"' in entry
    assert os.access(base / "play", os.X_OK)
    assert not list(base.glob(".install.*"))


@pytest.mark.skipif(os.name == "nt" or os.getuid() == 0 or not shutil.which("sha256sum"),
                    reason="per-user bash installer with sha256sum")
def test_bad_archive_aborts_before_extraction(root, tmp_path):
    source = tmp_path / "offline"
    source.mkdir()
    (source / "game.tar.gz").write_bytes(b"bad download")
    data = tmp_path / "data"
    env = dict(os.environ, HOME=str(tmp_path), XDG_DATA_HOME=str(data))
    result = subprocess.run(["bash", Path(root) / "tools/arcade/install.sh", source],
                            env=env, capture_output=True)
    assert result.returncode != 0
    assert b"game.tar.gz" in result.stdout
    assert not list((data / "quest1-arcade").iterdir())
    assert not list((data / "applications").iterdir())
    assert not (tmp_path / ".lbreakouthd").exists()


@pytest.mark.skipif(os.name == "nt" or os.getuid() == 0, reason="per-user bash installer")
def test_x64_launchers(root, tmp_path):
    data = tmp_path / "share"
    base = data / "quest1-arcade"
    runtime = base / "x64-0.4.3/usr"
    runtime.mkdir(parents=True)
    env = {"PATH": os.environ["PATH"], "HOME": str(tmp_path), "XDG_DATA_HOME": str(data)}
    for _ in range(2):
        subprocess.run(["bash", Path(root) / "tools/arcade/install-x64.sh"], env=env, check=True)
    probe = base / "q1-sdl"
    probe.write_text('#!/bin/sh\nprintf "%s\\n" "${SDL_VIDEO_X11_WMCLASS:-off}" "${SDL_RENDER_BATCHING:-off}" "$BOX64_LD_LIBRARY_PATH" "$@"\n')

    def launch(name, *args):
        r = subprocess.run([base / name, *args], env=env, check=True, capture_output=True, text=True)
        profile, batching, libs, box, *argv = r.stdout.splitlines()
        assert batching == ("1" if name == "play-pipewalker" else "off")
        assert libs == str(runtime / "lib/x86_64-linux-gnu")
        assert box == str(runtime / "bin/box64")
        return profile, argv

    assert launch("play-sopwith") == ("q1-keys-sopwith", [str(runtime / "games/sopwith"), "-n", "-q"])
    game = str(runtime / "games/pipewalker")
    assert launch("play-pipewalker") == ("off", [game, "--width=18", "--height=10", "--no-wrap", "--no-sound"])
    (data / "pipewalker").mkdir()
    (data / "pipewalker/pipewalker.ini").touch()
    assert launch("play-pipewalker") == ("off", [game])
    assert launch("q1-x64", "/test/a game", "--name=two words") == ("off", ["/test/a game", "--name=two words"])
    for name in ("pipewalker", "sopwith"):
        entry = (data / "applications" / f"quest1-{name}.desktop").read_text()
        assert f'Exec="{base}/play-{name}"' in entry
