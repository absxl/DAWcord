//! Per-application audio peak meters over Windows Core Audio.
//!
//! An `AudioMonitor` must be created and used on one thread: COM is initialised there.

use windows::core::Interface;
use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
use windows::Win32::Media::Audio::{
    eRender, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceCollection,
    IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};

pub struct AudioMonitor {
    /// Keeps the zero-sized type from being `Send`: COM calls must stay on the creating thread.
    _thread_bound: std::marker::PhantomData<*const ()>,
}

impl AudioMonitor {
    pub fn new() -> Self {
        // SAFETY: initialising COM has no preconditions; a repeated call is harmless.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        Self {
            _thread_bound: std::marker::PhantomData,
        }
    }

    /// Peak output level (0.0 to 1.0) of a process across its active render sessions.
    ///
    /// Returns `None` when the process has no session Windows can meter, which happens when the
    /// DAW plays through an exclusive or native ASIO driver instead of the Windows audio engine.
    pub fn peak_for(&self, pid: u32) -> Option<f32> {
        // SAFETY: every COM object is created, used and released on this thread.
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let devices: IMMDeviceCollection = enumerator
                .EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)
                .ok()?;
            let device_count = devices.GetCount().ok()?;

            let mut peak: Option<f32> = None;
            for device_index in 0..device_count {
                let Ok(device) = devices.Item(device_index) else {
                    continue;
                };
                let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else {
                    continue;
                };
                let Ok(sessions) = manager.GetSessionEnumerator() else {
                    continue;
                };
                let Ok(session_count) = sessions.GetCount() else {
                    continue;
                };

                for session_index in 0..session_count {
                    let Ok(session) = sessions.GetSession(session_index) else {
                        continue;
                    };
                    let Ok(control) = session.cast::<IAudioSessionControl2>() else {
                        continue;
                    };
                    if control.GetProcessId() != Ok(pid) {
                        continue;
                    }
                    let Ok(meter) = control.cast::<IAudioMeterInformation>() else {
                        continue;
                    };
                    if let Ok(value) = meter.GetPeakValue() {
                        peak = Some(peak.map_or(value, |current| current.max(value)));
                    }
                }
            }
            peak
        }
    }
}
