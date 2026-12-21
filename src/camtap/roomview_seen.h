// Whether anyone can see the room view that vrcompositor takes from q1-ptprovider: the panels are lit (Monado removes
// /tmp/quest1-panels-off when the headset is worn and out of standby), or Steam Link VR streams (the layer refreshes
// /tmp/quest1-streaming every second while it does; the PC shows the frames).
//
// 2026-12-21: with the room view on and the headset put down, vrcompositor still takes the provider's frames at the
// 2 frames a second the layer holds it to (quest1_display_present.c), so the provider marked the room view shown and
// driver_quest1 computed the passthrough's depth 30 times a second for nobody: 59 % of a core in vrserver and 14 % in
// the provider, measured unworn on the headset. The mesh keeps its last depth while hidden (camera.cpp), and the next
// put-on brings the depth back within half a second.
#pragma once

#include <stdint.h>
#include <sys/stat.h>
#include <time.h>

namespace roomview
{

inline bool Seen(const char *panelsOffPath = "/tmp/quest1-panels-off",
                 const char *streamingPath = "/tmp/quest1-streaming", time_t now = time(nullptr))
{
	struct stat st;
	if (stat(panelsOffPath, &st) != 0)
		return true; // panels lit
	return stat(streamingPath, &st) == 0 && now - st.st_mtime < 3;
}

// At 25 or 30 Hz the previous stereo surface is at most 40 ms behind. Reproject it to the new
// capture pose while the driver computes the next one. After a missed frame, wait for a newer surface.
inline bool WaitForDepth(int64_t capture, int64_t depth)
{
	const int64_t age = capture - depth;
	return age > 45000000 && age <= 500000000;
}

} // namespace roomview
