#!/usr/bin/python3
"""A single entry in Steam's + menu for the native ARM64 puzzle collection."""
from configparser import ConfigParser
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent / "20230410-2b2"
FIRST = ("samegame", "fifteen", "untangle", "flood", "pegs")


def games(root):
    entries = {}
    for path in sorted((root / "share/applications").glob("sgt-*.desktop")):
        game = path.stem[4:]
        if not (root / "games" / path.stem).is_file():
            continue
        spec = ConfigParser(interpolation=None)
        spec.read(path, encoding="utf-8")
        entries[game] = spec["Desktop Entry"]["Name"]
    return sorted(entries.items(), key=lambda item: FIRST.index(item[0]) if item[0] in FIRST else len(FIRST))


def launch(game):
    # Replace the picker so the game owns the tab and the picker uses no RAM during play.
    binary = ROOT / "games" / ("sgt-" + game)
    os.execl(binary, str(binary))


def main():
    titles = games(ROOT)
    if len(sys.argv) == 2 and sys.argv[1] in dict(titles):
        launch(sys.argv[1])

    import gi
    gi.require_version("Gtk", "3.0")
    gi.require_version("Gdk", "3.0")
    gi.require_version("GdkPixbuf", "2.0")
    from gi.repository import Gdk, Gtk, GdkPixbuf
    win = Gtk.Window(title="Puzzle Arcade")
    win.set_default_size(960, 540)
    win.connect("destroy", Gtk.main_quit)
    css = Gtk.CssProvider()
    css.load_from_data(b"""
        window {background: #112238; color: #f1f6fa;}
        label {font: bold 20px sans-serif;}
        #title {font: bold 32px sans-serif;}
        #credit {color: #b2cadf; font: 17px sans-serif;}
        button {background: #203b59; color: #f1f6fa; border: 2px solid #31506f;
                border-radius: 12px; box-shadow: none; text-shadow: none; padding: 4px;}
        button:hover, button:focus {background: #245675; border-color: #6addff;}
        button:active {background: #107e9f;}
    """)
    Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_USER)
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, margin=20)
    win.add(box)
    bar = Gtk.Box(spacing=14)
    box.pack_start(bar, False, False, 0)
    bar.pack_start(Gtk.Label(label="Puzzle Arcade", name="title"), False, False, 0)
    bar.pack_start(Gtk.Label(label="Simon Tatham’s Portable Puzzle Collection", name="credit"), False, False, 0)
    switch = Gtk.Button()
    bar.pack_end(switch, False, False, 0)
    stack = Gtk.Stack()
    box.pack_start(stack, True, True, 0)
    for page in range(2):
        grid = Gtk.Grid(column_homogeneous=True, row_homogeneous=True, column_spacing=10, row_spacing=10)
        stack.add_named(grid, str(page))
        for i, (game, name) in enumerate(titles[20 * page:20 * (page + 1)]):
            icon = ROOT / "share/icons/hicolor/96x96/apps" / f"sgt-{game}.png"
            button = Gtk.Button(label=name, always_show_image=True, image_position=Gtk.PositionType.TOP)
            button.set_image(Gtk.Image.new_from_pixbuf(GdkPixbuf.Pixbuf.new_from_file_at_scale(str(icon), 76, 76, True)))
            button.connect("clicked", lambda _, g=game: launch(g))
            grid.attach(button, i % 5, i // 5, 1, 1)

    def show(page):
        stack.set_visible_child_name(page)
        switch.set_label("Next  1 / 2   →" if page == "0" else "←   Back  2 / 2")

    switch.connect("clicked", lambda _: show("1" if stack.get_visible_child_name() == "0" else "0"))
    win.show_all()
    show("0")
    Gtk.main()


if __name__ == "__main__":
    main()
