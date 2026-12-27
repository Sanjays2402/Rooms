pub mod core;
pub mod desk;
pub mod games;
pub mod model;
pub mod sound;
mod wall;

use core::{Core, State};
use model::{Room, Settings};
use std::{
    os::windows::process::CommandExt,
    path::PathBuf,
    sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex, OnceLock},
    thread,
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use windows::Win32::{
    Foundation::{CloseHandle, HWND, LPARAM, LRESULT, WPARAM},
    System::{LibraryLoader::GetModuleHandleW, Threading::{OpenProcess, WaitForSingleObject, INFINITE, PROCESS_SYNCHRONIZE}},
    UI::{Accessibility::{SetWinEventHook, HWINEVENTHOOK}, WindowsAndMessaging::*},
};

struct App {
    core: Arc<Core>,
    taken: Mutex<Vec<String>>,
    /// Someone asked for the hallway before its page had loaded.
    waiting: Mutex<Option<Option<String>>>,
    ready: Mutex<bool>,
    /// Counts signs of life from the page, so a page that has died can't leave an invisible sheet over the screen.
    pulse: AtomicU64,
}
type Reply<T> = Result<T, String>;

async fn work<T: Send + 'static>(app: &AppHandle, run: impl FnOnce(&App) -> T + Send + 'static) -> Reply<T> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let a = app.state::<App>();
        a.pulse.fetch_add(1, Ordering::Relaxed);
        run(&a)
    })
    .await
    .map_err(|e| e.to_string())
}
fn view(a: &App) -> State {
    a.core.state(a.taken.lock().unwrap().clone())
}

#[derive(serde::Serialize)]
struct Arrival {
    state: State,
    stuck: Vec<String>,
}

#[tauri::command]
async fn state(app: AppHandle) -> Reply<State> {
    work(&app, view).await
}
#[tauri::command]
async fn enter(app: AppHandle, id: String, note: Option<String>, carry: Vec<String>) -> Reply<Arrival> {
    let carry: Vec<isize> = carry.iter().filter_map(|c| c.parse().ok()).collect();
    work(&app, move |a| a.core.enter(&id, note, &carry).map(|stuck| Arrival { state: view(a), stuck })).await?
}
#[tauri::command]
async fn add_room(app: AppHandle, name: String, light: String) -> Reply<State> {
    work(&app, move |a| a.core.add_room(&name, &light).map(|_| view(a))).await?
}
#[tauri::command]
async fn remove_room(app: AppHandle, id: String) -> Reply<State> {
    work(&app, move |a| a.core.remove_room(&id).map(|_| view(a))).await?
}
#[tauri::command]
async fn save_room(app: AppHandle, room: Room) -> Reply<State> {
    work(&app, move |a| a.core.save_room(room).map(|_| view(a))).await?
}
#[tauri::command]
async fn save_wall(app: AppHandle, id: String, png: Vec<u8>) -> Reply<()> {
    work(&app, move |a| a.core.save_wall(&id, &png)).await?
}
#[tauri::command]
async fn save_settings(app: AppHandle, settings: Settings) -> Reply<State> {
    let auto = app.autolaunch();
    if auto.is_enabled().unwrap_or(false) != settings.autostart {
        if settings.autostart { auto.enable() } else { auto.disable() }.map_err(|e| e.to_string())?;
    }
    work(&app, move |a| a.core.save_settings(settings).map(|_| view(a))).await?
}
#[tauri::command]
async fn reopen(app: AppHandle) -> Reply<State> {
    work(&app, |a| a.core.reopen().map(|_| view(a))).await?
}
#[tauri::command]
async fn bring_back(app: AppHandle) -> Reply<State> {
    work(&app, |a| a.core.bring_back().map(|_| view(a))).await?
}
#[tauri::command]
async fn gone(app: AppHandle) -> Reply<()> {
    if let Some(w) = app.get_webview_window("hall") {
        let _ = w.hide();
    }
    doze_soon(&app);
    work(&app, |a| a.core.focus_front()).await
}
#[tauri::command]
async fn quit(app: AppHandle) -> Reply<()> {
    leave_for_good(&app);
    Ok(())
}
#[tauri::command]
fn ready(app: AppHandle) {
    let a = app.state::<App>();
    *a.ready.lock().unwrap() = true;
    let waiting = a.waiting.lock().unwrap().take();
    match waiting {
        Some(to) => call(&app, to),
        None => doze_soon(&app), // started quietly with Windows
    }
}

fn leave_for_good(app: &AppHandle) {
    app.state::<App>().core.close();
    app.exit(0);
}

/// Puts the page to sleep, or wakes it. Asleep it runs nothing and hands its memory back, which matters most in a game.
fn doze(w: &WebviewWindow, asleep: bool) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, TrySuspendCompletedHandler};
    use windows::core::Interface;
    let _ = w.with_webview(move |v| unsafe {
        let c = v.controller();
        // Being visible again wakes a sleeping page by itself.
        let Ok(page) = c.CoreWebView2() else { return };
        // WebView2 only suspends a page it can see is hidden, so hide the page itself first.
        let _ = c.SetIsVisible(!asleep);
        if let Ok(p) = page.cast::<ICoreWebView2_19>() {
            let _ = p.SetMemoryUsageTargetLevel(if asleep { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL });
        }
        if asleep {
            // The page has to hear that it is hidden before it will sleep, so the sleep waits a moment on this same thread.
            std::thread::sleep(std::time::Duration::from_millis(600));
            if let Ok(p) = page.cast::<ICoreWebView2_3>() {
                let _ = p.TrySuspend(&TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(()))));
            }
        }
    });
}
/// Waits a moment first, in case you turn straight round.
fn doze_soon(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(1500));
        if let Some(w) = app.get_webview_window("hall") {
            if !w.is_visible().unwrap_or(true) {
                doze(&w, true);
            }
        }
    });
}

/// Lays the hallway over the screen the mouse is on. `to` walks straight into a room.
fn call(app: &AppHandle, to: Option<String>) {
    let a = app.state::<App>();
    if !*a.ready.lock().unwrap() {
        *a.waiting.lock().unwrap() = Some(to);
        return;
    }
    let Some(w) = app.get_webview_window("hall") else { return };
    if !w.is_visible().unwrap_or(false) {
        let screen = app.cursor_position().ok().and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten()).or(app.primary_monitor().ok().flatten());
        if let Some(m) = screen {
            let (p, s) = (m.position(), m.size());
            let _ = w.set_position(PhysicalPosition::new(p.x, p.y));
            let _ = w.set_size(PhysicalSize::new(s.width, s.height));
        }
        doze(&w, false);
        let _ = w.show();
    }
    let _ = w.set_focus();
    let before = a.pulse.load(Ordering::Relaxed);
    let _ = w.emit("call", to);
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(4));
        if app.state::<App>().pulse.load(Ordering::Relaxed) == before {
            let _ = w.hide();
            let _ = w.eval("location.reload()");
        }
    });
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let menu = Menu::with_items(app, &[&item("hall", "Step into the Hall")?, &item("back", "Bring Every Window Back")?, &PredefinedMenuItem::separator(app)?, &item("quit", "Quit Rooms")?])?;
    let mut t = TrayIconBuilder::with_id("main")
        .tooltip("Rooms")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "hall" => call(app, None),
            "back" => {
                let core = app.state::<App>().core.clone();
                thread::spawn(move || core.bring_back());
            }
            "quit" => leave_for_good(app),
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                call(t.app_handle(), None);
            }
        });
    if let Some(i) = app.default_window_icon() {
        t = t.icon(i.clone());
    }
    t.build(app)?;
    Ok(())
}

fn keys(app: &AppHandle) {
    let wanted = std::iter::once(("Ctrl+Alt+R".to_string(), None)).chain((0..model::MAX_ROOMS).map(|i| (format!("Ctrl+Alt+{}", i + 1), Some(i))));
    let taken = wanted.filter(|(k, door)| {
        let door = *door;
        let on = app.global_shortcut().on_shortcut(k.as_str(), move |app, _, e| {
            if e.state != ShortcutState::Pressed {
                return;
            }
            match door {
                None => call(app, None),
                // The room behind a door is looked up when the key is pressed, because rooms come and go.
                Some(i) => {
                    let app = app.clone();
                    thread::spawn(move || {
                        if let Some(id) = app.state::<App>().core.room_at(i) {
                            call(&app, Some(id));
                        }
                    });
                }
            }
        });
        on.is_err()
    });
    *app.state::<App>().taken.lock().unwrap() = taken.map(|(k, _)| k).collect();
}

/// A program came to the front. If a room was waiting for it, its door opens, and closes again once the program ends.
fn came_forward(app: AppHandle, window: isize) {
    let a = app.state::<App>();
    // The hallway is open: you are choosing a door yourself.
    if app.get_webview_window("hall").is_some_and(|w| w.is_visible().unwrap_or(false)) {
        return;
    }
    let Some((mut pid, exe)) = desk::program_of(window) else { return };
    let Some(trip) = a.core.follow(&exe) else { return };
    unsafe {
        let _ = SetForegroundWindow(HWND(window as *mut _));
    }
    loop {
        wait_for_end(pid);
        // A game can take a moment to hand over from its launcher to itself.
        let next = (0..16).find_map(|_| {
            thread::sleep(Duration::from_millis(250));
            a.core.still_there(&trip)
        });
        match next {
            Some(p) => pid = p,
            None => break,
        }
    }
    // Only if you are still where the door took you. If you went somewhere yourself, that was your choice.
    if a.core.current() == trip.to {
        call(&app, Some(trip.from));
    }
}
fn wait_for_end(pid: u32) {
    unsafe {
        if let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            WaitForSingleObject(p, INFINITE);
            let _ = CloseHandle(p);
        } else {
            // Some games don't allow this, so look now and then instead.
            while desk::program_exists(pid) {
                thread::sleep(Duration::from_secs(2));
            }
        }
    }
}
static APP: OnceLock<AppHandle> = OnceLock::new();
/// Windows says when another window comes to the front, so nothing has to keep looking.
unsafe extern "system" fn front_changed(_: HWINEVENTHOOK, _: u32, h: HWND, _: i32, _: i32, _: u32, _: u32) {
    let (Some(app), window) = (APP.get().cloned(), h.0 as isize) else { return };
    if window != 0 {
        thread::spawn(move || came_forward(app, window));
    }
}

static CORE: OnceLock<Arc<Core>> = OnceLock::new();
/// Listens for two things: Windows shutting down, and another window coming to the front.
/// Only a real, if invisible, window is told that Windows is shutting down.
fn listen(core: Arc<Core>) {
    unsafe extern "system" fn hear(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        match m {
            WM_QUERYENDSESSION => {
                if let Some(c) = CORE.get() {
                    c.rest();
                }
                LRESULT(1)
            }
            WM_ENDSESSION if w.0 == 0 => {
                if let Some(c) = CORE.get() {
                    c.stay();
                }
                LRESULT(0)
            }
            _ => DefWindowProcW(h, m, w, l),
        }
    }
    let _ = CORE.set(core);
    thread::spawn(|| unsafe {
        let class = windows::core::w!("RoomsShutdown");
        let Ok(me) = GetModuleHandleW(None) else { return };
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(hear), hInstance: me.into(), lpszClassName: class, ..Default::default() });
        if CreateWindowExW(WS_EX_TOOLWINDOW, class, class, WS_POPUP, 0, 0, 0, 0, None, None, Some(me.into()), None).is_err() {
            return;
        }
        let _ = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, None, Some(front_changed), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() {
            DispatchMessageW(&m);
        }
    });
}

fn folder() -> PathBuf {
    std::env::var_os("ROOMS_DATA").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default()).join("app.rooms.desktop"))
}
/// Starts the second process that brings windows back if this one is killed.
pub fn start_guard() {
    const NO_WINDOW: u32 = 0x0800_0000;
    const OWN_JOB: u32 = 0x0100_0000;
    let Ok(me) = std::env::current_exe() else { return };
    let go = |flags| std::process::Command::new(&me).args(["--guard", &std::process::id().to_string()]).creation_flags(flags).spawn();
    if go(NO_WINDOW | OWN_JOB).is_err() {
        let _ = go(NO_WINDOW);
    }
}
/// True when this process was started as the guard, and has finished its work.
pub fn ran_as_guard() -> bool {
    let mut args = std::env::args().skip_while(|a| a != "--guard").skip(1);
    let Some(pid) = args.next().and_then(|p| p.parse().ok()) else { return false };
    core::guard(&folder(), || unsafe {
        if let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            WaitForSingleObject(p, INFINITE);
        }
    });
    true
}

pub fn run() {
    if ran_as_guard() {
        return;
    }
    tauri::Builder::default()
        // Must be first: opening Rooms again steps into the hall instead of starting a second copy.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| call(app, None)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--quiet"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![state, enter, add_room, remove_room, save_room, save_wall, save_settings, reopen, bring_back, gone, quit, ready])
        .setup(|app| {
            let folder = folder();
            std::fs::create_dir_all(&folder)?;
            let core = Arc::new(Core::new(folder));
            start_guard();
            listen(core.clone());
            let quiet = std::env::args().any(|a| a == "--quiet");
            app.manage(App { core, taken: Mutex::default(), waiting: Mutex::new((!quiet).then_some(None)), ready: Mutex::default(), pulse: AtomicU64::new(0) });
            WebviewWindowBuilder::new(app, "hall", WebviewUrl::default())
                .title("Rooms")
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .build()?;
            tray(app.handle())?;
            keys(app.handle());
            let _ = APP.set(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Rooms could not start")
        .run(|_, _| {});
}
