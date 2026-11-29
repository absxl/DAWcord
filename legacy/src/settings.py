import os
import json
import logging
import logging.handlers
import sys

from config import STATUS_PRESETS

_log_dir = os.path.join(os.getenv("APPDATA", os.path.expanduser("~")), "FLDiscordRPC")
os.makedirs(_log_dir, exist_ok=True)
_config_file = os.path.join(_log_dir, "config.json")
_log_file = os.path.join(_log_dir, "fl_discord_rpc.log")


def _check_log_size():
    try:
        if os.path.exists(_log_file):
            size = os.path.getsize(_log_file)
            if size > 1024 * 1024:
                os.remove(_log_file)
    except:
        pass


_check_log_size()

logging.basicConfig(
    filename=_log_file,
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("fl_rpc")


def load_config():
    try:
        with open(_config_file, "r") as f:
            data = json.load(f)
            return data
    except FileNotFoundError:
        return {}
    except json.JSONDecodeError:
        return {}
    except Exception:
        return {}


def get_all_statuses():
    config = load_config()
    return STATUS_PRESETS + config.get("custom_statuses", [])[:3]


def save_config(new_config):
    try:
        existing = load_config()
        existing.update(new_config)
        with open(_config_file, "w") as f:
            json.dump(existing, f, indent=2)
    except Exception:
        pass


def get_config_path():
    return _config_file


def get_log_dir():
    return _log_dir


def get_log_file():
    return _log_file
