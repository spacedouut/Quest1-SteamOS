"""Exercise the Steam shim's direct frame negotiation and linear readback paths with a fake Vulkan driver."""
import os
import subprocess
import sys
from pathlib import Path

import pytest


def test_linear_readback(root, build_native):
    sdk = Path(os.environ.get("Q1_SDK_DIR", "")) / "Vulkan-Headers" / "include"
    if sys.platform == "win32" or not (sdk / "vulkan/vulkan.h").exists():
        pytest.skip("needs a POSIX host and Q1_SDK_DIR with the public Vulkan headers")
    src = Path(root) / "src/vklayer-steamvr"
    exe = build_native(DRIVER, lang="c", flags=[f"-I{sdk}", f"-I{src}", "-pthread", "-ldl"])
    subprocess.run([exe], check=True, timeout=10)


DRIVER = r"""
#ifdef __APPLE__
#define RTLD_DEEPBIND 0
static const char *program_invocation_short_name = "test";
#endif
#include "quest1_vkshim.c"
#include <assert.h>

// The shim also links an X11 WSI which the test never calls.
const char *const wsi_instance_exts[] = {NULL};
const unsigned wsi_instance_ext_count = 0;
static int want_wsi, requested_fd, accepted_fd, refuse_fd, calls;
int wsi_enabled(void) { return want_wsi; }
void wsi_set_down(PFN_vkGetInstanceProcAddr g) {}
void wsi_instance_created(VkInstance i) {}
void wsi_device_created(VkInstance i, VkPhysicalDevice p, const VkDeviceCreateInfo *c, VkDevice d,
                        PFN_vkGetDeviceProcAddr g) { accepted_fd = c->enabledExtensionCount == 2; }
PFN_vkVoidFunction wsi_proc(const char *n) { return NULL; }

enum { WIDTH = 1920, HEIGHT = 1080, BYTES = WIDTH * HEIGHT * 4 };
static VkDevice dev = (VkDevice)1;
static VkDeviceMemory mem = (VkDeviceMemory)2;
static VkBuffer buf = (VkBuffer)3;
static VkImage src = (VkImage)4, linear = (VkImage)5, staged = (VkImage)6;
static int created, destroyed, blits, copies, published, padding, fail_bind;
static VkResult create(VkDevice d, const VkImageCreateInfo *ci, const VkAllocationCallbacks *a, VkImage *out)
{
    assert(d == dev && ci->tiling == VK_IMAGE_TILING_LINEAR && ci->extent.height == HEIGHT);
    assert(ci->extent.width == WIDTH && ci->format == VK_FORMAT_B8G8R8A8_UNORM);
    created++;
    *out = linear;
    return VK_SUCCESS;
}
static void destroy(VkDevice d, VkImage img, const VkAllocationCallbacks *a)
{
    assert(d == dev && img == linear);
    destroyed++;
}
static void reqs(VkDevice d, VkImage img, VkMemoryRequirements *r)
{
    *r = (VkMemoryRequirements){BYTES, 64, 2};
}
static void layout(VkDevice d, VkImage img, const VkImageSubresource *s, VkSubresourceLayout *l)
{
    *l = (VkSubresourceLayout){.rowPitch = WIDTH * 4 + padding};
}
static VkResult bind_image(VkDevice d, VkImage img, VkDeviceMemory m, VkDeviceSize off)
{
    assert(m == mem && img == linear && !off);
    return fail_bind ? VK_ERROR_OUT_OF_DEVICE_MEMORY : VK_SUCCESS;
}
static void barrier(VkCommandBuffer cb, VkPipelineStageFlags a, VkPipelineStageFlags b, VkDependencyFlags f,
                    uint32_t nm, const VkMemoryBarrier *m, uint32_t nb, const VkBufferMemoryBarrier *bb,
                    uint32_t ni, const VkImageMemoryBarrier *i)
{
    if (ni && i->image == linear && i->newLayout == VK_IMAGE_LAYOUT_GENERAL) {
        assert(nm == 1 && (m->dstAccessMask & VK_ACCESS_HOST_READ_BIT));
        published++;
    }
}
static void blit(VkCommandBuffer cb, VkImage s, VkImageLayout sl, VkImage target, VkImageLayout tl,
                 uint32_t count, const VkImageBlit *c, VkFilter filter)
{
    assert(filter == VK_FILTER_NEAREST && c->srcOffsets[0].y == 8);
    if (c->srcOffsets[1].x != WIDTH) {
        assert(target == staged && c->srcOffsets[1].x == 450 && c->srcOffsets[1].y == 1024 + 8);
        return;
    }
    assert(c->srcOffsets[1].y == HEIGHT + 8);
    if (target == linear) {
        assert(c->dstOffsets[0].y == 0 && c->dstOffsets[1].y == HEIGHT);
        blits++;
    } else {
        assert(target == staged && c->dstOffsets[0].y == 8);
    }
}
static void copy_buffer(VkCommandBuffer cb, VkImage s, VkImageLayout l, VkBuffer b,
                        uint32_t n, const VkBufferImageCopy *r)
{
    assert(s == staged && b == buf);
    copies++;
}
static PFN_vkVoidFunction get_proc(VkDevice d, const char *name)
{
    if (!strcmp(name, "vkGetImageMemoryRequirements")) return (PFN_vkVoidFunction)reqs;
    if (!strcmp(name, "vkGetImageSubresourceLayout")) return (PFN_vkVoidFunction)layout;
    if (!strcmp(name, "vkBindImageMemory")) return (PFN_vkVoidFunction)bind_image;
    if (!strcmp(name, "vkCmdBlitImage")) return (PFN_vkVoidFunction)blit;
    if (!strcmp(name, "vkCmdPipelineBarrier")) return (PFN_vkVoidFunction)barrier;
    return NULL;
}
static void destroy_buffer(VkDevice d, VkBuffer b, const VkAllocationCallbacks *a) {}
static void frame(uint32_t pitch)
{
    VkBufferImageCopy r = {.bufferRowLength = pitch, .imageSubresource = {1, 0, 0, 1},
                           .imageOffset = {0, 8, 0}, .imageExtent = {WIDTH, HEIGHT, 1}};
    CmdCopyImageToBufferNoMutable(NULL, src, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, buf, 1, &r);
}
static VkResult make_device(VkPhysicalDevice p, const VkDeviceCreateInfo *c,
                            const VkAllocationCallbacks *a, VkDevice *d)
{
    calls++;
    assert(c->enabledExtensionCount == 1 || c->enabledExtensionCount == 2);
    if (c->enabledExtensionCount == 2) {
        assert(!strcmp(c->ppEnabledExtensionNames[1], VK_KHR_EXTERNAL_MEMORY_FD_EXTENSION_NAME));
        requested_fd++;
        if (refuse_fd) return VK_ERROR_EXTENSION_NOT_PRESENT;
    }
    *d = dev;
    return VK_SUCCESS;
}
static PFN_vkVoidFunction instance_proc(VkInstance i, const char *name)
{
    return !strcmp(name, "vkCreateDevice") ? (PFN_vkVoidFunction)make_device : NULL;
}
static void test_direct(void)
{
    VkDevice d;
    const char *ext[] = {VK_KHR_SWAPCHAIN_EXTENSION_NAME, VK_KHR_EXTERNAL_MEMORY_FD_EXTENSION_NAME};
    VkDeviceCreateInfo info = {.sType=VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
                               .enabledExtensionCount=1, .ppEnabledExtensionNames=ext};
    next_gipa = instance_proc;
    want_wsi = 1;
    setenv("QUEST1_WSI_DIRECT", "0", 1);
    assert(CreateDeviceTrampoline(NULL, &info, NULL, &d) == VK_SUCCESS);
    assert(calls == 1 && !requested_fd && !accepted_fd);
    setenv("QUEST1_WSI_DIRECT", "1", 1);
    assert(CreateDeviceTrampoline(NULL, &info, NULL, &d) == VK_SUCCESS);
    assert(calls == 2 && requested_fd == 1 && accepted_fd && info.enabledExtensionCount == 1);
    refuse_fd = 1;
    assert(CreateDeviceTrampoline(NULL, &info, NULL, &d) == VK_SUCCESS);
    assert(calls == 4 && requested_fd == 2 && !accepted_fd);
    info.enabledExtensionCount = 2; // never drop an extension the application requires
    assert(CreateDeviceTrampoline(NULL, &info, NULL, &d) == VK_ERROR_EXTENSION_NOT_PRESENT);
    assert(calls == 5 && requested_fd == 3);
    want_wsi = 0;
}
int main(void)
{
    test_direct();
    setenv("QUEST1_VKSHIM_MAX_FPS", "50", 1); // 20 ms a full-frame readback (see the end)
    down_gdpa = get_proc;
    real_create_image = create;
    real_destroy_image = destroy;
    real_copy_image_to_buffer = copy_buffer;
    rb_destroy = destroy_buffer;
    cached_type = 1;
    rb_linear_enabled = true;
    nm_put((struct nm_entry){src, VK_FORMAT_B8G8R8A8_UNORM, dev, WIDTH, HEIGHT+8});
    rb_tab[rb_n++] = (__typeof__(rb_tab[0])){dev, VK_FORMAT_B8G8R8A8_UNORM, WIDTH, HEIGHT+8, staged};
    struct mc_entry *e = mc_slot(mem);
    *e = (struct mc_entry){mem, dev, BYTES, 1};
    rb_bound(dev, buf, mem, 4096);
    frame(0); // suballocation
    rb_bound(dev, buf, mem, 0);
    frame(WIDTH+1);
    e->size += 4096;
    frame(0);
    e->size = BYTES;
    assert(copies == 3 && !created);
    padding = 64;
    frame(0);
    padding = 0;
    fail_bind = 1;
    frame(0);
    fail_bind = 0;
    assert(copies == 5 && created == 2 && destroyed == 2);
    frame(0);
    frame(WIDTH);
    assert(blits == 2 && published == 2 && copies == 5 && created == 3);
    rb_DestroyBuffer(dev, buf, NULL);
    frame(0); // a reused buffer handle must not see the old image
    assert(destroyed == 3 && copies == 6);
    rb_bound(dev, buf, mem, 0);
    frame(0);
    mc_FreeMemory(dev, mem, NULL); // the allocation lives on in the cache
    assert(e->cached && destroyed == 4);
    frame(0);
    assert(blits == 3 && published == 3 && copies == 7);
    // Refill after quiet time, independent of how long earlier driver checks took.
    fps_last = fps_now() - 2;
    frame(0);
    assert(fps_tokens == 7);
    // A menu-sized read from a full backing image still blits, without using page credits.
    VkBufferImageCopy menu = {.imageSubresource = {1, 0, 0, 1},
                              .imageOffset = {0, 8, 0}, .imageExtent = {450, 1024, 1}};
    CmdCopyImageToBufferNoMutable(NULL, src, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, buf, 1, &menu);
    assert(fps_tokens == 7 && copies == 9);
    fps_tokens = 0;
    fps_last = fps_now();
    // Four more frames at 50/s need four slots (20 ms each).
    struct timespec a, b;
    clock_gettime(CLOCK_MONOTONIC, &a);
    for (int i = 0; i < 4; i++)
        frame(0);
    clock_gettime(CLOCK_MONOTONIC, &b);
    double ms = (b.tv_sec - a.tv_sec) * 1e3 + (b.tv_nsec - a.tv_nsec) / 1e6;
    assert(ms >= 70 && ms < 2000);
    return 0;
}
"""
