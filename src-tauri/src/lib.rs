pub mod backup;
pub mod core;
pub mod desk;
pub mod games;
pub mod look;
pub mod model;
pub mod pointer;
pub mod sound;
mod wall;

use core::{Core, State};
use model::{Room, Settings};
use std::{
    os::windows::process::CommandExt,
    path::PathBuf,
    sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex, OnceLock},
    thread,
    time::{Duration, Instant},
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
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
    page: Mutex<Page>,
    /// The rooms as the tray menu now lists them.
    told: Mutex<Vec<(String, String, bool)>>,
    /// Held while the hallway is opened or closed, so the two can't cross. The main thread never takes it, because
    /// whoever holds it may be waiting on the main thread.
    door: Mutex<()>,
    /// Counts the times the hallway was asked for, so a visit that started meanwhile isn't closed.
    visit: AtomicU64,
    /// Counts signs of life from the page, so a page that has died can't leave an invisible sheet over the screen.
    pulse: AtomicU64,
}
/// The hallway's page, which only exists while you are in the hall or have only just left it.
#[derive(Default)]
struct Page {
    ready: bool,
    /// Someone asked for the hallway before its page had loaded.
    waiting: Option<Option<String>>,
    /// When the page now loading was asked for.
    asked: Option<Instant>,
}
/// How long the hallway stays after you leave, in case you turn straight round.
const AWAY: Duration = Duration::from_secs(3);
/// How often time is counted towards the room you're in.
const TICK: Duration = Duration::from_secs(15);
type Reply<T> = Result<T, String>;

async fn work<T: Send + 'static>(app: &AppHandle, run: impl FnOnce(&App) -> T + Send + 'static) -> Reply<T> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let a = app.state::<App>();
        a.pulse.fetch_add(1, Ordering::Relaxed);
        let answer = run(&a);
        retell(&app);
        answer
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
async fn move_room(app: AppHandle, id: String, by: i32) -> Reply<State> {
    work(&app, move |a| a.core.move_room(&id, by).map(|_| view(a))).await?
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
    let before = app.state::<App>().core.keys();
    let again = app.clone();
    work(&app, move |a| {
        a.core.save_settings(settings)?;
        if a.core.keys() != before {
            keys(&again);
        }
        Ok(view(a))
    })
    .await?
}
#[tauri::command]
async fn export_rooms(app: AppHandle, path: PathBuf) -> Reply<()> {
    work(&app, move |a| a.core.export(&path)).await?
}
#[tauri::command]
async fn import_rooms(app: AppHandle, path: PathBuf) -> Reply<State> {
    let again = app.clone();
    work(&app, move |a| {
        a.core.restore(&path)?;
        keys(&again);
        Ok(view(a))
    })
    .await?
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
async fn move_windows(app: AppHandle, ids: Vec<String>, to: String) -> Reply<Arrival> {
    let ids: Vec<isize> = ids.iter().filter_map(|c| c.parse().ok()).collect();
    work(&app, move |a| a.core.move_windows(&ids, &to).map(|stuck| Arrival { state: view(a), stuck })).await?
}
/// `focus` is the window to bring forward, if one was asked for.
#[tauri::command]
async fn gone(app: AppHandle, focus: Option<String>) -> Reply<()> {
    if let Some(w) = app.get_webview_window("hall") {
        let _ = w.hide();
    }
    close_soon(&app);
    work(&app, move |a| a.core.focus(focus.and_then(|f| f.parse().ok()))).await
}
#[tauri::command]
async fn quit(app: AppHandle) -> Reply<()> {
    leave_for_good(&app);
    Ok(())
}
#[tauri::command]
fn ready(app: AppHandle) {
    let waiting = {
        let a = app.state::<App>();
        let mut page = a.page.lock().unwrap();
        page.ready = true;
        page.waiting.take()
    };
    match waiting {
        Some(to) => call(&app, to),
        None => close_soon(&app),
    }
}

fn leave_for_good(app: &AppHandle) {
    app.state::<App>().core.close();
    app.exit(0);
}

/// Closes the hallway and everything that draws it. Only call this while holding `door`.
fn close(app: &AppHandle, w: &WebviewWindow) {
    *app.state::<App>().page.lock().unwrap() = Page::default();
    let _ = w.destroy();
    // A new one can't be made until this one is really gone.
    for _ in 0..200 {
        if app.get_webview_window("hall").is_none() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
}
/// Once you are in a room, the hallway is closed, so a game has its memory. It is made again when you ask for it.
fn close_soon(app: &AppHandle) {
    let app = app.clone();
    let visit = app.state::<App>().visit.load(Ordering::Relaxed);
    thread::spawn(move || {
        thread::sleep(AWAY);
        let a = app.state::<App>();
        let _door = a.door.lock().unwrap();
        if a.visit.load(Ordering::Relaxed) != visit {
            return;
        }
        if let Some(w) = app.get_webview_window("hall") {
            if !w.is_visible().unwrap_or(true) {
                close(&app, &w);
            }
        }
    });
}
fn build(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    WebviewWindowBuilder::new(app, "hall", WebviewUrl::default())
        .title("Rooms")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
}

/// Lays the hallway over the screen the mouse is on. `to` walks straight into a room. Safe to call from anywhere:
/// Windows can't make a window from inside another window's event, so the work has a thread of its own.
fn call(app: &AppHandle, to: Option<String>) {
    let app = app.clone();
    thread::spawn(move || open(&app, to));
}
fn open(app: &AppHandle, to: Option<String>) {
    let a = app.state::<App>();
    let _door = a.door.lock().unwrap();
    a.visit.fetch_add(1, Ordering::Relaxed);
    let existing = app.get_webview_window("hall");
    let w = {
        let mut page = a.page.lock().unwrap();
        match existing {
            Some(w) if page.ready => w,
            // Still loading: it will walk there once it says it is ready.
            Some(_) => {
                page.waiting = Some(to);
                return;
            }
            None => {
                let asked = Instant::now();
                *page = Page { ready: false, waiting: Some(to), asked: Some(asked) };
                drop(page);
                match build(app) {
                    Ok(_) => give_up_later(app, asked),
                    Err(e) => eprintln!("rooms: the hallway could not be made: {e}"),
                }
                return;
            }
        }
    };
    if !w.is_visible().unwrap_or(false) {
        let screen = app.cursor_position().ok().and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten()).or(app.primary_monitor().ok().flatten());
        if let Some(m) = screen {
            let (p, s) = (m.position(), m.size());
            let _ = w.set_position(PhysicalPosition::new(p.x, p.y));
            let _ = w.set_size(PhysicalSize::new(s.width, s.height));
        }
        let _ = w.show();
    }
    let _ = w.set_focus();
    if let Some(asked) = a.page.lock().unwrap().asked.take() {
        eprintln!("rooms: hallway opened in {} ms", asked.elapsed().as_millis());
    }
    let before = a.pulse.load(Ordering::Relaxed);
    let _ = w.emit("call", to);
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(4));
        let a = app.state::<App>();
        let _door = a.door.lock().unwrap();
        if a.pulse.load(Ordering::Relaxed) == before {
            if let Some(w) = app.get_webview_window("hall") {
                let _ = w.hide();
                close(&app, &w);
            }
        }
    });
}
/// A page that never loads is thrown away, so the next time starts afresh.
fn give_up_later(app: &AppHandle, asked: Instant) {
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(20));
        let a = app.state::<App>();
        let _door = a.door.lock().unwrap();
        let stuck = {
            let page = a.page.lock().unwrap();
            !page.ready && page.asked == Some(asked)
        };
        if stuck {
            eprintln!("rooms: the hallway's page never got ready");
            if let Some(w) = app.get_webview_window("hall") {
                close(&app, &w);
            }
        }
    });
}

/// What a command line asks Rooms to do. Opening it with nothing steps into the hallway.
#[derive(Debug, PartialEq)]
pub enum Ask {
    Hall,
    Back,
    Room(String),
}

/// Reads the flags after the program's own name. `--room <name>` (or `--room=<name>`) walks straight to that room,
/// `--back` brings every window back, and `--hall` or anything else steps into the hallway. The last one wins.
pub fn ask(args: &[String]) -> Ask {
    let mut want = Ask::Hall;
    let mut rest = args.iter().skip(1);
    while let Some(a) = rest.next() {
        match a.as_str() {
            "--hall" => want = Ask::Hall,
            "--back" => want = Ask::Back,
            "--room" => {
                want = match rest.next().filter(|v| !v.starts_with("--")) {
                    Some(v) => Ask::Room(v.clone()),
                    None => Ask::Hall,
                }
            }
            _ => {
                if let Some(v) = a.strip_prefix("--room=") {
                    want = if v.is_empty() { Ask::Hall } else { Ask::Room(v.to_string()) };
                }
            }
        }
    }
    want
}

/// Does what a command line asked. A room nobody has opens the hallway, where every room can be seen.
fn act(app: &AppHandle, want: Ask) {
    match want {
        Ask::Hall => call(app, None),
        Ask::Room(name) => match app.state::<App>().core.room_named(&name) {
            Some(id) => call(app, Some(id)),
            None => call(app, None),
        },
        Ask::Back => {
            let core = app.state::<App>().core.clone();
            thread::spawn(move || {
                let _ = core.bring_back();
            });
        }
    }
}

/// The tray menu: every room by name, and then the rest.
fn menu(app: &AppHandle, doors: &[(String, String, bool)]) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str, text: &str, on: bool| MenuItem::with_id(app, id, text, on, None::<&str>);
    let menu = Menu::new(app)?;
    for (id, name, here) in doors {
        // A single & would underline the next letter instead of showing.
        let name = name.replace('&', "&&");
        let text = if *here { format!("{name} (you’re here)") } else { format!("Go to {name}") };
        menu.append(&item(&format!("room:{id}"), &text, !here)?)?;
    }
    menu.append_items(&[&PredefinedMenuItem::separator(app)?, &item("hall", "Step into the Hall", true)?, &item("back", "Bring Every Window Back", true)?, &PredefinedMenuItem::separator(app)?, &item("quit", "Quit Rooms", true)?])?;
    Ok(menu)
}
/// Keeps the tray menu true after rooms are added, renamed or walked into.
fn retell(app: &AppHandle) {
    let a = app.state::<App>();
    let doors = a.core.doors();
    let mut told = a.told.lock().unwrap();
    if *told == doors {
        return;
    }
    if let (Some(t), Ok(m)) = (app.tray_by_id("main"), menu(app, &doors)) {
        if t.set_menu(Some(m)).is_ok() {
            *told = doors;
        }
    }
}
fn tray(app: &AppHandle) -> tauri::Result<()> {
    let doors = app.state::<App>().core.doors();
    let menu = menu(app, &doors)?;
    *app.state::<App>().told.lock().unwrap() = doors;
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
            other => {
                if let Some(id) = other.strip_prefix("room:") {
                    call(app, Some(id.to_string()));
                }
            }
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

#[derive(Clone, Copy)]
enum Press {
    Hall,
    Door(usize),
    Last,
    Send(usize),
}
/// Registers the chosen keys, and notes any that another program already has.
fn keys(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
    let chosen = app.state::<App>().core.keys();
    let mut wanted: Vec<(String, Press)> = Vec::new();
    for (i, k) in chosen.iter().enumerate() {
        wanted.push((k.clone(), match i {
            0 => Press::Hall,
            i if i > model::MAX_ROOMS => Press::Last,
            i => Press::Door(i - 1),
        }));
    }
    for door in 0..model::MAX_ROOMS {
        if let Some(k) = model::with_shift(&chosen[door + 1]).filter(|k| !chosen.contains(k)) {
            wanted.push((k, Press::Send(door)));
        }
    }
    let taken = wanted.into_iter().filter(|(k, what)| {
        let what = *what;
        let on = app.global_shortcut().on_shortcut(k.as_str(), move |app, _, e| {
            if e.state == ShortcutState::Pressed {
                let app = app.clone();
                thread::spawn(move || pressed(&app, what));
            }
        });
        on.is_err()
    });
    *app.state::<App>().taken.lock().unwrap() = taken.map(|(k, _)| k).collect();
}
/// Rooms are looked up when the key is pressed, because they come and go.
fn pressed(app: &AppHandle, what: Press) {
    let core = &app.state::<App>().core;
    match what {
        Press::Hall => call(app, None),
        Press::Door(i) => {
            if let Some(id) = core.room_at(i) {
                call(app, Some(id));
            }
        }
        // With nowhere to go back to, the hallway is a fair answer.
        Press::Last => call(app, core.last()),
        Press::Send(i) => {
            if !app.get_webview_window("hall").is_some_and(|w| w.is_visible().unwrap_or(false)) {
                core.send_front(i);
            }
        }
    }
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
    retell(&app);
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
        // Must be first: opening Rooms again does what its flags ask instead of starting a second copy.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| act(app, ask(&args))))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--quiet"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![state, enter, move_windows, move_room, add_room, remove_room, save_room, save_wall, save_settings, export_rooms, import_rooms, reopen, bring_back, gone, quit, ready])
        .setup(|app| {
            let folder = folder();
            std::fs::create_dir_all(&folder)?;
            let core = Arc::new(Core::new(folder));
            start_guard();
            listen(core.clone());
            let args: Vec<String> = std::env::args().collect();
            let quiet = args.iter().any(|a| a == "--quiet");
            // Started by hand with a flag, it does that as soon as its page is ready. Started quietly with Windows,
            // or asked to bring every window back, it stays out of the way.
            let opening = if quiet {
                None
            } else {
                match ask(&args) {
                    Ask::Hall => Some(None),
                    Ask::Room(name) => Some(core.room_named(&name)),
                    Ask::Back => {
                        let core = core.clone();
                        thread::spawn(move || {
                            let _ = core.bring_back();
                        });
                        None
                    }
                }
            };
            app.manage(App { core, taken: Mutex::default(), page: Mutex::default(), told: Mutex::default(), door: Mutex::default(), visit: AtomicU64::new(0), pulse: AtomicU64::new(0) });
            if let Some(to) = opening {
                call(app.handle(), to);
            }
            let clock = app.state::<App>().core.clone();
            thread::spawn(move || loop {
                thread::sleep(TICK);
                clock.tick(TICK.as_secs());
            });
            tray(app.handle())?;
            keys(app.handle());
            let _ = APP.set(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Rooms could not start")
        .run(|_, event| {
            // Closing the hallway isn't quitting. Only Quit, which gives an exit code, ends Rooms.
            if let RunEvent::ExitRequested { code: None, api, .. } = event {
                api.prevent_exit();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{ask, Ask};

    fn parse(args: &[&str]) -> Ask {
        ask(&args.iter().map(|s| s.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn flags_ask_for_a_room_the_hall_or_every_window_back() {
        assert_eq!(parse(&["rooms.exe"]), Ask::Hall);
        assert_eq!(parse(&["rooms.exe", "--hall"]), Ask::Hall);
        assert_eq!(parse(&["rooms.exe", "--back"]), Ask::Back);
        assert_eq!(parse(&["rooms.exe", "--room", "Game"]), Ask::Room("Game".into()));
        assert_eq!(parse(&["rooms.exe", "--room=game"]), Ask::Room("game".into()));
        // Unknown flags and a room with no name leave you in the hall, never nowhere.
        assert_eq!(parse(&["rooms.exe", "--unknown"]), Ask::Hall);
        assert_eq!(parse(&["rooms.exe", "--room"]), Ask::Hall);
        assert_eq!(parse(&["rooms.exe", "--room="]), Ask::Hall);
        // The last instruction is the one followed.
        assert_eq!(parse(&["rooms.exe", "--back", "--room", "Movie"]), Ask::Room("Movie".into()));
        assert_eq!(parse(&["rooms.exe", "--room", "Movie", "--back"]), Ask::Back);
        assert_eq!(parse(&["rooms.exe", "--room", "Movie", "--hall"]), Ask::Hall);
        assert_eq!(parse(&["rooms.exe", "--quiet", "--room=work"]), Ask::Room("work".into()));
    }
}
