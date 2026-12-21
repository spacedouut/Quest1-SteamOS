"""Exercise the launcher produced by the installer without starting Steam or loading any headset libraries."""
import os
from pathlib import Path
import shutil
import subprocess

import pytest


def test_steam_gpu_queue(root, tmp_path):
    sh = shutil.which("sh")
    if not sh or os.name == "nt":
        pytest.skip("needs POSIX sh")
    setup = (Path(root) / "device/holo-steam-session.sh").read_text(encoding="utf-8")
    start = "cat > /usr/local/bin/steam-webhelper-gpu <<'EOF'\n"
    launcher = setup.split(start, 1)[1].split("\nEOF\n", 1)[0]
    path = tmp_path / "launcher"
    # Do not preload device libraries on the host running the test.
    path.write_text(launcher.replace('exec "$@"', 'unset LD_PRELOAD LD_LIBRARY_PATH\nexec "$@"'), encoding="utf-8")
    # Keep the real export and exec. The stub only reads what the GPU process inherits.
    stub = 'echo "$QUEST1_VKSHIM_MAX_INFLIGHT $QUEST1_VKSHIM_LINEAR_READBACK $QUEST1_VKSHIM_MEM_CACHE $QUEST1_VKSHIM_MAX_FPS $1"'
    for override, expected in [(None, "16"), ("6", "6"), ("0", "0")]:
        env = dict(os.environ, QUEST1_VKSHIM_MAX_INFLIGHT="4")
        env.pop("QUEST1_STEAM_PAGE_FPS", None)
        if override is not None:
            env["QUEST1_STEAM_PAGE_FPS"] = override
        run = subprocess.run([sh, str(path), sh, "-c", stub, "stub", "gpu process"], env=env,
                             text=True, capture_output=True, check=True, timeout=5)
        assert run.stdout.strip() == f"2 1 1 {expected} gpu process"
