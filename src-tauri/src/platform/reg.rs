//! Thin helpers over the Win32 registry, used for the startup entry and the taskbar theme.

use std::io;

use windows::core::PCWSTR;
use windows::Win32::Foundation::ERROR_FILE_NOT_FOUND;
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegGetValueW, RegOpenKeyExW, RegSetValueExW,
    HKEY, KEY_READ, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ, RRF_RT_REG_DWORD, RRF_RT_REG_SZ,
};

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(Some(0)).collect()
}

/// Reads a REG_SZ value, or None when the value does not exist or has another type.
pub fn read_string(root: HKEY, subkey: &str, value: &str) -> Option<String> {
    let subkey = wide(subkey);
    let value = wide(value);
    let mut size = 0u32;
    // SAFETY: plain registry calls with valid, null-terminated strings.
    unsafe {
        RegGetValueW(
            root,
            PCWSTR(subkey.as_ptr()),
            PCWSTR(value.as_ptr()),
            RRF_RT_REG_SZ,
            None,
            None,
            Some(&mut size),
        )
        .ok()
        .ok()?;
        let mut buffer = vec![0u16; (size as usize / 2).max(1)];
        let mut capacity = (buffer.len() * 2) as u32;
        RegGetValueW(
            root,
            PCWSTR(subkey.as_ptr()),
            PCWSTR(value.as_ptr()),
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut capacity),
        )
        .ok()
        .ok()?;
        while buffer.last() == Some(&0) {
            buffer.pop();
        }
        Some(String::from_utf16_lossy(&buffer))
    }
}

/// Reads a REG_DWORD value, or None when it does not exist.
pub fn read_dword(root: HKEY, subkey: &str, value: &str) -> Option<u32> {
    let subkey = wide(subkey);
    let value = wide(value);
    let mut data = 0u32;
    let mut size = 4u32;
    // SAFETY: plain registry calls with valid, null-terminated strings.
    unsafe {
        RegGetValueW(
            root,
            PCWSTR(subkey.as_ptr()),
            PCWSTR(value.as_ptr()),
            RRF_RT_REG_DWORD,
            None,
            Some((&mut data as *mut u32).cast()),
            Some(&mut size),
        )
        .ok()
        .ok()?;
    }
    Some(data)
}

/// Writes a REG_SZ value, creating the key when needed.
pub fn set_string(root: HKEY, subkey: &str, value: &str, data: &str) -> io::Result<()> {
    let subkey = wide(subkey);
    let name = wide(value);
    let bytes: Vec<u8> = data
        .encode_utf16()
        .chain(Some(0))
        .flat_map(u16::to_le_bytes)
        .collect();
    let mut handle = HKEY::default();
    // SAFETY: plain registry calls with valid, null-terminated strings.
    unsafe {
        RegCreateKeyExW(
            root,
            PCWSTR(subkey.as_ptr()),
            0,
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut handle,
            None,
        )
        .ok()
        .map_err(io::Error::other)?;
        let status = RegSetValueExW(handle, PCWSTR(name.as_ptr()), 0, REG_SZ, Some(&bytes));
        let _ = RegCloseKey(handle);
        status.ok().map_err(io::Error::other)
    }
}

/// Removes a value. Returns whether it existed; a missing key or value is not an error.
pub fn delete_value(root: HKEY, subkey: &str, value: &str) -> io::Result<bool> {
    let subkey = wide(subkey);
    let name = wide(value);
    let mut handle = HKEY::default();
    // SAFETY: plain registry calls with valid, null-terminated strings.
    unsafe {
        RegOpenKeyExW(
            root,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_READ | KEY_WRITE,
            &mut handle,
        )
        .ok()
        .map_err(io::Error::other)?;
        let status = RegDeleteValueW(handle, PCWSTR(name.as_ptr()));
        let _ = RegCloseKey(handle);
        if status == ERROR_FILE_NOT_FOUND {
            return Ok(false);
        }
        status.ok().map_err(io::Error::other)?;
    }
    Ok(true)
}
