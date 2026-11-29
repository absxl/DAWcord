import re
import win32gui
import win32process
import logging

log = logging.getLogger("fl_rpc")

FL_TITLE_RE = re.compile(
    r"(.+?)\s*-\s*FL Studio",
    re.IGNORECASE,
)


def _find_fl_window():
    """Return (hwnd, title) for the FL Studio main window, or (None, None)."""
    result = [None, None]

    def _cb(hwnd, _):
        if not win32gui.IsWindowVisible(hwnd):
            return
        title = win32gui.GetWindowText(hwnd)
        if " - FL Studio" in title:
            result[0] = hwnd
            result[1] = title

    win32gui.EnumWindows(_cb, None)
    return result[0], result[1]


def _get_fl_pid(hwnd):
    try:
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        return pid
    except Exception:
        return None


def _read_fl_state(hwnd, title: str) -> dict:
    m = FL_TITLE_RE.match(title.strip())
    project = (m.group(1) or "").strip() if m else ""
    if not project:
        project = "Unnamed"

    return {
        "project": project,
    }
