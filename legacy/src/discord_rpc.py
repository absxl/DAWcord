import time
import logging

try:
    from pypresence import DiscordNotFound, InvalidID, InvalidPipe, Presence
except ImportError:
    DiscordNotFound = Exception
    InvalidID = Exception
    InvalidPipe = Exception
    Presence = None

log = logging.getLogger("fl_rpc")


class DiscordRPC:
    def __init__(self, client_id: str):
        self._id = client_id
        self._rpc = None
        self._connected = False
        self._last_kwargs = {}
        self._last_retry = 0.0
        self._last_playing = None
        self._last_status = None

    def _connect(self):
        if Presence is None:
            log.warning("pypresence not available")
            return
        try:
            self._rpc = Presence(self._id)
            self._rpc.connect()
            self._connected = True
            log.info("Discord RPC connected successfully!")
        except DiscordNotFound:
            log.warning("Discord is not running. Please start Discord to enable Rich Presence.")
            self._rpc = None
            self._connected = False
        except InvalidID as e:
            log.error("Invalid Discord Client ID: %s", e)
            self._rpc = None
            self._connected = False
        except Exception as e:
            log.warning("Discord connect failed: %s", e)
            self._rpc = None
            self._connected = False

    def _ensure_connected(self):
        if self._connected:
            return True
        now = time.monotonic()
        if now - self._last_retry < 10.0:
            return False
        self._last_retry = now
        self._connect()
        return self._connected
    
    def ensure_connection(self):
        return self._ensure_connected()

    def update(self, force=False, **kwargs):
        if not self._ensure_connected():
            return
        if kwargs == self._last_kwargs and not force:
            return
        try:
            self._rpc.update(**kwargs)
            self._last_kwargs = kwargs
        except InvalidPipe as e:
            log.error("Discord pipe error: %s", e)
            self._connected = False
        except Exception as e:
            log.warning("Discord update failed: %s", e)
            self._connected = False

    def clear(self):
        self._last_kwargs = {}
        if not self._connected:
            return
        try:
            self._rpc.clear()
            log.info("Discord presence cleared.")
        except Exception as e:
            log.warning("Failed to clear presence: %s", e)

    def close(self):
        log.info("Closing Discord RPC connection...")
        self.clear()
        if self._rpc:
            try:
                self._rpc.close()
                log.info("Discord RPC closed successfully.")
            except Exception as e:
                log.warning("Error closing RPC: %s", e)
