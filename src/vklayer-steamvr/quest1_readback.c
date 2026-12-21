// Included by quest1_vkshim.c. Steam's CEF GPU process reads a compressed render target into a new,
// tightly packed host buffer per paint. On the A540 a nearest blit to a linear image can write the
// buffer's bytes directly. Only alias a whole, ordinary cached allocation, never an imported image,
// a suballocation or a partial update. Anything else keeps the staging path (docs/steam-gpu.md).
//
// The buffer owns the extra image's lifetime. Forget it at either destruction, including a free
// into the memory cache: both VkBuffer and VkDeviceMemory handles can come back immediately.
// mc_lock protects this small list as well as the cache. A full list just loses the optimisation.
static struct rb_binding {
	VkDevice dev;
	VkBuffer buffer;
	VkDeviceMemory memory;
	VkImage image;
	VkFormat format;
	uint32_t width, height;
} rb_bindings[8];

static void rb_forget(VkDevice dev, VkBuffer buffer, VkDeviceMemory memory)
{
	for (size_t i = 0; i < sizeof(rb_bindings) / sizeof(rb_bindings[0]); ++i) {
		struct rb_binding *b = &rb_bindings[i];
		if (b->dev != dev || (buffer && buffer != b->buffer) || (memory && memory != b->memory))
			continue;
		if (b->image)
			real_destroy_image(dev, b->image, NULL);
		*b = (struct rb_binding){0};
	}
}

static void rb_bound(VkDevice dev, VkBuffer buffer, VkDeviceMemory memory, VkDeviceSize offset)
{
	if (offset || !memory)
		return;
	pthread_mutex_lock(&mc_lock);
	struct mc_entry *e = mc_find(memory);
	if (e && e->dev == dev && !e->cached && (int)e->type == cached_type) {
		for (size_t i = 0; i < sizeof(rb_bindings) / sizeof(rb_bindings[0]); ++i) {
			if (!rb_bindings[i].buffer) {
				rb_bindings[i] = (struct rb_binding){.dev = dev, .buffer = buffer, .memory = memory};
				break;
			}
		}
	}
	pthread_mutex_unlock(&mc_lock);
}

static PFN_vkBindBufferMemory rb_bind;
static PFN_vkBindBufferMemory2 rb_bind2, rb_bind2_khr;
static PFN_vkDestroyBuffer rb_destroy;

static VKAPI_ATTR VkResult VKAPI_CALL rb_BindBufferMemory(VkDevice d, VkBuffer b, VkDeviceMemory m, VkDeviceSize off)
{
	VkResult r = rb_bind(d, b, m, off);
	if (r == VK_SUCCESS)
		rb_bound(d, b, m, off);
	return r;
}

static VkResult rb_bind_many(PFN_vkBindBufferMemory2 bind, VkDevice d, uint32_t n, const VkBindBufferMemoryInfo *info)
{
	VkResult r = bind(d, n, info);
	if (r == VK_SUCCESS)
		for (uint32_t i = 0; i < n; ++i)
			if (!info[i].pNext)
				rb_bound(d, info[i].buffer, info[i].memory, info[i].memoryOffset);
	return r;
}

static VKAPI_ATTR VkResult VKAPI_CALL rb_BindBufferMemory2(VkDevice d, uint32_t n, const VkBindBufferMemoryInfo *info)
{
	return rb_bind_many(rb_bind2, d, n, info);
}

static VKAPI_ATTR VkResult VKAPI_CALL rb_BindBufferMemory2KHR(VkDevice d, uint32_t n, const VkBindBufferMemoryInfo *info)
{
	return rb_bind_many(rb_bind2_khr, d, n, info);
}

static VKAPI_ATTR void VKAPI_CALL rb_DestroyBuffer(VkDevice d, VkBuffer b, const VkAllocationCallbacks *alloc)
{
	if (b) {
		pthread_mutex_lock(&mc_lock);
		rb_forget(d, b, VK_NULL_HANDLE);
		pthread_mutex_unlock(&mc_lock);
	}
	rb_destroy(d, b, alloc);
}

// Never assume a linear image is tightly packed. Check its actual requirements and layout on this driver.
static VkImage rb_linear_image(struct rb_binding *b, VkFormat fmt, uint32_t w, uint32_t h)
{
	if (b->image)
		return b->format == fmt && b->width == w && b->height == h ? b->image : VK_NULL_HANDLE;
	struct mc_entry *e = mc_find(b->memory);
	if (!e || e->cached || e->dev != b->dev || e->size != (uint64_t)w * h * 4 || !real_destroy_image)
		return VK_NULL_HANDLE;

	VkDevice d = b->dev;
	PFN_vkGetImageMemoryRequirements reqs = (PFN_vkGetImageMemoryRequirements)down_gdpa(d, "vkGetImageMemoryRequirements");
	PFN_vkGetImageSubresourceLayout layout = (PFN_vkGetImageSubresourceLayout)down_gdpa(d, "vkGetImageSubresourceLayout");
	PFN_vkBindImageMemory bind = (PFN_vkBindImageMemory)down_gdpa(d, "vkBindImageMemory");
	if (!reqs || !layout || !bind)
		return VK_NULL_HANDLE;
	const VkImageCreateInfo ci = {
	    .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO, .imageType = VK_IMAGE_TYPE_2D, .format = fmt,
	    .extent = {w, h, 1}, .mipLevels = 1, .arrayLayers = 1, .samples = VK_SAMPLE_COUNT_1_BIT,
	    .tiling = VK_IMAGE_TILING_LINEAR, .usage = VK_IMAGE_USAGE_TRANSFER_DST_BIT,
	};
	VkImage img;
	if (real_create_image(d, &ci, NULL, &img) != VK_SUCCESS)
		return VK_NULL_HANDLE;
	VkMemoryRequirements req;
	reqs(d, img, &req);
	VkImageSubresource sub = {.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT};
	VkSubresourceLayout l;
	layout(d, img, &sub, &l);
	if (req.size != e->size || !(req.memoryTypeBits & (1u << e->type)) || l.offset || l.rowPitch != (uint64_t)w * 4 ||
	    bind(d, img, b->memory, 0) != VK_SUCCESS) {
		real_destroy_image(d, img, NULL);
		return VK_NULL_HANDLE;
	}
	b->format = fmt;
	b->width = w;
	b->height = h;
	return b->image = img;
}

static VkImage rb_direct(VkDevice d, VkFormat fmt, VkBuffer dst, const VkBufferImageCopy *r)
{
	uint32_t w = r->imageExtent.width, h = r->imageExtent.height;
	if (!rb_linear_enabled || (fmt != VK_FORMAT_B8G8R8A8_UNORM && fmt != VK_FORMAT_R8G8B8A8_UNORM) ||
	    r->bufferOffset || (r->bufferRowLength && r->bufferRowLength != w) ||
	    (r->bufferImageHeight && r->bufferImageHeight != h) || r->imageExtent.depth != 1)
		return VK_NULL_HANDLE;
	VkImage img = VK_NULL_HANDLE;
	pthread_mutex_lock(&mc_lock);
	for (size_t i = 0; i < sizeof(rb_bindings) / sizeof(rb_bindings[0]); ++i) {
		struct rb_binding *b = &rb_bindings[i];
		if (b->dev == d && b->buffer == dst) {
			img = rb_linear_image(b, fmt, w, h);
			break;
		}
	}
	pthread_mutex_unlock(&mc_lock);
	return img;
}
