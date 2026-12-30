//! Pointer acceleration, which Windows calls "Enhance pointer precision".
use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETMOUSE, SPI_SETMOUSE, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};

/// Two thresholds, and how strongly the pointer speeds up.
pub type Feel = [i32; 3];
/// No acceleration: the same movement of the hand always moves the pointer the same distance.
pub const STEADY: Feel = [0, 0, 0];

pub fn current() -> Option<Feel> {
    let mut feel = STEADY;
    let ask = unsafe { SystemParametersInfoW(SPI_GETMOUSE, 0, Some(feel.as_mut_ptr().cast()), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)) };
    ask.is_ok().then_some(feel)
}
/// Only until the user signs out: it isn't stored in their settings. Says whether it is now as asked.
pub fn set(mut feel: Feel) -> bool {
    let _ = unsafe { SystemParametersInfoW(SPI_SETMOUSE, 0, Some(feel.as_mut_ptr().cast()), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)) };
    current() == Some(feel)
}
