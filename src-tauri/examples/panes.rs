//! A stand-in for other people's programs, used by the desktop tests. Opens a few windows and prints their handles.
//! `panes frozen` stops answering, the way a hung program does. `panes game` opens one window, in front.
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::*,
    },
};
unsafe extern "system" fn hear(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    DefWindowProcW(h, m, w, l)
}
fn main() {
    let frozen = std::env::args().any(|a| a == "frozen");
    unsafe {
        let me = GetModuleHandleW(None).unwrap();
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(hear), hInstance: me.into(), lpszClassName: w!("Pane"), ..Default::default() });
        let open = |title: &str, x: i32, owner: Option<HWND>, how| {
            let t = HSTRING::from(title);
            let h = CreateWindowExW(WINDOW_EX_STYLE(0), w!("Pane"), PCWSTR(t.as_ptr()), WS_OVERLAPPEDWINDOW, x, 80, 420, 300, owner, None, Some(me.into()), None).unwrap();
            let _ = ShowWindow(h, how);
            println!("{}", h.0 as isize);
            h
        };
        if std::env::args().any(|a| a == "game") {
            let h = open("Game", 120, None, SW_SHOWNORMAL);
            let _ = SetForegroundWindow(h);
        } else if frozen {
            open("Frozen", 60, None, SW_SHOWNOACTIVATE);
            std::thread::sleep(std::time::Duration::from_secs(4));
        } else {
            let first = open("Normal", 60, None, SW_SHOWNOACTIVATE);
            open("Dialog", 90, Some(first), SW_SHOWNOACTIVATE);
            open("Minimised", 200, None, SW_SHOWMINNOACTIVE);
            open("Maximised", 300, None, SW_SHOWMAXIMIZED);
            open("Front", 400, None, SW_SHOWNOACTIVATE);
        }
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() {
            DispatchMessageW(&m);
        }
    }
}
