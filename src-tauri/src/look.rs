//! Light or dark mode, for Windows and for apps that follow it.
use crate::desk::wide;
use windows::{
    core::{w, PCWSTR},
    Win32::{
        Foundation::{LPARAM, WPARAM},
        System::Registry::{RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_DWORD, RRF_RT_REG_DWORD},
        UI::WindowsAndMessaging::{SendNotifyMessageW, HWND_BROADCAST, WM_SETTINGCHANGE},
    },
};

const PLACE: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");
const NAMES: [PCWSTR; 2] = [w!("AppsUseLightTheme"), w!("SystemUsesLightTheme")];

/// Whether apps, and Windows itself, are light. Windows is light until told otherwise.
pub fn current() -> [bool; 2] {
    NAMES.map(|name| {
        let (mut v, mut size) = (1u32, 4u32);
        let read = unsafe { RegGetValueW(HKEY_CURRENT_USER, PLACE, name, RRF_RT_REG_DWORD, None, Some((&mut v as *mut u32).cast()), Some(&mut size)) };
        read.is_err() || v != 0
    })
}
/// Says whether it is now as asked.
pub fn set(light: [bool; 2]) -> bool {
    if current() == light {
        return true;
    }
    for (name, on) in NAMES.iter().zip(light) {
        let v = u32::from(on);
        if unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, PLACE, *name, REG_DWORD.0, Some((&v as *const u32).cast()), 4) }.is_err() {
            return false;
        }
    }
    // Tells every open app, without waiting for any that has stopped answering.
    static WHAT: std::sync::OnceLock<Vec<u16>> = std::sync::OnceLock::new();
    let what = WHAT.get_or_init(|| wide("ImmersiveColorSet"));
    unsafe {
        let _ = SendNotifyMessageW(HWND_BROADCAST, WM_SETTINGCHANGE, WPARAM(0), LPARAM(what.as_ptr() as isize));
    }
    true
}
