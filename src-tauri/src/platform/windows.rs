//! Enumerates top-level windows with their process, class, title and size.

use std::collections::HashMap;
use std::path::Path;

use windows::core::PWSTR;
use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT};
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowTextW,
    GetWindowThreadProcessId, IsWindowVisible,
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WinInfo {
    pub hwnd: isize,
    pub pid: u32,
    /// Executable file name, for example `FL64.exe`.
    pub exe: String,
    pub class: String,
    pub title: String,
    pub visible: bool,
    /// On-screen area in square pixels; 0 when minimized or unavailable.
    pub area: i64,
}

struct Collector {
    windows: Vec<WinInfo>,
    exe_names: HashMap<u32, String>,
}

/// PID of the process owning the foreground window.
pub fn foreground_pid() -> Option<u32> {
    // SAFETY: `GetForegroundWindow` only reads global state.
    unsafe {
        let hwnd = GetForegroundWindow();
        let mut pid = 0u32;
        // The return value is the thread id; the process id comes back through the out parameter.
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        (pid != 0).then_some(pid)
    }
}

/// All top-level windows that have a title or a window class.
pub fn snapshot() -> Vec<WinInfo> {
    let mut collector = Collector {
        windows: Vec::new(),
        exe_names: HashMap::new(),
    };
    // SAFETY: the callback only touches the collector passed in `lparam`, which outlives the call.
    unsafe {
        let _ = EnumWindows(
            Some(collect),
            LPARAM((&mut collector as *mut Collector) as isize),
        );
    }
    collector.windows
}

unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let collector = &mut *(lparam.0 as *mut Collector);

    let mut class = [0u16; 128];
    let class_len = GetClassNameW(hwnd, &mut class) as usize;
    let mut title = [0u16; 512];
    let title_len = GetWindowTextW(hwnd, &mut title) as usize;
    if class_len == 0 && title_len == 0 {
        return BOOL(1);
    }

    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    let exe = collector
        .exe_names
        .entry(pid)
        .or_insert_with(|| exe_name(pid).unwrap_or_default())
        .clone();
    let mut rect = RECT::default();
    let area = match GetWindowRect(hwnd, &mut rect) {
        Ok(()) => (rect.right - rect.left).max(0) as i64 * (rect.bottom - rect.top).max(0) as i64,
        Err(_) => 0,
    };

    collector.windows.push(WinInfo {
        hwnd: hwnd.0 as isize,
        pid,
        exe,
        class: String::from_utf16_lossy(&class[..class_len]),
        title: String::from_utf16_lossy(&title[..title_len]),
        visible: IsWindowVisible(hwnd).as_bool(),
        area,
    });
    BOOL(1)
}

/// Executable file name of a process, without a path.
pub fn exe_name(pid: u32) -> Option<String> {
    // SAFETY: each handle is valid for the duration of its use and is closed afterwards.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = [0u16; 1024];
        let mut length = buffer.len() as u32;
        let status = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut length,
        );
        let _ = CloseHandle(process);
        status.ok()?;
        let path = String::from_utf16_lossy(&buffer[..length as usize]);
        Some(Path::new(&path).file_name()?.to_string_lossy().into_owned())
    }
}

#[cfg(test)]
mod live_tests {
    use super::*;
    /// Prints what the enumerator sees for FL Studio. Run with:
    /// `cargo test live_fl_studio -- --ignored --nocapture`
    #[test]
    #[ignore = "needs a running FL Studio"]
    fn live_fl_studio() {
        let matches: Vec<WinInfo> = snapshot()
            .into_iter()
            .filter(|window| window.title.to_ascii_lowercase().contains("fl studio"))
            .collect();
        for window in &matches {
            println!(
                "exe={:?} class={:?} visible={} area={} title={:?}",
                window.exe, window.class, window.visible, window.area, window.title
            );
        }
        let detected = crate::daw::detect_all(&snapshot(), |_| true);
        for daw in detected {
            println!("DETECTED {:?} project={:?}", daw.def.id, daw.project);
        }
    }
}
