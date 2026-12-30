//! Finding, hiding and showing other programs' windows. A window is only ever hidden, never moved or closed.
use crate::model::{is_link, Hidden, LaunchApp};
use base64::Engine;
use std::{collections::HashSet, ffi::c_void, path::Path, thread::sleep, time::{Duration, Instant}};
use windows::{
    core::{Interface, BOOL, PCWSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, FILETIME, HWND, LPARAM, TRUE},
        Graphics::{
            Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
            Gdi::{DeleteObject, GetDC, GetDIBits, GetObjectW, BITMAP, HBITMAP, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS},
        },
        Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, FILE_FLAGS_AND_ATTRIBUTES},
        System::Com::{CoCreateInstance, CLSCTX_ALL},
        System::Variant::VARIANT,
        System::Power::{SetThreadExecutionState, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED},
        System::SystemInformation::{GetLocalTime, GetTickCount},
        System::Threading::{GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION},
        UI::{
            Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
            Shell::{
                IShellWindows, IWebBrowser2, PathCreateFromUrlW, ShellWindows, SHGetFileInfoW, SHQueryUserNotificationState, ShellExecuteW, QUNS_BUSY, QUNS_NOT_PRESENT, QUNS_PRESENTATION_MODE,
                QUNS_RUNNING_D3D_FULL_SCREEN, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
            },
            WindowsAndMessaging::*,
        },
    },
};

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
fn handle(h: isize) -> HWND {
    HWND(h as *mut c_void)
}

/// The path and start time of a program. None when Windows won't say, as for a few protected programs.
fn process(pid: u32) -> Option<(String, u64)> {
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path = [0u16; 1024];
        let mut len = path.len() as u32;
        let named = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut len);
        let mut t = [FILETIME::default(); 4];
        let [a, b, c, d] = &mut t;
        let timed = GetProcessTimes(p, a, b, c, d);
        let _ = CloseHandle(p);
        named.ok()?;
        timed.ok()?;
        Some((String::from_utf16_lossy(&path[..len as usize]), (t[0].dwHighDateTime as u64) << 32 | t[0].dwLowDateTime as u64))
    }
}

/// What a program calls itself, such as "Microsoft Word". Falls back to its file name.
pub fn app_name(exe: &str) -> String {
    let stem = Path::new(exe).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let read = || unsafe {
        let path = wide(exe);
        let size = GetFileVersionInfoSizeW(PCWSTR(path.as_ptr()), None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(PCWSTR(path.as_ptr()), None, size, data.as_mut_ptr().cast()).ok()?;
        let query = |what: &str| {
            let (what, mut at, mut len) = (wide(what), std::ptr::null_mut::<c_void>(), 0u32);
            (VerQueryValueW(data.as_ptr().cast(), PCWSTR(what.as_ptr()), &mut at, &mut len).as_bool() && !at.is_null() && len > 0).then_some((at, len))
        };
        let (lang, bytes) = query("\\VarFileInfo\\Translation")?;
        if bytes < 4 {
            return None;
        }
        let [l, c] = *(lang as *const [u16; 2]);
        let (text, len) = query(&format!("\\StringFileInfo\\{l:04x}{c:04x}\\FileDescription"))?;
        let name = String::from_utf16_lossy(std::slice::from_raw_parts(text as *const u16, len as usize));
        let name = name.trim_end_matches('\0').trim().to_string();
        (!name.is_empty() && name.chars().count() <= 60).then_some(name)
    };
    read().unwrap_or(stem)
}

/// A program's icon as a PNG data address.
pub fn icon(exe: &str) -> Option<String> {
    unsafe {
        let path = wide(exe);
        let mut info = SHFILEINFOW::default();
        SHGetFileInfoW(PCWSTR(path.as_ptr()), FILE_FLAGS_AND_ATTRIBUTES(0), Some(&mut info), size_of::<SHFILEINFOW>() as u32, SHGFI_ICON | SHGFI_LARGEICON);
        if info.hIcon.is_invalid() {
            return None;
        }
        let png = png_of(info.hIcon);
        let _ = DestroyIcon(info.hIcon);
        Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png?)))
    }
}

/// The icon at its own size. That isn't always 32: on a scaled screen Windows hands out larger ones.
unsafe fn png_of(icon: HICON) -> Option<Vec<u8>> {
    let mut parts = ICONINFO::default();
    GetIconInfo(icon, &mut parts).ok()?;
    let dc = GetDC(None);
    let read = || -> Option<(i32, i32, Vec<u8>)> {
        let mut shape = BITMAP::default();
        if GetObjectW(parts.hbmColor.into(), size_of::<BITMAP>() as i32, Some((&mut shape as *mut BITMAP).cast())) == 0 {
            return None;
        }
        let (w, h) = (shape.bmWidth, shape.bmHeight);
        if !(1..=256).contains(&w) || !(1..=256).contains(&h) {
            return None;
        }
        let pixels = |bitmap: HBITMAP| {
            let mut head = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
            let mut px = vec![0u8; (w * h * 4) as usize];
            (GetDIBits(dc, bitmap, 0, h as u32, Some(px.as_mut_ptr().cast()), &mut head, DIB_RGB_COLORS) == h).then_some(px)
        };
        let mut px = pixels(parts.hbmColor)?;
        // Old icons carry no transparency of their own, only a mask that is white where you see through.
        if px.chunks_exact(4).all(|p| p[3] == 0) {
            let mask = pixels(parts.hbmMask)?;
            for (p, m) in px.chunks_exact_mut(4).zip(mask.chunks_exact(4)) {
                p[3] = if m[0] == 0 { 255 } else { 0 };
            }
        }
        for p in px.chunks_exact_mut(4) {
            p.swap(0, 2);
        }
        Some((w, h, px))
    };
    let read = read();
    ReleaseDC(None, dc);
    let _ = DeleteObject(parts.hbmColor.into());
    let _ = DeleteObject(parts.hbmMask.into());
    let (w, h, px) = read?;
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, w as u32, h as u32);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.write_header().ok()?.write_image_data(&px).ok()?;
    Some(out)
}

unsafe extern "system" fn collect(h: HWND, list: LPARAM) -> BOOL {
    (*(list.0 as *mut Vec<HWND>)).push(h);
    TRUE
}
fn cloaked(h: HWND) -> bool {
    let mut v = 0u32;
    unsafe { DwmGetWindowAttribute(h, DWMWA_CLOAKED, (&mut v as *mut u32).cast(), 4).is_ok() && v != 0 }
}
fn text(h: HWND, read: unsafe fn(HWND, &mut [u16]) -> i32) -> String {
    let mut b = [0u16; 512];
    let n = unsafe { read(h, &mut b) };
    String::from_utf16_lossy(&b[..n.max(0) as usize])
}
fn pid_of(h: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(h, Some(&mut pid)) };
    pid
}

/// Parts of Windows itself, which belong to no room.
const SHELL_CLASSES: [&str; 6] = ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow"];
const SHELL_APPS: [&str; 6] = ["textinputhost.exe", "shellexperiencehost.exe", "searchhost.exe", "startmenuexperiencehost.exe", "lockapp.exe", "shellhost.exe"];

/// Windows a person would say are open, from front to back, with the dialogs that belong to them.
pub fn open_windows(room: &str, everywhere: &[LaunchApp]) -> Vec<Hidden> {
    let mut all: Vec<HWND> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut all as *mut _ as isize));
    }
    let me = std::process::id();
    let mut mains = HashSet::new();
    let seen: Vec<_> = all
        .into_iter()
        .filter(|&h| (unsafe { IsWindowVisible(h).as_bool() }) && !cloaked(h) && pid_of(h) != me)
        .filter_map(|h| {
            let style = unsafe { GetWindowLongPtrW(h, GWL_EXSTYLE) } as u32;
            let owned = unsafe { GetWindow(h, GW_OWNER) }.is_ok_and(|o| !o.is_invalid());
            let title = text(h, |h, b| unsafe { GetWindowTextW(h, b) });
            if SHELL_CLASSES.contains(&text(h, |h, b| unsafe { GetClassNameW(h, b) }).as_str()) {
                return None;
            }
            let shows = style & WS_EX_APPWINDOW.0 != 0 || (!owned && style & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) == 0);
            let main = shows && !title.is_empty();
            if main {
                mains.insert(h.0 as isize);
            }
            Some((h, title, main))
        })
        .collect();
    seen.into_iter()
        .filter(|(h, _, main)| *main || mains.contains(&(owner(*h).0 as isize)))
        .filter_map(|(h, title, main)| {
            let pid = pid_of(h);
            let (exe, started) = process(pid)?;
            let file = exe.rsplit('\\').next().unwrap_or("").to_lowercase();
            if SHELL_APPS.contains(&file.as_str()) || everywhere.iter().any(|a| a.path.eq_ignore_ascii_case(&exe)) {
                return None;
            }
            // Store apps all live in one host program, so their title says more than its name.
            let app = if file == "applicationframehost.exe" { title.clone() } else { app_name(&exe) };
            Some(Hidden { hwnd: h.0 as isize, pid, started, room: room.into(), exe, app, title, main, folders: vec![] })
        })
        .collect()
}

/// Notes which folders each File Explorer window has open, one for every tab. Only asked when there are such windows.
pub fn note_folders(list: &mut [Hidden]) {
    if !list.iter().any(|w| w.main && w.exe.to_lowercase().ends_with("\\explorer.exe")) {
        return;
    }
    let open = || -> windows::core::Result<Vec<(isize, String)>> {
        let mut found = vec![];
        unsafe {
            let all: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_ALL)?;
            for i in 0..all.Count()? {
                let Ok(b) = all.Item(&VARIANT::from(i)).and_then(|d| d.cast::<IWebBrowser2>()) else { continue };
                let (Ok(h), Ok(url)) = (b.HWND(), b.LocationURL()) else { continue };
                let mut path = [0u16; 1024];
                let mut n = path.len() as u32;
                // Places such as Home have no path, and are left out.
                if !url.is_empty() && PathCreateFromUrlW(&url, PWSTR(path.as_mut_ptr()), &mut n, 0).is_ok() {
                    found.push((h.0 as isize, String::from_utf16_lossy(&path[..n as usize])));
                }
            }
        }
        Ok(found)
    };
    for (h, path) in open().unwrap_or_default() {
        if let Some(w) = list.iter_mut().find(|w| w.hwnd == h) {
            w.folders.push(path);
        }
    }
}
/// The window in front, or the one its dialog belongs to.
pub fn front() -> isize {
    owner(unsafe { GetForegroundWindow() }).0 as isize
}
/// The window a dialog belongs to, or the window itself.
pub fn root(w: &Hidden) -> isize {
    owner(handle(w.hwnd)).0 as isize
}
/// Follows a dialog back to the window that opened it. Windows' own GA_ROOTOWNER misses dialogs that aren't pop-ups.
fn owner(mut h: HWND) -> HWND {
    for _ in 0..16 {
        match unsafe { GetWindow(h, GW_OWNER) } {
            Ok(o) if !o.is_invalid() => h = o,
            _ => break,
        }
    }
    h
}
/// Whether this is one of the windows meant, or a dialog of one.
pub fn among(w: &Hidden, ids: &[isize]) -> bool {
    ids.contains(&w.hwnd) || ids.contains(&root(w))
}
pub fn alive(w: &Hidden) -> bool {
    let same = unsafe { IsWindow(Some(handle(w.hwnd))).as_bool() && pid_of(handle(w.hwnd)) == w.pid };
    same && process(w.pid).is_some_and(|(_, started)| started == w.started)
}
/// Today, by this computer's clock.
pub fn day() -> String {
    let t = unsafe { GetLocalTime() };
    format!("{:04}-{:02}-{:02}", t.wYear, t.wMonth, t.wDay)
}
/// Puts off turning the screen off, as moving the mouse would. It has to be said again and again, so it can never
/// outlast this program. A locked computer is left alone.
pub fn stay_awake() {
    unsafe {
        if !matches!(SHQueryUserNotificationState(), Ok(QUNS_NOT_PRESENT)) {
            SetThreadExecutionState(ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED);
        }
    }
}
/// Whether someone is at the computer: not locked, and either busy full screen (a game pad doesn't count as input to
/// Windows) or using the keyboard or mouse in the last five minutes.
pub fn somebody_there() -> bool {
    unsafe {
        match SHQueryUserNotificationState() {
            Ok(QUNS_NOT_PRESENT) => false,
            Ok(QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE) => true,
            _ => {
                let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
                GetLastInputInfo(&mut last).as_bool() && GetTickCount().wrapping_sub(last.dwTime) < 300_000
            }
        }
    }
}
pub fn program_exists(pid: u32) -> bool {
    process(pid).is_some()
}
/// The program that owns a window, as (process, path).
pub fn program_of(h: isize) -> Option<(u32, String)> {
    let pid = pid_of(handle(h));
    process(pid).map(|(exe, _)| (pid, exe))
}
pub fn visible(w: &Hidden) -> bool {
    unsafe { IsWindowVisible(handle(w.hwnd)).as_bool() }
}
fn settle(list: &[Hidden], done: impl Fn(&Hidden) -> bool) -> Vec<Hidden> {
    let end = Instant::now() + Duration::from_millis(900);
    loop {
        let left: Vec<_> = list.iter().filter(|w| alive(w) && !done(w)).cloned().collect();
        if left.is_empty() || Instant::now() > end {
            return left;
        }
        sleep(Duration::from_millis(8));
    }
}

/// Hides windows and returns the ones that wouldn't go. A program that has stopped answering can't hold this up.
pub fn hide(list: &[Hidden]) -> Vec<Hidden> {
    for w in list {
        unsafe {
            let _ = ShowWindowAsync(handle(w.hwnd), SW_HIDE);
        }
    }
    let stuck = settle(list, |w| !visible(w));
    // A frozen program does as it was told once it wakes up. Tell it to stay, or its window would vanish later.
    for w in &stuck {
        unsafe {
            let _ = ShowWindowAsync(handle(w.hwnd), SW_SHOWNA);
        }
    }
    stuck
}

/// Shows windows as they were left: same place, same size, same order. Minimised ones stay minimised.
pub fn show(list: &[Hidden]) -> Vec<Hidden> {
    let list: Vec<_> = list.iter().filter(|w| alive(w)).cloned().collect();
    for w in list.iter().rev() {
        unsafe {
            let _ = ShowWindowAsync(handle(w.hwnd), SW_SHOWNA);
            let _ = SetWindowPos(handle(w.hwnd), Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        }
    }
    settle(&list, visible)
}

/// Brings one window to the front, opening it up first if it was minimised.
pub fn focus(w: &Hidden) {
    unsafe {
        if IsIconic(handle(w.hwnd)).as_bool() {
            let _ = ShowWindowAsync(handle(w.hwnd), SW_RESTORE);
        }
        let _ = SetForegroundWindow(handle(w.hwnd));
    }
}
/// Gives the keyboard to the window in front.
pub fn focus_front(list: &[Hidden]) {
    if let Some(w) = list.iter().find(|w| alive(w) && visible(w) && unsafe { !IsIconic(handle(w.hwnd)).as_bool() }) {
        unsafe {
            let _ = SetForegroundWindow(handle(w.hwnd));
        }
    }
}

pub fn launch(path: &str) -> bool {
    // Other kinds of address can start all sorts of things.
    if path.contains("://") && !is_link(path) {
        return false;
    }
    let (verb, file) = (wide("open"), wide(path));
    let folder = wide(&Path::new(path).parent().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default());
    unsafe { ShellExecuteW(None, PCWSTR(verb.as_ptr()), PCWSTR(file.as_ptr()), None, PCWSTR(folder.as_ptr()), SW_SHOWNORMAL).0 as isize > 32 }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Graphics::Gdi::CreateBitmap;

    /// An icon with a different colour in each corner, so anything cut off or stretched shows.
    fn corners(n: i32, alpha: u8) -> (HICON, [[u8; 4]; 4]) {
        let colours = [[255, 0, 0, alpha], [0, 255, 0, alpha], [0, 0, 255, alpha], [255, 255, 0, alpha]];
        let px: Vec<u8> = (0..n * n)
            .flat_map(|i| {
                let [r, g, b, a] = colours[usize::from(i % n >= n / 2) + 2 * usize::from(i / n >= n / 2)];
                [b, g, r, a]
            })
            .collect();
        // One bit a pixel, rows padded to two bytes: all zero means all solid.
        let mask = vec![0u8; (((n + 15) / 16 * 2) * n) as usize];
        unsafe {
            let color = CreateBitmap(n, n, 1, 32, Some(px.as_ptr().cast()));
            let solid = CreateBitmap(n, n, 1, 1, Some(mask.as_ptr().cast()));
            let icon = CreateIconIndirect(&ICONINFO { fIcon: true.into(), hbmColor: color, hbmMask: solid, ..Default::default() }).unwrap();
            let _ = DeleteObject(color.into());
            let _ = DeleteObject(solid.into());
            (icon, colours)
        }
    }

    #[test]
    fn an_icon_keeps_all_of_itself_at_any_size() {
        for (n, alpha) in [(32, 255), (48, 255), (64, 255), (48, 0)] {
            let (icon, colours) = corners(n, alpha);
            let png = unsafe { png_of(icon) }.unwrap();
            unsafe {
                let _ = DestroyIcon(icon);
            }
            let mut reader = png::Decoder::new(std::io::Cursor::new(png)).read_info().unwrap();
            let mut px = vec![0; reader.output_buffer_size().unwrap()];
            let size = reader.next_frame(&mut px).unwrap();
            assert_eq!((size.width, size.height), (n as u32, n as u32));
            let at = |x: i32, y: i32| px[((y * n + x) * 4) as usize..][..4].to_vec();
            for (k, (x, y)) in [(0, 0), (n - 1, 0), (0, n - 1), (n - 1, n - 1)].into_iter().enumerate() {
                let [r, g, b, _] = colours[k];
                // An icon with no transparency of its own is solid where its mask says so.
                assert_eq!(at(x, y), [r, g, b, 255], "corner {k} at size {n}, alpha {alpha}");
            }
        }
    }
}
