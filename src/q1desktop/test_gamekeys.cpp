// The same controller fields q1trackd publishes, with synthetic values only.
#include "q1gamekeys.h"
#include <cassert>

int main()
{
	constexpr int64_t now = 3000000000;
	q1track_shm m{};
	m.magic = Q1TRACK_MAGIC;
	m.version = Q1TRACK_VERSION;
	m.update_ns = now;
	auto &l = m.controller[0], &r = m.controller[1];
	l.connected = r.connected = 1;
	auto read = [&](unsigned held = 0) { return GameKeys::read(&m, now, held); };
	assert(!GameKeys::read(nullptr, now, 0) && !read());
	l.stick_x = -0.6f;
	l.stick_y = 0.65f;
	assert(read() == 5);
	l.stick_x = -0.43f;
	l.stick_y = 0.25f;
	assert(!read() && read(5) == 1);
	l.stick_x = 1;
	l.stick_y = -1;
	assert(read(1) == 10);
	l.buttons = 1u << 8;
	r.buttons = 1u << 10;
	assert(read() == (10 | 64 | 32));
	l.buttons = 1u << 10;
	r.buttons = 1u << 8;
	assert(read() == (10 | 128 | 16));
	l.connected = 0;
	assert(read() == 16);
	r.buttons = (1u << 9) | (1u << 11) | (1u << 1);
	assert(!read(16)); // touches and system button
	r.buttons = 1u << 8;
	m.seq = 1;
	assert(!read(16));
	m.seq = 2;
	assert(read() == 16);
	m.update_ns -= 151000000;
	assert(!read(16));
	m.update_ns = now;
	++m.version;
	assert(!read(16));
}
