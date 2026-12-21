"""Check camera record selection without headset access."""


def test_camera_age_uses_latest_taken_record_only():
    import runpy
    import struct
    from pathlib import Path

    latest = runpy.run_path(str(Path(__file__).resolve().parents[1] / "tools/headset-dev/roomview-age.py"))["latest"]
    state = bytearray(0x6200)
    state[0x18] = 1
    struct.pack_into("<I", state, 0x1c, 4)
    for k, (status, stamp) in enumerate([(2, 20.), (1, 21.), (2, 19.), (0, 25.)]):
        struct.pack_into("<I8xd", state, 0x58 + k * 0x104, status, stamp)
    assert latest(state) == 20.
    state[0x18] = 0
    assert latest(state) is None
