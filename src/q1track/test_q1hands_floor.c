#include <assert.h>
#include "q1hands_floor.h"

int main(void)
{
	for (int flags = 0; flags < 4; ++flags)
		assert(!hands_need_floor(0, flags & 1, flags & 2));
	assert(hands_need_floor(1, 0, 0));
	assert(hands_need_floor(1, 0, 1));
	assert(hands_need_floor(1, 1, 0));
	assert(!hands_need_floor(1, 1, 1));
	return 0;
}
