// Opt-in keys for games that take keyboard input on the dashboard. No virtual system keyboard.
#pragma once
#include "../q1track/q1track_shm.h"

struct GameKeys {
	// Left, right, up, down, A, B, X and Y. Trigger and system buttons stay with the dashboard.
	unsigned held = 0;
	static unsigned read(const q1track_shm *m, int64_t now, unsigned prev)
	{
		if (!m || m->magic != Q1TRACK_MAGIC || m->version != Q1TRACK_VERSION)
			return 0;
		for (int i = 0; i < 4; ++i) {
			uint32_t seq = __atomic_load_n(&m->seq, __ATOMIC_ACQUIRE);
			if (seq & 1)
				continue;
			int64_t t = m->update_ns;
			const auto &l = m->controller[0], &r = m->controller[1];
			uint32_t left = l.connected ? l.buttons : 0, right = r.connected ? r.buttons : 0;
			float x = l.connected ? l.stick_x : 0, y = l.connected ? l.stick_y : 0;
			__atomic_thread_fence(__ATOMIC_ACQUIRE);
			if (__atomic_load_n(&m->seq, __ATOMIC_RELAXED) != seq)
				continue;
			if (t <= 0 || t > now + 10000000 || now - t > 150000000)
				return 0;
			unsigned keys = 0;
			float axes[] = {-x, x, y, -y};
			for (int j = 0; j < 4; ++j)
				if (axes[j] > ((prev & (1u << j)) ? 0.32f : 0.55f))
					keys |= 1u << j;
			// The same libossdk button bits as Monado's meta_push_controller.
			if (right & (1u << 8)) keys |= 16;
			if (right & (1u << 10)) keys |= 32;
			if (left & (1u << 8)) keys |= 64;
			if (left & (1u << 10)) keys |= 128;
			return keys;
		}
		return 0;
	}
};
