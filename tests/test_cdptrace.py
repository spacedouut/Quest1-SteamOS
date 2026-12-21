"""Time off-screen captures separately from Chromium's render and presentation events."""
from pathlib import Path
import runpy


def test_capture_timing(root):
    summary = runpy.run_path(str(Path(root) / 'tools/headset-dev/cdptrace.py'))['capture_summary']

    def request(phase, t, pid=1, scope='global'):
        return dict(name='CopyOutputRequest', ts=t, ph=phase, pid=pid, id2={scope: '0x1'})

    def paint(t):
        return dict(name='CefRenderWidgetHostViewOSR::OnPaint', ts=t, ph='X')

    # Traces are delivered in batches. Global IDs can cross processes, local ones cannot.
    trace = [request('e', 1), request('b', 1000), request('b', 5000), request('e', 7000),
             request('e', 91000, 2), request('b', 3000, 3, 'local'), request('e', 4000, 4, 'local'),
             request('b', 99000), paint(2), paint(50002), paint(100002)]
    assert summary(reversed(trace)) == ([2, 90], 20)
    assert summary([request('b', 3), paint(100)]) == ([], None)
