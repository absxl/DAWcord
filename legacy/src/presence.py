import sys
import os

_pres_dir = os.path.dirname(os.path.abspath(__file__))
if _pres_dir not in sys.path:
    sys.path.insert(0, _pres_dir)

try:
    from config import LARGE_IMAGE, SMALL_IMAGE_PLAY, SMALL_IMAGE_PAUSE
except ImportError:
    LARGE_IMAGE = "fl_logo"
    SMALL_IMAGE_PLAY = "icon_play"
    SMALL_IMAGE_PAUSE = "icon_pause"


def build_presence(state: dict, play_start: float, status: str, app_state: dict) -> dict:
    project = state.get("project", "")
    playing = state.get("playing", False)

    app_state["current_fl_project"] = project

    custom_name = app_state.get("custom_project_name", "")
    custom_enabled = app_state.get("custom_name_enabled", False)
    show_ext = app_state.get("show_flp_extension", True)

    if custom_enabled and custom_name:
        project = custom_name
    elif not custom_name and custom_enabled:
        pass
    elif custom_name:
        pass

    if not show_ext and project.lower().endswith(".flp"):
        project = project[:-4]

    if not project:
        project = "FL Studio"

    details = project
    state_text = status if playing else "Idle in FL Studio"
    small_img = SMALL_IMAGE_PLAY if playing else SMALL_IMAGE_PAUSE
    small_txt = status if playing else "Idle"

    kwargs = dict(
        details=details,
        state=state_text,
        large_image=LARGE_IMAGE,
        large_text="FL Studio",
        small_image=small_img,
        small_text=small_txt,
    )
    if playing and play_start > 0:
        kwargs["start"] = int(play_start)

    return kwargs
