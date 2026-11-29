import os
import time
import threading
import logging
import sys

_tray_dir = os.path.dirname(os.path.abspath(__file__))
if _tray_dir not in sys.path:
    sys.path.insert(0, _tray_dir)

import pystray
import webbrowser
import json

from config import GITHUB_REPO, VERSION
from settings import get_log_dir
from ui.menu import _make_tray_icon

log = logging.getLogger("fl_rpc")


def _run_tray(stop_event, icon_ref, app_state, rpc, solarized_menu, build_presence_func):
    log.info("Initializing system tray...")
    log.info("Menu initialized")

    try:
        import keyboard
        HAS_KEYBOARD = True
    except ImportError:
        HAS_KEYBOARD = False

    if HAS_KEYBOARD:
        try:
            def toggle_menu():
                solarized_menu.show()

            keyboard.add_hotkey("ctrl+shift+f", toggle_menu)
            log.info("Keyboard shortcut registered: Ctrl+Shift+F opens menu")

            def reset_timer():
                if solarized_menu:
                    solarized_menu.reset_session_timer()
                else:
                    app_state["session_start"] = time.time()

            keyboard.add_hotkey("ctrl+shift+r", reset_timer)
            log.info("Keyboard shortcut registered: Ctrl+Shift+R resets timer")
        except Exception as e:
            log.warning("Could not register keyboard shortcut: %s", e)

    def _get_startup_path():
        import winreg
        key = winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_READ,
        )
        try:
            value, _ = winreg.QueryValueEx(key, "FLDiscordRPC")
            winreg.CloseKey(key)
            return True
        except FileNotFoundError:
            winreg.CloseKey(key)
            return False
        except Exception:
            winreg.CloseKey(key)
            return False

    def _set_startup(enable):
        import winreg
        import sys
        key = winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_WRITE,
        )
        try:
            if enable:
                exe_path = sys.executable
                script_path = os.path.abspath(__file__)
                startup_cmd = f'"{exe_path}" "{script_path}"'
                winreg.SetValueEx(key, "FLDiscordRPC", 0, winreg.REG_SZ, startup_cmd)
            else:
                try:
                    winreg.DeleteValue(key, "FLDiscordRPC")
                except FileNotFoundError:
                    pass
            winreg.CloseKey(key)
        except Exception:
            winreg.CloseKey(key)

    def toggle_startup(icon, _):
        current = _get_startup_path()
        _set_startup(not current)

    def on_show_menu(icon, _):
        solarized_menu.show()

    def on_open_log(icon, _):
        os.startfile(get_log_dir())

    def on_donate(icon, _):
        webbrowser.open("https://www.paypal.com/donate/?hosted_button_id=VQWNYHWLKV9DL")

    def on_discord(icon, _):
        webbrowser.open("https://discord.gg/jeM65U49Rt")

    def on_check_update(icon, _):
        import urllib.request

        def check():
            try:
                url = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
                req = urllib.request.Request(url, headers={"User-Agent": "FL-Discord"})
                with urllib.request.urlopen(req, timeout=10) as response:
                    data = json.loads(response.read())
                    latest = data.get("tag_name", "").lstrip("v")
                    if latest > VERSION:
                        webbrowser.open(
                            data.get(
                                "html_url",
                                "https://github.com/absxl/FL-Discord/releases",
                            )
                        )
            except Exception:
                pass

        threading.Thread(target=check, daemon=True).start()

    def on_quit(icon, _):
        if stop_event:
            stop_event.set()
        if solarized_menu and solarized_menu.root:
            solarized_menu.root.destroy()

    def get_startup_label():
        return "Run at Startup ✓" if _get_startup_path() else "Run at Startup"

    def create_menu():
        menu = pystray.Menu(
            pystray.MenuItem("FL Discord RPC", None, enabled=False),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Open Menu", on_show_menu),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem(lambda _: get_startup_label(), toggle_startup),
            pystray.MenuItem("Open Log Folder", on_open_log),
            pystray.MenuItem("Check for Updates", on_check_update),
            pystray.MenuItem("Join Discord", on_discord),
            pystray.MenuItem("Donate", on_donate),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Quit", on_quit),
        )
        return menu

    icon = pystray.Icon(
        "fl_discord_rpc",
        _make_tray_icon(),
        menu=create_menu(),
    )

    icon_ref[0] = icon
    log.info("Starting tray icon...")
    icon.run()
    log.info("Tray icon stopped")
