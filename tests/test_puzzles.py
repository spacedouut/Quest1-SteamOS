"""Test the game menu without GTK or a running Steam client."""
from pathlib import Path
import runpy


def test_puzzle_order_and_missing_executables(root, tmp_path):
    picker = runpy.run_path(str(Path(root) / "tools/puzzles/picker.py"))
    (tmp_path / "games").mkdir()
    desktop = tmp_path / "share/applications"
    desktop.mkdir(parents=True)
    for title in ("net", "fifteen", "samegame", "absent", "cube"):
        (desktop / f"sgt-{title}.desktop").write_text(f"[Desktop Entry]\nName={title.title()}\n")
        if title != "absent":
            (tmp_path / "games" / f"sgt-{title}").touch()
    assert picker["games"](tmp_path) == [
        ("samegame", "Samegame"), ("fifteen", "Fifteen"), ("cube", "Cube"), ("net", "Net")
    ]
