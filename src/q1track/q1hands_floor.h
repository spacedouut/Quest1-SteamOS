#pragma once

/* A blank display alone can occur while worn. Keep tracking responsive in that case. */
static inline int hands_need_floor(int enabled, int unworn, int panels_off)
{
	return enabled && !(unworn && panels_off);
}
