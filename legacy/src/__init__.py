import os
import sys
import subprocess
import ctypes
import logging
import time
import threading

_src_dir = os.path.dirname(os.path.abspath(__file__))
if _src_dir not in sys.path:
    sys.path.insert(0, _src_dir)

from config import DISCORD_CLIENT_ID, VERSION, POLL_INTERVAL, CLEAR_AFTER
from settings import load_config, save_config, get_log_dir, get_log_file, log
from fl_window import _find_fl_window, _read_fl_state
from discord_rpc import DiscordRPC
from presence import build_presence
from ui.menu import SolarizedMenu
from session import SessionTracker


def _pip_install(pkg, import_name=None):
    import_name = import_name or pkg
    try:
        __import__(import_name)
        return True
    except ImportError:
        pass
    print(f"Installing {pkg}...")
    r = subprocess.run(
        [sys.executable, "-m", "pip", "install", pkg, "--quiet", "--user"],
        capture_output=True,
    )
    try:
        __import__(import_name)
        return True
    except ImportError:
        return False


for _pkg, _imp in [
    ("pypresence", "pypresence"),
    ("pystray", "pystray"),
    ("Pillow", "PIL"),
    ("pywin32", "win32gui"),
    ("keyboard", "keyboard"),
]:
    if not _pip_install(_pkg, _imp):
        ctypes.windll.user32.MessageBoxW(
            0,
            f"Failed to install required package: {_pkg}\n"
            "Please run:  pip install " + _pkg,
            "FL Discord RPC — Setup Error",
            0x10,
        )
        sys.exit(1)


app_state = {
    "playing": True,
    "session_start": 0.0,
    "status": "Mixing",
    "theme": "dark",
    "today_session_time": 0.0,
    "current_session_time": 0.0,
    "custom_project_name": "",
    "custom_name_enabled": False,
    "show_flp_extension": True,
    "activity_enabled": True,
    "current_fl_project": "",
}


def main():
    log.info("=" * 60)
    log.info("FL Discord RPC v1.0")
    log.info("=" * 60)

    if DISCORD_CLIENT_ID == "YOUR_CLIENT_ID_HERE":
        log.error("Discord Client ID not configured!")
        ctypes.windll.user32.MessageBoxW(
            0,
            "You haven't set your Discord Client ID!\n\n"
            "Open fl_discord_rpc.py and replace\n"
            "YOUR_CLIENT_ID_HERE\n"
            "with your Discord Application ID.",
            "FL Discord RPC — Setup Required",
            0x30,
        )
        return

    config = load_config()
    app_state["playing"] = config.get("playing", True)
    app_state["status"] = config.get("status", "Mixing")
    app_state["theme"] = config.get("theme", "dark")
    app_state["today_session_time"] = config.get("today_session_time", 0.0)
    app_state["custom_project_name"] = config.get("custom_project_name", "")
    app_state["custom_name_enabled"] = config.get("custom_name_enabled", False)
    app_state["show_flp_extension"] = config.get("show_flp_extension", True)
    app_state["activity_enabled"] = config.get("activity_enabled", True)

    log.info("Configuration loaded:")
    log.info("  - Playing: %s", app_state["playing"])
    log.info("  - Status: %s", app_state["status"])
    log.info("  - Theme: %s", app_state["theme"])
    log.info("Starting FL Discord RPC...")

    session = SessionTracker()
    session.load_from_config(config)
    app_state["session"] = session

    stop_event = threading.Event()
    icon_ref = [None]

    rpc = DiscordRPC(DISCORD_CLIENT_ID)
    last_seen_fl = 0.0
    fl_was_open = False
    last_project = ""

    solarized_menu = SolarizedMenu(lambda: _quit(stop_event, rpc, config, session))
    solarized_menu.set_app_state(app_state, rpc)

    from tray import _run_tray

    tray_thread = threading.Thread(
        target=_run_tray,
        args=(stop_event, icon_ref, app_state, rpc, solarized_menu, build_presence),
        daemon=True,
    )
    tray_thread.start()

    log.info("Main loop started. Waiting for FL Studio...")

    rpc.ensure_connection()

    while not stop_event.is_set():
        hwnd, title = _find_fl_window()

        if hwnd is None:
            if fl_was_open:
                closed_duration = time.monotonic() - last_seen_fl
                if closed_duration > CLEAR_AFTER:
                    rpc.clear()
                    fl_was_open = False
                    log.info("FL Studio closed — presence cleared after %.1f seconds", closed_duration)
        else:
            last_seen_fl = time.monotonic()
            if not fl_was_open:
                log.info("FL Studio detected! Window: '%s'", title)
            fl_was_open = True

            state = _read_fl_state(hwnd, title)

            if state["project"] != last_project:
                log.info("Project changed: '%s' -> '%s'", last_project or "(none)", state["project"])
                last_project = state["project"]

            if solarized_menu:
                solarized_menu.update_fl_label()

            state["playing"] = app_state["playing"]

            if app_state["playing"]:
                session = app_state.get("session")
                if session and session.session_start == 0:
                    session.start_session()
                    log.info("Session timer started")

            rpc_start = 0
            session = app_state.get("session")
            if session and app_state["playing"] and session.session_start > 0:
                rpc_start = session.session_start
            
            kwargs = build_presence(state, rpc_start, app_state["status"], app_state)

            last_playing = getattr(rpc, "_last_playing", None)
            last_status = getattr(rpc, "_last_status", None)
            force_update = (
                app_state["playing"] != last_playing
                or app_state["status"] != last_status
            )
            
            if app_state.get("activity_enabled", True):
                rpc.update(force=force_update, **kwargs)
            else:
                rpc.clear()
            rpc._last_playing = app_state["playing"]
            rpc._last_status = app_state["status"]

        time.sleep(POLL_INTERVAL)

    log.info("Saving configuration...")
    session = app_state.get("session")
    if session and session.is_playing:
        session.stop_session()
    session.save_to_config(config)
    save_config(config)
    log.info("Configuration saved.")
    rpc.close()
    log.info("=" * 60)
    log.info("FL Discord RPC stopped.")
    log.info("=" * 60)


def _quit(stop_event, rpc, config, session=None):
    if stop_event:
        stop_event.set()
    if session and session.is_playing:
        session.stop_session()
    if session:
        session.save_to_config(config)
    save_config(config)
    rpc.close()


if __name__ == "__main__":
    main()
