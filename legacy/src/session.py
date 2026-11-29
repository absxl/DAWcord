import time
import logging

log = logging.getLogger("fl_rpc")


class SessionTracker:
    def __init__(self):
        self.session_start = 0.0
        self.total_time = 0.0
        self.is_playing = False
    
    def start_session(self):
        if self.session_start == 0:
            self.session_start = time.time()
            self.is_playing = True
            log.info("Session started at: %s", self.session_start)
    
    def stop_session(self):
        if self.session_start > 0:
            elapsed = time.time() - self.session_start
            self.total_time += elapsed
            self.session_start = 0.0
            self.is_playing = False
            log.info("Session stopped. Added %.1fs to total. Total: %.1fs", elapsed, self.total_time)
    
    def get_total_time(self):
        if self.is_playing and self.session_start > 0:
            return self.total_time + (time.time() - self.session_start)
        return self.total_time
    
    def get_current_session_time(self):
        if self.is_playing and self.session_start > 0:
            return time.time() - self.session_start
        return 0.0
    
    def get_formatted_time(self):
        total = self.get_total_time()
        hours = int(total // 3600)
        minutes = int((total % 3600) // 60)
        seconds = int(total % 60)
        if hours > 0:
            return f"{hours}h {minutes}m"
        elif minutes > 0:
            return f"{minutes}m {seconds}s"
        else:
            return f"{seconds}s"
    
    def reset_total(self):
        self.total_time = 0.0
        self.session_start = 0.0
        self.is_playing = False
        log.info("Session tracker reset")
    
    def load_from_config(self, config: dict):
        self.total_time = config.get("today_session_time", 0.0)
        log.info("Loaded total time from config: %.1fs", self.total_time)
    
    def save_to_config(self, config: dict):
        config["today_session_time"] = self.total_time
        return config
