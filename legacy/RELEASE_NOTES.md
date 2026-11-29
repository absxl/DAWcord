# FL Discord RPC - Release Notes

## v1.2.0 - UI Overhaul & Discord Control

### New Features
- **Activity Toggle** - Enable/disable Discord presence entirely with a checkbox next to the status indicator
- **Discord Status Indicator** - Shows "Connected" (green), "Disconnected" (red), or "Disabled" (red) with color coding
- **Custom Project Name Toggle** - Enable/disable custom project name with checkbox
- **Show .flp Extension Toggle** - Option to show or hide the .flp extension in project names
- **Footer** - "@absol on github — All rights reserved • Open Source" at the bottom

### UI/UX Improvements
- **Custom frameless window** - Modern borderless design with custom header
- **Header controls** - Playing/Idle indicator (green/blue button), session timer, reset button (blue), close button (orange/red)
- **Transparency** - Removed for sharper appearance
- **Removed resize bars** - Cleaner, more compact look
- **Window height** - Increased for better visibility
- **tray icon** - Now uses fl_logo.png directly
- **Window icon** - Shows in system tray with fl_logo.png
- **Project naming** - Shows "Unnamed" when no project in FL Studio title

### Bug Fixes
- **Session timer** - Fixed to properly track time when Playing is enabled
- **save_config** - Now properly merges with existing config (preserves all fields)
- **Toggle callback fix** - All toggle callbacks now save all config fields
- **Window close** - X button now properly hides menu instead of exiting
- **Error handling** - Added RuntimeError handling for GUI elements
- **Config loading** - Fixed to properly load all settings on startup

### Code Improvements
- Added debug logging for session timer to help troubleshoot issues
- Improved error handling throughout
- Consistent checkbox styling

---

## v1.1.0 - Theme & Session Updates

### New Features
- **Dark/Light Mode Toggle** - Switch between dark and light theme directly from the menu
- **Live Session Timer** - Session time now updates in real-time as you work
- **Persistent Session Time** - Session time is saved and accumulates across app restarts

### Improvements
- Theme preference is now saved to config and persists after restart
- Fixed theme glitching when adding custom statuses
- Menu window increased in height for better visibility

### Bug Fixes
- Fixed blank window issue when reopening menu
- Fixed theme not updating when switching until menu reopen

---

## v1.0.0 - Initial Release

### Features
- Real-time Discord Rich Presence for FL Studio
- Playing/Idle status toggle
- Custom status presets (Creating, Mixing, Mastering, etc.)
- Up to 3 custom statuses
- Run at startup option
- Keyboard shortcut (Ctrl+Shift+F)
- System tray integration