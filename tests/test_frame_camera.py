"""The port supplies stereo room view only where the user has not chosen a mode."""
from pathlib import Path


def test_room_view_default(root):
    setup = (Path(root) / "device/holo-frame-mode.sh").read_text(encoding="utf-8")
    code = setup.split("cat > /usr/local/sbin/quest1-frame-settings <<'EOF'\n")[1].split("\nEOF\n")[0]
    scope = {"__name__": "test"}
    exec(compile(code, "frame-settings", "exec"), scope)
    assert scope["PORT"]["camera"] == {"enableCamera": True, "roomView": 2}
    assert "camera" not in scope["FRAME"]
