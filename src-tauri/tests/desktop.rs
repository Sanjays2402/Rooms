//! Moves real windows, so it only runs where nobody is working: set ROOMS_DESKTOP_TESTS=1, as CI does.
use rooms_lib::{core::{guard, Core}, desk, model::{Book, Hidden}, pointer};
use std::{
    io::{BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread::sleep,
    time::{Duration, Instant},
};
use windows::Win32::{Foundation::{HWND, RECT}, UI::WindowsAndMessaging::*};

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
fn allowed() -> bool {
    std::env::var("ROOMS_DESKTOP_TESTS").is_ok()
}
/// Cargo has moved its test programs around between versions, but never the examples.
fn example(name: &str) -> PathBuf {
    let target = std::env::var_os("CARGO_TARGET_DIR").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target"));
    let p = target.join("debug").join("examples").join(format!("{name}.exe"));
    assert!(p.exists(), "{} was not built", p.display());
    p
}
struct Panes(Child, Vec<isize>);
impl Panes {
    fn open(args: &[&str], count: usize) -> Panes {
        Panes::from(example("panes"), args, count)
    }
    fn from(exe: PathBuf, args: &[&str], count: usize) -> Panes {
        let mut c = Command::new(exe).args(args).stdout(Stdio::piped()).spawn().unwrap();
        let lines = BufReader::new(c.stdout.take().unwrap()).lines();
        let list = lines.take(count).map(|l| l.unwrap().trim().parse().unwrap()).collect();
        sleep(Duration::from_millis(400));
        Panes(c, list)
    }
    fn look(&self) -> Vec<(bool, bool, bool, [i32; 4])> {
        self.1.iter().map(|&h| unsafe {
            let h = HWND(h as *mut _);
            let mut r = RECT::default();
            let _ = GetWindowRect(h, &mut r);
            (IsWindowVisible(h).as_bool(), IsIconic(h).as_bool(), IsZoomed(h).as_bool(), [r.left, r.top, r.right, r.bottom])
        }).collect()
    }
    fn mine(&self, list: Vec<Hidden>) -> Vec<Hidden> {
        list.into_iter().filter(|w| w.pid == self.0.id()).collect()
    }
    fn shown(&self) -> usize {
        self.look().iter().filter(|l| l.0).count()
    }
}
impl Drop for Panes {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
fn until(what: &str, seconds: u64, done: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(seconds);
    while !done() {
        assert!(Instant::now() < end, "{what}");
        sleep(Duration::from_millis(30));
    }
}

#[test]
fn the_stand_in_programs_are_built() {
    example("panes");
    example("crash");
}

#[test]
fn a_room_comes_back_exactly_as_it_was() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    let before = p.look();
    let order: Vec<_> = p.mine(desk::open_windows("work", &[])).into_iter().map(|w| w.title).collect();
    assert_eq!(p.shown(), 5);
    assert_eq!(order.len(), 5, "{order:?}");

    assert_eq!(core.enter("game", Some("back soon".into()), &[]).unwrap(), Vec::<String>::new());
    assert_eq!(p.shown(), 0);
    let book = Book::open(&dir.path().join("rooms.json"));
    assert_eq!((book.current.as_str(), p.mine(book.hidden.clone()).len()), ("game", 5));
    assert_eq!(book.room("work").unwrap().note, "back soon");

    let away = Panes::open(&[], 5);
    core.enter("work", None, &[]).unwrap();
    assert_eq!(away.shown(), 0, "what was opened in Game stays in Game");
    assert_eq!(p.look(), before, "same place, size, minimised and maximised");
    let after: Vec<_> = p.mine(desk::open_windows("work", &[])).into_iter().map(|w| w.title).collect();
    assert_eq!(after, order, "same order from front to back");

    core.close();
    assert_eq!((p.shown(), away.shown()), (5, 5), "quitting leaves nothing hidden");
    assert!(Book::open(&dir.path().join("rooms.json")).hidden.is_empty());
}

#[test]
fn a_window_and_its_dialog_can_come_along() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    core.enter("game", None, &[p.1[0]]).unwrap();
    let shown: Vec<_> = p.look().iter().map(|l| l.0).collect();
    assert_eq!(shown, [true, true, false, false, false], "the window, its dialog, and nothing else");
    core.enter("work", None, &[]).unwrap();
    let shown: Vec<_> = p.look().iter().map(|l| l.0).collect();
    assert_eq!(shown, [false, false, true, true, true], "it lives in Game now");
    core.close();
    assert_eq!(p.shown(), 5);
}

#[test]
fn the_game_door_opens_by_itself() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let work = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let shelf = dir.path().join("steamapps").join("common").join("Test Game");
    std::fs::create_dir_all(&shelf).unwrap();
    let exe = shelf.join("game.exe");
    std::fs::copy(example("panes"), &exe).unwrap();
    let core = Core::new(dir.path().into());
    let game = Panes::from(exe, &["game"], 1);
    let (_, path) = desk::program_of(game.1[0]).unwrap();

    assert!(core.follow(&path).is_none(), "off until someone switches it on");
    let mut b = Book::open(&dir.path().join("rooms.json"));
    b.room_mut("game").unwrap().games = true;
    core.save_room(b.room("game").unwrap().clone()).unwrap();
    assert!(core.follow(&work_path(&work)).is_none(), "an ordinary program opens no door");
    let trip = core.follow(&path).expect("the door opens");
    assert_eq!((trip.from.as_str(), trip.to.as_str(), core.current().as_str()), ("work", "game", "game"));
    assert_eq!((work.shown(), game.shown()), (0, 1), "work is put away and the game stays");
    assert!(core.follow(&path).is_none(), "once is enough");
    assert!(core.still_there(&trip).is_some());
    drop(game);
    until("the game never ended", 3, || core.still_there(&trip).is_none());
    core.enter(&trip.from, None, &[]).unwrap();
    assert_eq!(work.shown(), 5);
    core.close();
}
fn work_path(p: &Panes) -> String {
    desk::program_of(p.1[0]).unwrap().1
}

#[test]
fn windows_move_between_rooms_while_you_stay() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let before = p.look();
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    let hidden = || p.mine(Book::open(&dir.path().join("rooms.json")).hidden);
    let shown = || p.look().iter().map(|l| l.0).collect::<Vec<_>>();
    core.move_windows(&[p.1[0]], "game").unwrap();
    assert_eq!(core.current(), "work");
    assert_eq!(shown(), [false, false, true, true, true], "the window and its dialog went, and nothing else");
    assert!(hidden().len() == 2 && hidden().iter().all(|w| w.room == "game"));
    // From one room to another that you are in neither of.
    core.add_room("Movie", "rose").unwrap();
    let movie = core.room_at(2).unwrap();
    core.move_windows(&[p.1[0]], &movie).unwrap();
    assert!(hidden().len() == 2 && hidden().iter().all(|w| w.room == movie));
    core.move_windows(&[p.1[0]], "work").unwrap();
    assert_eq!(p.look(), before);
    assert!(hidden().is_empty());
    assert!(core.move_windows(&[p.1[0]], "nowhere").is_err());
    core.close();
}

#[test]
fn the_pointer_is_steady_in_one_room_and_yours_everywhere_else() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let own = [6, 10, 1];
    assert!(pointer::set(own));
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("rooms.json");
    let mut game = Book::default().rooms.remove(1);
    game.steady = true;
    let core = Core::new(dir.path().into());
    core.save_room(game).unwrap();
    assert_eq!(pointer::current(), Some(own), "you aren't in that room yet");
    core.enter("game", None, &[]).unwrap();
    assert_eq!(pointer::current(), Some(pointer::STEADY));
    assert_eq!(Book::open(&path).own_pointer, Some(own));
    core.enter("work", None, &[]).unwrap();
    assert_eq!((pointer::current(), Book::open(&path).own_pointer), (Some(own), None));
    // Rooms is gone without a word, and the guard puts it right.
    core.enter("game", None, &[]).unwrap();
    drop(core);
    guard(dir.path(), || {});
    assert_eq!((pointer::current(), Book::open(&path).own_pointer), (Some(own), None));
}

#[test]
fn a_private_room_tells_nothing_until_you_walk_in() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    let mut work = Book::default().rooms.remove(0);
    work.private = true;
    core.save_room(work.clone()).unwrap();
    core.enter("game", Some("Call Meera".into()), &[]).unwrap();
    let told = serde_json::to_string(&core.state(vec![])).unwrap();
    for secret in ["Maximised", "Minimised", "Call Meera"] {
        assert!(!told.contains(secret), "{secret} was told");
    }
    // Changing it from the hallway must not lose the note that the page never saw.
    work.name = "Desk".into();
    core.save_room(work).unwrap();
    core.enter("work", None, &[]).unwrap();
    let told = serde_json::to_string(&core.state(vec![])).unwrap();
    assert!(told.contains("Maximised") && told.contains("Call Meera") && told.contains("Desk"));
    assert_eq!(p.shown(), 5);
    core.close();
}

#[test]
fn a_folder_is_remembered_for_after_a_restart() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let dir = tempfile::tempdir().unwrap();
    let place = dir.path().join("Lease papers");
    std::fs::create_dir(&place).unwrap();
    Command::new("explorer.exe").arg(&place).spawn().unwrap();
    let window = || desk::open_windows("", &[]).into_iter().find(|w| w.title.starts_with("Lease papers"));
    until("the folder opens", 30, || window().is_some());
    sleep(Duration::from_secs(2));
    let core = Core::new(dir.path().into());
    core.enter("game", None, &[]).unwrap();
    let mut book = Book::open(&dir.path().join("rooms.json"));
    core.close();
    if let Some(w) = window() {
        unsafe { let _ = PostMessageW(Some(HWND(w.hwnd as *mut _)), WM_CLOSE, Default::default(), Default::default()); }
    }
    // The computer restarts: no window is left.
    book.forget_dead(|_| false, true);
    let before = &book.room("work").unwrap().before;
    assert!(before.iter().any(|a| a.name == "Lease papers" && a.path.ends_with("Lease papers")), "{before:?}");
}

#[test]
fn restoring_a_copy_brings_every_window_back_first() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    let copy = dir.path().join("copy.json");
    core.export(&copy).unwrap();
    core.add_room("Movie", "rose").unwrap();
    let movie = core.room_at(2).unwrap();
    core.enter("game", None, &[]).unwrap();
    core.enter(&movie, None, &[]).unwrap();
    assert_eq!(p.shown(), 0);
    core.restore(&copy).unwrap();
    assert_eq!(p.shown(), 5);
    assert_eq!(core.current(), "work", "the room you were in is gone");
    assert!(core.room_at(2).is_none());
    assert!(Book::open(&dir.path().join("rooms.json")).hidden.is_empty());
    core.close();
}

#[test]
fn a_removed_room_gives_its_windows_back() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    core.add_room("Movie", "rose").unwrap();
    let movie = core.room_at(2).unwrap();
    core.enter(&movie, None, &[]).unwrap();
    assert_eq!(p.shown(), 0);
    assert!(core.remove_room(&movie).is_err(), "not the room you are in");
    core.remove_room("work").unwrap();
    assert_eq!(p.shown(), 5);
    assert!(core.remove_room("game").is_err(), "two rooms at least");
    core.close();
}

#[test]
fn ten_quick_trips_lose_nothing() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    let before = p.look();
    for _ in 0..10 {
        core.enter("game", None, &[]).unwrap();
        core.enter("work", None, &[]).unwrap();
    }
    assert_eq!(p.look(), before);
    core.close();
}

#[test]
fn windows_come_back_when_rooms_is_killed() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    let mut c = Command::new(example("crash")).env("ROOMS_DATA", dir.path()).stdout(Stdio::piped()).spawn().unwrap();
    let mut line = String::new();
    BufReader::new(c.stdout.take().unwrap()).read_line(&mut line).unwrap();
    assert_eq!(line.trim(), "hidden");
    assert_eq!(p.shown(), 0);
    c.kill().unwrap();
    until("the guard brought nothing back", 5, || p.shown() == 5);
}

#[test]
fn windows_come_back_on_the_next_start_if_even_the_guard_died() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&[], 5);
    let dir = tempfile::tempdir().unwrap();
    Core::new(dir.path().into()).enter("game", None, &[]).unwrap();
    assert_eq!(p.shown(), 0);
    Core::new(dir.path().into());
    assert_eq!(p.shown(), 5);
}

#[test]
fn a_frozen_program_is_named_and_never_vanishes_later() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let p = Panes::open(&["frozen"], 1);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::new(dir.path().into());
    let start = Instant::now();
    let stuck = core.enter("game", None, &[]).unwrap();
    assert!(start.elapsed() < Duration::from_secs(3), "{:?}", start.elapsed());
    // Named after this project, because the stand-in is built from it.
    assert_eq!(stuck.iter().filter(|s| *s == "Rooms").count(), 1, "{stuck:?}");
    sleep(Duration::from_secs(5)); // it has woken up by now
    assert_eq!(p.shown(), 1);
    core.close();
}

#[test]
fn a_shutdown_shows_everything_and_remembers_the_rooms() {
    if !allowed() { return }
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let dir = tempfile::tempdir().unwrap();
    {
        let p = Panes::open(&[], 5);
        let core = Core::new(dir.path().into());
        core.enter("game", None, &[]).unwrap();
        core.rest();
        assert_eq!(p.shown(), 5);
    }
    sleep(Duration::from_millis(300));
    Core::new(dir.path().into());
    let book = Book::open(&dir.path().join("rooms.json"));
    assert!(book.hidden.is_empty() && !book.resting);
    let before = &book.room("work").unwrap().before;
    assert!(before.iter().any(|a| a.path.ends_with("panes.exe")), "{before:?}");
}
