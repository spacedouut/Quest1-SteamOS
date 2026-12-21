#!/usr/bin/python3
"""Measure camera pickup by vrcompositor. No images or pose data are read or stored.

On the headset with room view showing, run timeout 15 python3 roomview-age.py 10.
The left-eye record offsets match src/camtap/ptprovider.cpp. This measures pickup,
not scanout. Sparse sampling can miss a short-lived record or overstate its age.
"""
import argparse
import mmap
from pathlib import Path
import struct
import time


def latest(state):
    """Newest left-camera descriptor taken by the compositor, in monotonic seconds."""
    count = struct.unpack_from("<I", state, 0x1c)[0]
    if not state[0x18] or not 2 <= count <= 16:
        return None
    stamps = []
    for k in range(count):
        offset = 0x58 + k * 0x104
        if struct.unpack_from("<I", state, offset)[0] == 2:
            stamp = struct.unpack_from("<d", state, offset + 12)[0]
            if stamp > 0 and struct.unpack_from("<I", state, offset)[0] == 2:
                stamps.append(stamp)
    return max(stamps, default=None)


def measure(state, seconds):
    start = time.monotonic()
    generation = state[0x14:0x18]
    prev = latest(state)
    ages = []
    off = Path("/tmp/quest1-panels-off")
    while time.monotonic() - start < seconds:
        if off.exists() or state[0x14:0x18] != generation:
            raise SystemExit("Panels off or provider changed. Repeat with room view active.")
        stamp = latest(state)
        now = time.monotonic()
        if stamp is not None and stamp <= now and (prev is None or stamp > prev):
            if prev is not None:
                ages.append(1000 * (now - stamp))
            prev = stamp
        time.sleep(0.0015)
    if not ages:
        raise SystemExit("No new camera pickups. Check that SteamVR room view is visible.")
    ages.sort()
    print("New pickups %d in %.2f s" % (len(ages), time.monotonic() - start))
    for label, q in (("median", .50), ("p95", .95), ("max", 1)):
        print("%s %.1f ms" % (label, ages[int(q * (len(ages) - 1))]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("seconds", nargs="?", type=int, default=10, choices=range(1, 61), metavar="1..60")
    args = parser.parse_args()
    files = [p for p in Path("/dev/shm").glob("*-Shm_*") if p.stat().st_size == 0x6200]
    if len(files) != 1:
        parser.error("expected one SteamVR camera state")
    with files[0].open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as state:
        measure(state, args.seconds)
