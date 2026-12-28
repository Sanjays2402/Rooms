//! The wallpaper. The user's own is kept safe before the first change.
use std::{fs, path::Path, time::Duration};
use windows::{
    core::{Result, PCWSTR, PWSTR},
    Win32::{
        System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL},
        UI::Shell::{DesktopWallpaper, IDesktopWallpaper},
    },
};

fn desk() -> Result<IDesktopWallpaper> {
    unsafe { CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL) }
}
fn take(p: PWSTR) -> String {
    unsafe {
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0.cast()));
        s
    }
}
pub fn current() -> Option<String> {
    unsafe {
        let d = desk().ok()?;
        let first = d.GetMonitorDevicePathAt(0).ok()?;
        let path = d.GetWallpaper(PCWSTR(first.0)).ok().map(take);
        CoTaskMemFree(Some(first.0.cast()));
        path.filter(|p| !p.is_empty())
    }
}
pub fn set(path: &str) -> Result<()> {
    let path = crate::desk::wide(path);
    unsafe { desk()?.SetWallpaper(PCWSTR::null(), PCWSTR(path.as_ptr())) }
}

/// Puts a wallpaper back and makes sure it stayed. Windows applies one a moment after it's asked, so a change that
/// was still on its way (from a process that has just been killed, say) can land on top. Then it's asked again.
pub fn restore(path: &str) -> bool {
    let up = || current().is_some_and(|c| c.eq_ignore_ascii_case(path));
    let pause = || std::thread::sleep(Duration::from_millis(400));
    (0..8).any(|_| {
        if set(path).is_err() {
            pause();
            return false;
        }
        (0..3).all(|_| {
            pause();
            up()
        })
    })
}

/// Where the user's own wallpaper can be found later. Windows' working copy gets overwritten, so that one is copied.
pub fn keep_own(folder: &Path) -> Option<String> {
    let now = current()?;
    if !now.to_lowercase().contains("\\themes\\") && Path::new(&now).exists() {
        return Some(now);
    }
    let copy = folder.join("own-wallpaper.jpg");
    fs::copy(&now, &copy).ok()?;
    Some(copy.to_string_lossy().into_owned())
}
