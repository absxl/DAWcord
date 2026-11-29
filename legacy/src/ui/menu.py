import os
import time
import logging
import threading
import sys

_menu_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _menu_dir not in sys.path:
    sys.path.insert(0, _menu_dir)

import tkinter as tk
from tkinter import ttk
from PIL import Image, ImageDraw

from ui.theme import THEMES
from config import STATUS_PRESETS
from settings import load_config, save_config, get_log_dir
from presence import build_presence

log = logging.getLogger("fl_rpc")


def _make_tray_icon():
    """Load fl_logo.png for the tray icon, fallback to generated icon on failure."""
    try:
        img = Image.open("fl_logo.png")
        img = img.resize((64, 64), Image.LANCZOS)
        if img.mode != "RGBA":
            img = img.convert("RGBA")
        return img
    except Exception as e:
        log.warning("Failed to load fl_logo.png for tray: %s", e)
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([2, 2, 62, 62], radius=14, fill=(255, 126, 0, 255))
    d.ellipse([14, 8, 46, 40], fill=(255, 255, 255, 255))
    d.ellipse([22, 16, 34, 28], fill=(255, 126, 0, 255))
    d.rounded_rectangle([28, 35, 36, 56], radius=4, fill=(255, 255, 255, 255))
    return img


class SolarizedMenu:
    def __init__(self, on_quit_callback):
        self.on_quit = on_quit_callback
        self.main_frame = None
        self.root = None
        self.app_state = None
        self.rpc = None

    def set_app_state(self, app_state, rpc):
        self.app_state = app_state
        self.rpc = rpc
        self.session = app_state.get("session")

    def _create_window(self):
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("absxl.fldiscordrpc")
        except Exception as e:
            log.warning("Failed to set AppUserModelID: %s", e)

        config = load_config()
        theme_name = config.get("theme", "dark")
        colors = THEMES[theme_name]

        root = tk.Tk()
        root.withdraw()
        root.configure(bg=colors["bg"])

        screen_x = root.winfo_screenwidth() - 240
        screen_y = 50

        menu = tk.Toplevel(root)
        menu.title("FL Discord - @absxl")
        menu.geometry(f"240x700+{screen_x}+{screen_y}")
        menu.minsize(200, 400)
        menu.configure(bg=colors["bg"])
        menu.attributes("-topmost", True)
        menu.attributes("-alpha", 0.95)
        menu.overrideredirect(True)
        self.root = menu

        def set_icon():
            try:
                icon_img = Image.open("fl_logo.png")
                ico_path = os.path.join(get_log_dir(), "fl_icon.ico")
                icon_img.save(ico_path, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
                menu.wm_iconbitmap(ico_path)
                root.iconphoto(True, tk.PhotoImage(data=icon_img.resize((32, 32), Image.LANCZOS).tobytes(), format="PNG"))
            except Exception as e:
                log.warning("Failed to set window icon: %s", e)

        menu.after(100, set_icon)

        self.main_frame = tk.Frame(menu, bg=colors["bg"], padx=0, pady=0)
        self.main_frame.pack(fill="both", expand=True)

        header_frame = tk.Frame(
            self.main_frame, bg=colors["accent"], cursor="fleur", height=40
        )
        header_frame.pack(fill="x")
        header_frame.pack_propagate(False)

        def start_drag(event):
            menu._drag_start_x = event.x
            menu._drag_start_y = event.y

        def do_drag(event):
            x = menu.winfo_x() + (event.x - menu._drag_start_x)
            y = menu.winfo_y() + (event.y - menu._drag_start_y)
            menu.geometry(f"+{x}+{y}")

        header_frame.bind("<Button-1>", start_drag)
        header_frame.bind("<B1-Motion>", do_drag)

        try:
            logo_img = Image.open("fl_logo.png")
            logo_img = logo_img.resize((24, 24), Image.LANCZOS)
            self._header_logo = tk.PhotoImage(data=logo_img.tobytes(), format="PNG")
            logo_label = tk.Label(
                header_frame, image=self._header_logo, bg=colors["accent"]
            )
            logo_label.pack(side="left", padx=(10, 5), pady=5)
        except Exception as e:
            log.warning("Failed to load fl_logo.png: %s", e)
            logo_canvas = tk.Canvas(
                header_frame,
                width=24,
                height=24,
                bg=colors["accent"],
                highlightthickness=0,
            )
            logo_canvas.create_oval(2, 2, 22, 22, fill=colors["highlight"], outline="")
            logo_canvas.create_oval(6, 6, 18, 18, fill=colors["accent"], outline="")
            logo_canvas.create_rectangle(
                10, 16, 14, 22, fill=colors["highlight"], outline=""
            )
            logo_canvas.pack(side="left", padx=(10, 5), pady=5)

        playing = self.app_state["playing"]
        play_color = colors["green"] if playing else colors["blue"]
        self._header_status_label = tk.Label(
            header_frame,
            text="Playing" if playing else "Idle",
            font=("Segoe UI", 9, "bold"),
            bg=play_color,
            fg="white",
            padx=10,
            pady=3,
            cursor="hand2",
        )
        self._header_status_label.pack(side="left", padx=(5, 0), pady=5)
        self._header_status_label.bind("<Button-1>", lambda e: self._toggle_play_idle())

        header_right_frame = tk.Frame(header_frame, bg=colors["accent"])
        header_right_frame.pack(side="right", padx=5)

        self._header_session_label = tk.Label(
            header_right_frame,
            text=self._get_session_time_string(),
            font=("Segoe UI", 9),
            bg=colors["accent"],
            fg=colors["highlight"],
        )
        self._header_session_label.pack(side="left", padx=3)

        def update_header_session_time():
            try:
                if (
                    hasattr(self, "_header_session_label")
                    and self._header_session_label.winfo_exists()
                ):
                    time_str = self._get_session_time_string()
                    self._header_session_label.config(text=time_str)
                    self._header_session_label.after(1000, update_header_session_time)
            except Exception as e:
                log.error(f"Session time update error: {e}")

        update_header_session_time()

        reset_btn = tk.Button(
            header_right_frame,
            text="↺",
            font=("Segoe UI", 9, "bold"),
            bg=colors["blue"],
            fg="white",
            activebackground=colors["hover"],
            activeforeground=colors["fg"],
            relief="flat",
            bd=0,
            padx=4,
            cursor="hand2",
            command=self.reset_session_timer,
        )
        reset_btn.pack(side="left", padx=2)

        close_btn = tk.Button(
            header_right_frame,
            text="x",
            font=("Segoe UI", 9, "bold"),
            bg=colors["accent"],
            fg="#dc322f",
            activebackground="#dc322f",
            activeforeground="white",
            relief="flat",
            bd=0,
            padx=6,
            cursor="hand2",
            command=self.hide_window,
        )
        close_btn.pack(side="left", padx=(8, 0))

        content_frame = tk.Frame(self.main_frame, bg=colors["bg"], padx=10, pady=10)
        content_frame.pack(fill="both", expand=True)

        self.content_frame = content_frame
        self._build_buttons(content_frame, colors)

        menu.bind("<FocusOut>", lambda e: self._on_focus_out())
        menu.bind("<Escape>", lambda e: self.hide_window())
        menu.protocol("WM_DELETE_WINDOW", self.hide_window)

        menu.lift()
        root.mainloop()

    def _on_focus_out(self):
        pass

    def _build_buttons(self, parent, colors):
        self.activity_enabled_var = tk.BooleanVar(value=self.app_state.get("activity_enabled", True))

        def on_activity_toggle():
            self.app_state["activity_enabled"] = self.activity_enabled_var.get()
            config = load_config()
            save_config({"activity_enabled": self.app_state["activity_enabled"]})
            self._update_discord_status_display()

        discord_frame = tk.Frame(parent, bg=colors["bg"])
        discord_frame.pack(pady=(0, 5))

        tk.Checkbutton(
            discord_frame,
            variable=self.activity_enabled_var,
            command=on_activity_toggle,
            bg=colors["bg"],
            fg=colors["fg"],
            activebackground=colors["bg"],
            activeforeground=colors["fg"],
            selectcolor=colors["bg"],
            relief="flat",
            cursor="hand2",
        ).pack(side="left")

        self._discord_status_label = tk.Label(
            discord_frame,
            text="Discord: Connecting...",
            font=("Papyrus", 9, "bold"),
            bg=colors["bg"],
            fg=colors["fg"],
        )
        self._discord_status_label.pack(side="left", padx=(5, 0))

        def update_discord_status_main():
            try:
                if (
                    hasattr(self, "_discord_status_label")
                    and self._discord_status_label.winfo_exists()
                ):
                    self._update_discord_status_display()
                    self._discord_status_label.after(2000, update_discord_status_main)
            except Exception:
                pass

        update_discord_status_main()

        tk.Label(
            parent,
            text="Status",
            font=("Segoe UI", 9, "bold"),
            bg=colors["bg"],
            fg=colors["accent"],
        ).pack()

        for status in STATUS_PRESETS:
            is_selected = status == self.app_state["status"]
            bg = colors["accent"] if is_selected else colors["hover"]
            txt = f"{status} ✓" if is_selected else status
            self._add_status_button(
                parent,
                txt,
                bg,
                colors["highlight"] if is_selected else colors["fg"],
                lambda s=status: self.set_status(s),
            ).pack(fill="x", pady=1, padx=5)

        config = load_config()
        custom_statuses = config.get("custom_statuses", [])[:3]

        if custom_statuses:
            tk.Label(
                parent,
                text="Custom",
                font=("Segoe UI", 8, "bold"),
                bg=colors["bg"],
                fg=colors["fg"],
            ).pack()

            for status in custom_statuses:
                is_selected = status == self.app_state["status"]
                bg = colors["accent"] if is_selected else colors["hover"]
                txt = f"{status} ✓" if is_selected else status

                row_frame = tk.Frame(parent, bg=colors["bg"])
                row_frame.pack(fill="x", pady=1)

                self._add_status_button(
                    row_frame,
                    txt,
                    bg,
                    colors["highlight"] if is_selected else colors["fg"],
                    lambda s=status: self.set_status(s),
                ).pack(side="left", fill="x", expand=True, padx=(5, 0))

                delete_btn = tk.Button(
                    row_frame,
                    text="x",
                    font=("Segoe UI", 8, "bold"),
                    bg=colors["hover"],
                    fg=colors["fg"],
                    activebackground="#dc322f",
                    activeforeground="white",
                    relief="flat",
                    bd=0,
                    cursor="hand2",
                    width=2,
                    command=lambda s=status: self.delete_custom_status(s),
                )
                delete_btn.pack(side="right", padx=(2, 5))

            custom_frame = tk.Frame(parent, bg=colors["bg"])
            custom_frame.pack(fill="x", pady=(5, 0), padx=5)

            self.custom_entry = tk.Entry(
                custom_frame,
                font=("Segoe UI", 9),
                bg=colors["hover"],
                fg=colors["fg"],
                insertbackground=colors["fg"],
                relief="flat",
                bd=0,
            )
            self.custom_entry.pack(side="left", fill="x", expand=True, padx=(0, 3))
            self.custom_entry.bind("<Return>", lambda e: self.add_custom_status())

            add_btn = tk.Button(
                custom_frame,
                text="+",
                font=("Segoe UI", 10, "bold"),
                bg=colors["hover"],
                fg=colors["fg"],
                activebackground=colors["accent"],
                activeforeground=colors["highlight"],
                relief="flat",
                bd=0,
                cursor="hand2",
                width=2,
                command=self.add_custom_status,
            )
            add_btn.pack(side="right")

        tk.Label(
            parent,
            text="Custom FLP Name",
            font=("Segoe UI", 9, "bold"),
            bg=colors["bg"],
            fg=colors["accent"],
        ).pack()

        self.current_fl_label = tk.Label(
            parent,
            text=f"FLP: {self.app_state.get('current_fl_project', 'None')[:25]}",
            font=("Segoe UI", 8),
            bg=colors["bg"],
            fg=colors["fg"],
        )
        self.current_fl_label.pack()

        custom_enabled = self.app_state.get("custom_name_enabled", False)
        custom_name = self.app_state.get("custom_project_name", "")
        if custom_enabled and custom_name:
            showing_text = f"→ {custom_name[:23]} (ON)"
            showing_color = colors["accent"]
        elif custom_name:
            showing_text = f"• {custom_name[:23]} (off)"
            showing_color = colors["fg"]
        else:
            showing_text = "No custom name"
            showing_color = colors["fg"]

        self.showing_label = tk.Label(
            parent,
            text=showing_text,
            font=("Segoe UI", 8),
            bg=colors["bg"],
            fg=showing_color,
        )
        self.showing_label.pack()

        custom_name_frame = tk.Frame(parent, bg=colors["bg"])
        custom_name_frame.pack(fill="x", pady=5, padx=5)

        self.custom_name_var = tk.BooleanVar(
            value=self.app_state.get("custom_name_enabled", False)
        )

        def on_checkbox_change():
            self.app_state["custom_name_enabled"] = self.custom_name_var.get()
            config = load_config()
            save_config(
                {
                    "playing": self.app_state["playing"],
                    "status": self.app_state["status"],
                    "theme": self.app_state.get("theme", "dark"),
                    "today_session_time": self.app_state.get("today_session_time", 0.0),
                    "custom_statuses": config.get("custom_statuses", []),
                    "custom_project_name": self.app_state.get("custom_project_name", ""),
                    "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
                    "show_flp_extension": self.app_state.get("show_flp_extension", True),
                }
            )
            if self.rpc:
                rpc_start = (
                    self.app_state["session_start"]
                    if self.app_state["playing"] and self.app_state["session_start"] > 0
                    else 0
                )
                state = {
                    "project": self.app_state.get("current_fl_project", "Unknown"),
                    "playing": self.app_state["playing"],
                }
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
                self.rpc.update(force=True, **kwargs)

        self.custom_name_checkbox = tk.Checkbutton(
            custom_name_frame,
            variable=self.custom_name_var,
            command=on_checkbox_change,
            bg=colors["bg"],
            fg=colors["fg"],
            activebackground=colors["bg"],
            activeforeground=colors["fg"],
            selectcolor=colors["bg"],
            relief="flat",
            cursor="hand2",
        )
        self.custom_name_checkbox.pack(side="left")

        self.custom_name_entry = tk.Entry(
            custom_name_frame,
            font=("Segoe UI", 9),
            bg=colors["hover"],
            fg=colors["fg"],
            insertbackground=colors["fg"],
            relief="flat",
            bd=0,
        )
        self.custom_name_entry.insert(0, self.app_state.get("custom_project_name", ""))
        self.custom_name_entry.pack(side="left", fill="x", expand=True, padx=(3, 3))
        self.custom_name_entry.bind(
            "<Return>", lambda e: self.set_custom_project_name()
        )

        clear_btn = tk.Button(
            custom_name_frame,
            text="x",
            font=("Segoe UI", 9, "bold"),
            bg=colors["hover"],
            fg=colors["fg"],
            activebackground="#dc322f",
            activeforeground="white",
            relief="flat",
            bd=0,
            cursor="hand2",
            width=2,
            command=lambda: self.clear_custom_project_name(),
        )
        clear_btn.pack(side="right")

        ext_frame = tk.Frame(parent, bg=colors["bg"])
        ext_frame.pack(fill="x", pady=(10, 0))

        self.show_ext_var = tk.BooleanVar(
            value=self.app_state.get("show_flp_extension", True)
        )

        def on_ext_change():
            self.app_state["show_flp_extension"] = self.show_ext_var.get()
            config = load_config()
            save_config(
                {
                    "playing": self.app_state["playing"],
                    "status": self.app_state["status"],
                    "theme": self.app_state.get("theme", "dark"),
                    "today_session_time": self.app_state.get("today_session_time", 0.0),
                    "custom_statuses": config.get("custom_statuses", []),
                    "custom_project_name": self.app_state.get("custom_project_name", ""),
                    "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
                    "show_flp_extension": self.app_state.get("show_flp_extension", True),
                }
            )
            if self.rpc:
                rpc_start = (
                    self.app_state["session_start"]
                    if self.app_state["playing"] and self.app_state["session_start"] > 0
                    else 0
                )
                state = {
                    "project": self.app_state.get("current_fl_project", "Unknown"),
                    "playing": self.app_state["playing"],
                }
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
                self.rpc.update(force=True, **kwargs)

        tk.Checkbutton(
            ext_frame,
            text="Show .flp extension",
            variable=self.show_ext_var,
            command=on_ext_change,
            bg=colors["bg"],
            fg=colors["fg"],
            activebackground=colors["bg"],
            activeforeground=colors["fg"],
            selectcolor=colors["bg"],
            relief="flat",
            cursor="hand2",
        ).pack(side="left")

        link_frame = tk.Frame(parent, bg=colors["bg"])
        link_frame.pack(fill="x", pady=1)

        self._add_button(
            link_frame, "Log", colors["hover"], colors["fg"], self.open_log
        ).pack(side="left", fill="both", expand=True, padx=(0, 1))

        self._add_button(
            link_frame, "Theme", colors["hover"], colors["fg"], self.toggle_theme
        ).pack(side="left", fill="both", expand=True, padx=(1, 0))

        link_frame2 = tk.Frame(parent, bg=colors["bg"])
        link_frame2.pack(fill="x", pady=1)

        self._add_button(
            link_frame2, "Discord", "#5865F2", "white", self.open_discord
        ).pack(side="left", fill="both", expand=True, padx=(0, 1))

        self._add_button(
            link_frame2, "Donate", "#0070BA", "white", self.open_donate
        ).pack(side="left", fill="both", expand=True, padx=(1, 0))

        self._add_button(parent, "Quit", "#dc322f", "white", self.quit_app).pack(
            fill="x", pady=(5, 0)
        )

        tk.Label(
            parent,
            text="@absol on github — All rights reserved • Open Source",
            font=("Segoe UI", 7),
            bg=colors["bg"],
            fg=colors["fg"],
        ).pack(pady=(10, 5))

    def _add_button(self, parent, text, bg, fg, command):
        colors = THEMES["dark"]
        btn = tk.Button(
            parent,
            text=text,
            font=("Segoe UI", 9, "bold"),
            bg=bg,
            fg=fg,
            activebackground=colors["accent"],
            activeforeground=colors["highlight"],
            relief="flat",
            bd=0,
            padx=10,
            pady=6,
            cursor="hand2",
            anchor="center",
            command=command,
        )
        return btn

    def _add_status_button(self, parent, text, bg, fg, command):
        colors = THEMES["dark"]
        btn = tk.Button(
            parent,
            text=text,
            font=("Segoe UI", 9),
            bg=bg,
            fg=fg,
            activebackground=colors["accent"],
            activeforeground=colors["highlight"],
            relief="flat",
            bd=0,
            padx=10,
            pady=5,
            cursor="hand2",
            anchor="w",
            command=command,
        )
        return btn

    def _update_discord_status_display(self):
        try:
            activity_enabled = self.app_state.get("activity_enabled", True)
            connected = getattr(self.rpc, "_connected", False) if self.rpc else False

            if not activity_enabled:
                text = "Disabled"
                color = "#e74c3c"
            elif connected:
                text = "Connected"
                color = "#2ecc71"
            else:
                text = "Disconnected"
                color = "#e74c3c"

            if hasattr(self, "_discord_status_label") and self._discord_status_label.winfo_exists():
                self._discord_status_label.config(text=f"Discord: {text}", fg=color)
        except Exception:
            pass

    def open_donate(self):
        import webbrowser
        webbrowser.open("https://www.paypal.com/donate/?hosted_button_id=VQWNYHWLKV9DL")

    def open_discord(self):
        import webbrowser
        webbrowser.open("https://discord.gg/jeM65U49Rt")

    def _get_session_time_string(self):
        if self.session:
            return self.session.get_formatted_time()
        return "0s"

    def toggle_theme(self):
        config = load_config()
        current_theme = config.get("theme", "dark")
        new_theme = "light" if current_theme == "dark" else "dark"
        self.app_state["theme"] = new_theme
        config["theme"] = new_theme
        save_config(config)

        if self.root:
            self.root.destroy()
            self.root = None
            self.main_frame = None
        self._create_window()

    def update_fl_label(self):
        try:
            if (
                hasattr(self, "current_fl_label")
                and self.current_fl_label
                and self.current_fl_label.winfo_exists()
            ):
                current_project = self.app_state.get("current_fl_project", "None")
                self.current_fl_label.config(text=f"FLP: {current_project[:25]}")
        except RuntimeError:
            pass

        try:
            if (
                hasattr(self, "showing_label")
                and self.showing_label
                and self.showing_label.winfo_exists()
            ):
                theme_name = self.app_state.get("theme", "dark")
                colors = THEMES[theme_name]
                custom_enabled = self.app_state.get("custom_name_enabled", False)
                custom_name = self.app_state.get("custom_project_name", "")
                if custom_enabled and custom_name:
                    showing_text = f"→ {custom_name[:23]} (ON)"
                    showing_color = colors["accent"]
                elif custom_name:
                    showing_text = f"• {custom_name[:23]} (off)"
                    showing_color = colors["fg"]
                else:
                    showing_text = "No custom name"
                    showing_color = colors["fg"]
                self.showing_label.config(text=showing_text, fg=showing_color)
        except RuntimeError:
            pass

    def show(self):
        try:
            if self.root is not None:
                try:
                    self.root.deiconify()
                    self.root.lift()
                    return
                except:
                    pass
            t = threading.Thread(target=self._create_window, daemon=True)
            t.start()
        except Exception as e:
            log.error("SolarizedMenu.show() error: %s", e)

    def hide(self):
        if self.root:
            self.root.withdraw()

    def hide_window(self):
        try:
            self.hide()
        except RuntimeError:
            pass

    def _update_header_status(self):
        try:
            theme_name = self.app_state.get("theme", "dark")
            colors = THEMES[theme_name]
            if (
                hasattr(self, "_header_status_label")
                and self._header_status_label.winfo_exists()
            ):
                play_color = colors["green"] if self.app_state["playing"] else colors["blue"]
                self._header_status_label.config(
                    text="Playing" if self.app_state["playing"] else "Idle", bg=play_color
                )
        except Exception as e:
            log.error("Failed to update header status: %s", e)

    def toggle_play(self):
        self.app_state["playing"] = True
        if self.session:
            self.session.start_session()
        config = load_config()
        save_config(
            {
                "playing": self.app_state["playing"],
                "status": self.app_state["status"],
                "today_session_time": self.session.get_total_time() if self.session else 0.0,
                "custom_statuses": config.get("custom_statuses", []),
                "custom_project_name": self.app_state.get("custom_project_name", ""),
                "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
            }
        )

        if self.rpc:
            rpc_start = self.session.session_start if self.session else 0
            state = {
                "project": self.app_state.get("current_fl_project", "Unknown"),
                "playing": self.app_state["playing"],
            }
            kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            self.rpc.update(force=True, **kwargs)
            self.rpc._last_status = self.app_state["status"]
            self.rpc._last_playing = self.app_state["playing"]

        self._rebuild_current_window()
        self._update_header_status()

    def toggle_idle(self):
        if self.session:
            self.session.stop_session()
        
        self.app_state["playing"] = False
        config = load_config()
        save_config(
            {
                "playing": self.app_state["playing"],
                "status": self.app_state["status"],
                "today_session_time": self.session.get_total_time() if self.session else 0.0,
                "custom_statuses": config.get("custom_statuses", []),
                "custom_project_name": self.app_state.get("custom_project_name", ""),
                "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
            }
        )

        if self.rpc:
            rpc_start = 0
            state = {
                "project": self.app_state.get("current_fl_project", "Unknown"),
                "playing": self.app_state["playing"],
            }
            try:
                from src.presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            except ImportError:
                from presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            self.rpc.update(force=True, **kwargs)
            self.rpc._last_status = self.app_state["status"]
            self.rpc._last_playing = self.app_state["playing"]

        self._rebuild_current_window()
        self._update_header_status()

    def reset_session_timer(self):
        self.app_state["session_start"] = time.time()
        try:
            if hasattr(self, "_header_session_label") and self._header_session_label.winfo_exists():
                self._header_session_label.config(text=self._get_session_time_string())
        except Exception as e:
            log.warning("Failed to update session label: %s", e)

    def _toggle_play_idle(self):
        if self.app_state["playing"]:
            self.toggle_idle()
        else:
            self.toggle_play()

    def set_custom_project_name(self, name=None):
        if name is None:
            name = (
                self.custom_name_entry.get().strip()
                if hasattr(self, "custom_name_entry")
                else ""
            )
        self.app_state["custom_project_name"] = name
        config = load_config()
        save_config(
            {
                "playing": self.app_state["playing"],
                "status": self.app_state["status"],
                "custom_statuses": config.get("custom_statuses", []),
                "custom_project_name": name,
                "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
            }
        )

        if self.rpc:
            rpc_start = (
                self.app_state["session_start"]
                if self.app_state["playing"] and self.app_state["session_start"] > 0
                else 0
            )
            state = {
                "project": self.app_state.get("current_fl_project", "Unknown"),
                "playing": self.app_state["playing"],
            }
            try:
                from src.presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            except ImportError:
                from presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            self.rpc.update(force=True, **kwargs)

        self._rebuild_current_window()

    def clear_custom_project_name(self):
        self.app_state["custom_project_name"] = ""
        self.app_state["custom_name_enabled"] = False
        config = load_config()
        save_config(
            {
                "playing": self.app_state["playing"],
                "status": self.app_state["status"],
                "custom_statuses": config.get("custom_statuses", []),
                "custom_project_name": "",
                "custom_name_enabled": False,
            }
        )

        if self.rpc:
            rpc_start = (
                self.app_state["session_start"]
                if self.app_state["playing"] and self.app_state["session_start"] > 0
                else 0
            )
            state = {
                "project": self.app_state.get("current_fl_project", "Unknown"),
                "playing": self.app_state["playing"],
            }
            try:
                from src.presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            except ImportError:
                from presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            self.rpc.update(force=True, **kwargs)

        self._rebuild_current_window()

    def set_status(self, status):
        self.app_state["status"] = status
        config = load_config()
        custom_statuses = config.get("custom_statuses", [])
        save_config(
            {
                "playing": self.app_state["playing"],
                "status": self.app_state["status"],
                "custom_statuses": custom_statuses,
                "custom_project_name": self.app_state.get("custom_project_name", ""),
                "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
            }
        )

        if self.rpc:
            rpc_start = (
                self.app_state["session_start"]
                if self.app_state["playing"] and self.app_state["session_start"] > 0
                else 0
            )
            state = {
                "project": self.app_state.get("current_fl_project", "Unknown"),
                "playing": self.app_state["playing"],
            }
            try:
                from src.presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            except ImportError:
                from presence import build_presence
                kwargs = build_presence(state, rpc_start, self.app_state["status"], self.app_state)
            self.rpc.update(force=True, **kwargs)
            self.rpc._last_status = self.app_state["status"]
            self.rpc._last_playing = self.app_state["playing"]

        self._rebuild_current_window()

    def add_custom_status(self):
        status = self.custom_entry.get().strip()
        if not status:
            return
        config = load_config()
        custom_statuses = config.get("custom_statuses", [])[:3]
        if status not in custom_statuses and len(custom_statuses) < 3:
            custom_statuses.append(status)
            save_config(
                {
                    "playing": self.app_state["playing"],
                    "status": self.app_state["status"],
                    "custom_statuses": custom_statuses,
                    "custom_project_name": self.app_state.get("custom_project_name", ""),
                    "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
                }
            )
        elif status in custom_statuses:
            pass
        elif len(custom_statuses) >= 3:
            pass
        self.custom_entry.delete(0, "end")
        self._rebuild_current_window()

    def delete_custom_status(self, status):
        config = load_config()
        custom_statuses = config.get("custom_statuses", [])
        if status in custom_statuses:
            custom_statuses.remove(status)
            save_config(
                {
                    "playing": self.app_state["playing"],
                    "status": self.app_state["status"],
                    "custom_statuses": custom_statuses,
                    "custom_project_name": self.app_state.get("custom_project_name", ""),
                    "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
                }
            )
        if self.app_state["status"] == status:
            self.app_state["status"] = STATUS_PRESETS[0]
            save_config(
                {
                    "playing": self.app_state["playing"],
                    "status": self.app_state["status"],
                    "custom_statuses": custom_statuses,
                    "custom_project_name": self.app_state.get("custom_project_name", ""),
                    "custom_name_enabled": self.app_state.get("custom_name_enabled", False),
                }
            )
        self._rebuild_current_window()

    def _rebuild_current_window(self):
        if self.content_frame:
            for widget in self.content_frame.winfo_children():
                widget.destroy()
            theme_name = self.app_state.get("theme", "dark")
            colors = THEMES[theme_name]
            self._build_buttons(self.content_frame, colors)

    def open_log(self):
        os.startfile(get_log_dir())

    def quit_app(self):
        self.hide()
        self.on_quit()
