//! Moving between rooms. Rule one: write it down first, then touch the window.
use crate::{backup, desk, games, look, model::*, pointer, sound, wall};
use serde::Serialize;
use std::{collections::{BTreeMap, HashSet}, path::{Path, PathBuf}, sync::Mutex, thread, time::Duration};

pub struct Core {
    folder: PathBuf,
    book: Mutex<Book>,
    /// Files, folders and links already opened, by room. They aren't programs, so there's no telling if they're still
    /// open, and opening them on every visit would pile them up.
    opened: Mutex<HashSet<(String, String)>>,
}

/// A door that opened by itself, and the way back.
pub struct Trip {
    pub from: String,
    pub to: String,
    folder: String,
}
#[derive(Serialize)]
pub struct Pane {
    id: String,
    title: String,
    app: String,
    icon: Option<String>,
}
#[derive(Serialize)]
pub struct RoomView {
    #[serde(flatten)]
    room: Room,
    panes: Vec<Pane>,
    /// How many windows it has. For a private room this is all that is told.
    waiting: usize,
    /// Seconds in this room today.
    today: u64,
}
#[derive(Serialize)]
pub struct Output {
    id: String,
    name: String,
}
#[derive(Serialize)]
pub struct State {
    pub current: String,
    pub rooms: Vec<RoomView>,
    pub outputs: Vec<Output>,
    pub inputs: Vec<Output>,
    pub settings: Settings,
    pub taken: Vec<String>,
    /// Seconds in each room, by day, up to and including today.
    pub past: BTreeMap<String, BTreeMap<String, u64>>,
}

fn problem(e: impl std::fmt::Display) -> String {
    format!("Rooms couldn’t write down where your windows are, so it didn’t move any. {e}")
}

impl Core {
    /// Opens the book. Windows still hidden from last time mean that something went wrong, so they come back first.
    pub fn new(folder: PathBuf) -> Core {
        let core = Core { book: Mutex::new(Book::open(&folder.join("rooms.json"))), opened: Mutex::default(), folder };
        {
            let mut b = core.book.lock().unwrap();
            desk::show(&b.hidden);
            b.forget_dead(desk::alive, true);
            b.hidden.clear();
            b.resting = false;
            let _ = core.save(&b);
        }
        core
    }
    fn save(&self, b: &Book) -> Result<(), String> {
        b.save(&self.path()).map_err(problem)
    }
    fn path(&self) -> PathBuf {
        self.folder.join("rooms.json")
    }
    fn light_wall(&self, room: &str) -> PathBuf {
        self.folder.join(format!("light-{room}.png"))
    }

    pub fn state(&self, taken: Vec<String>) -> State {
        sound::com();
        let mut b = self.book.lock().unwrap();
        b.forget_dead(desk::alive, false);
        let here = desk::open_windows(&b.current, &[]);
        let day = desk::day();
        let mut past = b.past.clone();
        if !b.spent.is_empty() {
            past.insert(b.day.clone(), b.spent.clone());
        }
        let rooms = b.rooms.iter().map(|r| {
            let today = if b.day == day { b.spent.get(&r.id).copied().unwrap_or(0) } else { 0 };
            let list = if r.id == b.current { &here } else { &b.hidden };
            let panes: Vec<_> = list.iter().filter(|w| w.main && w.room == r.id).collect();
            let waiting = panes.len();
            if r.private && r.id != b.current {
                // The page never hears what is inside, so it can't show it by mistake.
                return RoomView { room: Room { note: String::new(), before: vec![], ..r.clone() }, today, waiting, panes: vec![] };
            }
            RoomView { room: r.clone(), today, waiting, panes: panes.into_iter().map(|w| Pane { id: w.hwnd.to_string(), title: w.title.clone(), app: w.app.clone(), icon: desk::icon(&w.exe) }).collect() }
        });
        let rooms = rooms.collect();
        let named = |list: Vec<(String, String)>| list.into_iter().map(|(id, name)| Output { id, name }).collect();
        State { current: b.current.clone(), rooms, outputs: named(sound::outputs()), inputs: named(sound::inputs()), settings: b.settings.clone(), taken, past }
    }

    /// Returns the windows that wouldn't be put away. The ones in `carry` come along, with their dialogs.
    pub fn enter(&self, id: &str, note: Option<String>, carry: &[isize]) -> Result<Vec<String>, String> {
        sound::com();
        let mut b = self.book.lock().unwrap();
        if b.room(id).is_none() {
            return Err("That room doesn’t exist.".into());
        }
        let from = b.current.clone();
        if let (Some(n), Some(r)) = (note, b.room_mut(&from)) {
            r.note = n.chars().take(160).collect();
        }
        if from == id {
            return self.save(&b).map(|_| vec![]);
        }
        let mut leaving = desk::open_windows(&from, &b.settings.everywhere);
        leaving.retain(|w| !desk::among(w, carry));
        desk::note_folders(&mut leaving);
        let undo = b.clone();
        b.hidden.retain(|h| !leaving.iter().any(|w| w.hwnd == h.hwnd));
        b.hidden.extend(leaving.iter().cloned());
        b.current = id.into();
        b.last = Some(from.clone());
        if let Err(e) = self.save(&b) {
            *b = undo;
            return Err(e);
        }

        let stuck = desk::hide(&leaving);
        let coming: Vec<_> = b.hidden.iter().filter(|w| w.room == id).cloned().collect();
        let late = desk::show(&coming);
        // A window stays written down until it is really back on screen.
        b.hidden.retain(|w| late.contains(w) || (w.room != id && !stuck.contains(w)));

        let room = b.room(id).unwrap().clone();
        self.dress(&mut b, &room);
        let start: Vec<_> = {
            let mut opened = self.opened.lock().unwrap();
            let program = |a: &LaunchApp| [".exe", ".lnk"].iter().any(|e| a.path.to_lowercase().ends_with(e)) && !is_link(&a.path);
            let opens = room.opens.iter().filter(|a| program(a) || opened.insert((id.to_string(), a.path.clone())));
            room.before.iter().chain(opens).cloned().collect()
        };
        b.room_mut(id).unwrap().before.clear();
        self.save(&b)?;
        let running: HashSet<String> = desk::open_windows(id, &[]).iter().chain(&b.hidden).map(|w| w.exe.to_lowercase()).collect();
        thread::spawn(move || {
            sound::com();
            let mut done = running;
            for a in start {
                if done.insert(a.path.to_lowercase()) {
                    desk::launch(&a.path);
                }
            }
        });
        let mut names: Vec<_> = stuck.into_iter().filter(|w| w.main).map(|w| w.app).collect();
        names.dedup();
        Ok(names)
    }

    /// Moves windows to another room while you stay where you are. Returns the ones that wouldn't be put away.
    pub fn move_windows(&self, ids: &[isize], to: &str) -> Result<Vec<String>, String> {
        sound::com();
        let mut b = self.book.lock().unwrap();
        if b.room(to).is_none() {
            return Err("That room doesn’t exist.".into());
        }
        b.forget_dead(desk::alive, false);
        let mut stuck = vec![];
        if to == b.current {
            let coming: Vec<_> = b.hidden.iter().filter(|w| desk::among(w, ids)).cloned().collect();
            let late = desk::show(&coming);
            // As when walking in: written down until it is really on screen.
            b.hidden.retain(|w| !coming.contains(w) || late.contains(w));
            if !late.is_empty() {
                self.quiet(&mut b);
                self.save(&b)?;
                return Err("That window isn’t answering, so it stayed where it was. Try again in a moment.".into());
            }
        } else {
            let mut leaving = desk::open_windows(to, &[]);
            leaving.retain(|w| desk::among(w, ids));
            desk::note_folders(&mut leaving);
            let undo = b.clone();
            for w in b.hidden.iter_mut().filter(|w| desk::among(w, ids)) {
                w.room = to.into();
            }
            b.hidden.retain(|h| !leaving.iter().any(|w| w.hwnd == h.hwnd));
            b.hidden.extend(leaving.iter().cloned());
            if let Err(e) = self.save(&b) {
                *b = undo;
                return Err(e);
            }
            stuck = desk::hide(&leaving);
            b.hidden.retain(|w| !stuck.contains(w));
        }
        self.quiet(&mut b);
        self.save(&b)?;
        let mut names: Vec<_> = stuck.into_iter().filter(|w| w.main).map(|w| w.app).collect();
        names.dedup();
        Ok(names)
    }

    /// Wallpaper and sound. None of it is worth stopping for, so a failure here only leaves things as they were.
    fn dress(&self, b: &mut Book, room: &Room) {
        let paper = match room.wall.as_str() {
            "light" => Some(self.light_wall(&room.id)).filter(|p| p.exists()).map(|p| p.to_string_lossy().into_owned()),
            "picture" => room.picture.clone().filter(|p| Path::new(p).exists()),
            _ => None,
        };
        match (paper, &b.own_wall) {
            (Some(p), own) => {
                if own.is_none() {
                    b.own_wall = wall::keep_own(&self.folder);
                }
                // Without a safe copy of the user's own, theirs stays up. Where it is goes on disk first, or a crash
                // right after the change would leave the room's wallpaper up for good.
                if b.own_wall.is_some() && self.save(b).is_ok() {
                    let _ = wall::set(&p);
                }
            }
            (None, Some(own)) => {
                if wall::set(own).is_ok() {
                    b.own_wall = None;
                }
            }
            _ => {}
        }
        match (["light", "dark"].contains(&room.look.as_str()), b.own_look) {
            (true, own) => {
                b.own_look = own.or_else(|| Some(look::current()));
                // Written down first, for the same reason.
                if self.save(b).is_ok() {
                    look::set([room.look == "light"; 2]);
                }
            }
            (false, Some(own)) => {
                if look::set(own) {
                    b.own_look = None;
                }
            }
            _ => {}
        }
        match (room.steady, b.own_pointer) {
            (true, own) => {
                b.own_pointer = own.or_else(pointer::current);
                if b.own_pointer.is_some() && self.save(b).is_ok() {
                    pointer::set(pointer::STEADY);
                }
            }
            (false, Some(own)) => {
                if pointer::set(own) {
                    b.own_pointer = None;
                }
            }
            _ => {}
        }
        if let Some(o) = &room.output {
            let _ = sound::use_output(o);
        }
        if let Some(i) = &room.input {
            let _ = sound::use_input(i);
        }
        if let Some(v) = room.volume {
            let _ = sound::set_volume(v);
        }
        self.quiet(b);
    }
    fn quiet(&self, b: &mut Book) {
        let mut quiet: HashSet<String> = if b.settings.hush { b.hidden.iter().map(|w| w.exe.to_lowercase()).collect() } else { HashSet::new() };
        // A program with windows in this room too keeps its sound.
        for w in desk::open_windows("", &[]) {
            quiet.remove(&w.exe.to_lowercase());
        }
        if !quiet.is_empty() || !b.hushed.is_empty() {
            let hushed = b.hushed.clone();
            // Each mute is written down before it happens, so a crash can't leave an app silent.
            b.hushed = sound::hush(&quiet, &hushed, &mut |ours| {
                b.hushed = ours;
                self.save(b).is_ok()
            });
        }
    }

    /// Sends the window in front to the room behind a door, and gives the keyboard to the next one.
    pub fn send_front(&self, door: usize) {
        let Some(to) = self.room_at(door).filter(|r| *r != self.current()) else { return };
        if self.move_windows(&[desk::front()], &to).is_ok() {
            self.focus(None);
        }
    }
    /// The room you were in before this one, if it's still there.
    pub fn last(&self) -> Option<String> {
        let b = self.book.lock().unwrap();
        b.last.clone().filter(|l| *l != b.current && b.room(l).is_some())
    }
    pub fn room_at(&self, i: usize) -> Option<String> {
        self.book.lock().unwrap().rooms.get(i).map(|r| r.id.clone())
    }
    /// The id of the room someone named by id or by name, in any case.
    pub fn room_named(&self, name: &str) -> Option<String> {
        self.book.lock().unwrap().room_named(name)
    }
    /// Moves a room one door to the left (-1) or right (+1). Nothing else changes; the room's key follows its door.
    pub fn move_room(&self, id: &str, by: i32) -> Result<(), String> {
        let mut b = self.book.lock().unwrap();
        if b.room(id).is_none() {
            return Err("That room doesn’t exist.".into());
        }
        if b.shift_room(id, by) {
            self.save(&b)?;
        }
        Ok(())
    }
    pub fn add_room(&self, name: &str, light: &str) -> Result<(), String> {
        let mut b = self.book.lock().unwrap();
        if b.rooms.len() >= MAX_ROOMS {
            return Err("The hallway is full.".into());
        }
        let id = (1..).map(|n| format!("room-{n}")).find(|id| b.room(id).is_none()).unwrap();
        b.rooms.push(Room { id, name: name.trim().chars().take(24).collect(), light: light.into(), ..Room::default() });
        self.save(&b)
    }
    /// Its windows come out first, and only then is the room forgotten.
    pub fn remove_room(&self, id: &str) -> Result<(), String> {
        sound::com();
        let mut b = self.book.lock().unwrap();
        if b.current == id || b.rooms.len() <= 2 || b.room(id).is_none() {
            return Err("That room can’t be removed.".into());
        }
        let coming: Vec<_> = b.hidden.iter().filter(|w| w.room == id).cloned().collect();
        let late = desk::show(&coming);
        if !late.is_empty() {
            return Err("Some of its windows aren’t answering. Try again in a moment.".into());
        }
        b.hidden.retain(|w| w.room != id);
        b.rooms.retain(|r| r.id != id);
        b.forget_time(|x| x != id);
        let _ = std::fs::remove_file(self.light_wall(id));
        self.quiet(&mut b);
        self.save(&b)
    }

    /// Opens a room's door by itself when one of its programs comes to the front. Everything else is put away behind
    /// it, without the walk. Returns the room to go back to afterwards.
    pub fn follow(&self, exe: &str) -> Option<Trip> {
        let (to, from) = {
            let b = self.book.lock().unwrap();
            if !b.rooms.iter().any(|r| r.games || !r.calls.is_empty()) {
                return None;
            }
            let called = |r: &&Room| r.calls.iter().any(|a| a.path.eq_ignore_ascii_case(exe));
            let game = || games::is_game(exe, &games::epic_folders(&games::epic_notes()));
            let room = b.rooms.iter().find(called).or_else(|| b.rooms.iter().find(|r| r.games).filter(|_| game()))?;
            if room.id == b.current || b.settings.everywhere.iter().any(|a| a.path.eq_ignore_ascii_case(exe)) {
                return None;
            }
            (room.id.clone(), b.current.clone())
        };
        let folder = games::folder(exe);
        let along: Vec<_> = desk::open_windows(&from, &[]).iter().filter(|w| w.exe.to_lowercase().starts_with(&folder)).map(desk::root).collect();
        self.enter(&to, None, &along).ok()?;
        Some(Trip { from, to, folder })
    }
    /// Whether the program that opened the door is really gone. Games often start a second one and close the first.
    pub fn still_there(&self, trip: &Trip) -> Option<u32> {
        desk::open_windows("", &[]).into_iter().find(|w| w.exe.to_lowercase().starts_with(&trip.folder)).map(|w| w.pid)
    }
    pub fn current(&self) -> String {
        self.book.lock().unwrap().current.clone()
    }

    pub fn save_room(&self, room: Room) -> Result<(), String> {
        sound::com();
        let mut b = self.book.lock().unwrap();
        let here = b.current == room.id;
        let Some(r) = b.room_mut(&room.id) else { return Err("That room doesn’t exist.".into()) };
        let looks = (&r.wall, &r.picture, &r.output, r.volume, &r.look, &r.input, r.steady) != (&room.wall, &room.picture, &room.output, room.volume, &room.look, &room.input, room.steady);
        // The page isn't told the note of a private room, so what it sends back for another room says nothing.
        let note = if here { room.note.clone() } else { std::mem::take(&mut r.note) };
        *r = Room { before: std::mem::take(&mut r.before), note, ..room.clone() };
        if looks && here {
            self.dress(&mut b, &room);
        }
        self.save(&b)
    }
    pub fn save_wall(&self, id: &str, png: &[u8]) -> Result<(), String> {
        sound::com();
        let mut b = self.book.lock().unwrap();
        let Some(room) = b.room(id).cloned() else { return Err("That room doesn’t exist.".into()) };
        if !png.starts_with(b"\x89PNG") {
            return Err("That isn’t a picture.".into());
        }
        std::fs::write(self.light_wall(&room.id), png).map_err(|e| e.to_string())?;
        if b.current == id && room.wall == "light" {
            self.dress(&mut b, &room);
        }
        self.save(&b)
    }
    pub fn save_settings(&self, s: Settings) -> Result<(), String> {
        sound::com();
        let mut b = self.book.lock().unwrap();
        b.settings = Settings { keys: tidy_keys(&s.keys), ..s };
        self.quiet(&mut b);
        self.save(&b)
    }
    pub fn reopen(&self) -> Result<(), String> {
        let mut b = self.book.lock().unwrap();
        let id = b.current.clone();
        for a in std::mem::take(&mut b.room_mut(&id).unwrap().before) {
            desk::launch(&a.path);
        }
        self.save(&b)
    }

    pub fn keys(&self) -> Vec<String> {
        tidy_keys(&self.book.lock().unwrap().settings.keys)
    }
    /// Counts time towards the room you are in, but only while you are there.
    pub fn tick(&self, seconds: u64) {
        sound::com();
        let awake = { let b = self.book.lock().unwrap(); b.room(&b.current).is_some_and(|r| r.awake) };
        if awake {
            desk::stay_awake();
        }
        if !desk::somebody_there() {
            return;
        }
        let mut b = self.book.lock().unwrap();
        if b.settings.clock && !b.resting {
            b.tally(&desk::day(), seconds);
            let _ = self.save(&b);
        }
    }

    pub fn export(&self, to: &Path) -> Result<(), String> {
        let b = self.book.lock().unwrap();
        std::fs::write(to, backup::write(&b.rooms, &b.settings)).map_err(|e| format!("The copy couldn’t be saved. {e}"))
    }
    /// Replaces the rooms with the ones in a copy. Every window comes on screen first, so none can belong to a room
    /// that is about to go.
    pub fn restore(&self, from: &Path) -> Result<(), String> {
        let unreadable = |e: std::io::Error| format!("That file couldn’t be read. {e}");
        if std::fs::metadata(from).map_err(unreadable)?.len() > 1_000_000 {
            return Err("That file isn’t a copy of your rooms.".into());
        }
        let copy = backup::read(&std::fs::read_to_string(from).map_err(unreadable)?)?;
        sound::com();
        let mut b = self.book.lock().unwrap();
        Self::release(&mut b);
        if !b.hidden.is_empty() {
            return Err("Some windows aren’t answering, so nothing was changed. Try again in a moment.".into());
        }
        for old in &b.rooms {
            let _ = std::fs::remove_file(self.light_wall(&old.id));
        }
        // Starting with Windows is about this computer, not about the rooms.
        let autostart = b.settings.autostart;
        b.settings = Settings { autostart, ..copy.settings };
        // Time belongs to a room, so it stays only with the ones that are the same.
        let same: HashSet<_> = b.rooms.iter().filter(|r| copy.rooms.iter().any(|c| (&c.id, &c.name) == (&r.id, &r.name))).map(|r| r.id.clone()).collect();
        b.forget_time(|id| same.contains(id));
        b.rooms = copy.rooms;
        if b.room(&b.current).is_none() {
            b.current = b.rooms[0].id.clone();
        }
        let room = b.room(&b.current).unwrap().clone();
        self.dress(&mut b, &room);
        self.save(&b)
    }

    /// Every hidden window comes back, and everything is heard again.
    pub fn bring_back(&self) -> Result<(), String> {
        sound::com();
        let mut b = self.book.lock().unwrap();
        Self::release(&mut b);
        self.save(&b)
    }
    fn release(b: &mut Book) {
        let late = desk::show(&b.hidden);
        b.hidden.retain(|w| late.contains(w));
        b.hushed = sound::hush(&HashSet::new(), &b.hushed, &mut |_| true);
    }
    fn undress(b: &mut Book) {
        if b.own_look.is_some_and(look::set) {
            b.own_look = None;
        }
        if b.own_pointer.is_some_and(pointer::set) {
            b.own_pointer = None;
        }
        if let Some(own) = &b.own_wall {
            // Stays written down until it is seen on screen, so the next start tries again.
            if wall::restore(own) {
                b.own_wall = None;
            }
        }
    }
    pub fn close(&self) {
        sound::com();
        let mut b = self.book.lock().unwrap();
        Self::release(&mut b);
        Self::undress(&mut b);
        let _ = self.save(&b);
    }

    /// Windows is shutting down. Every window has to be on screen to ask about unsaved work, but the rooms are
    /// remembered so their apps can be opened again afterwards.
    pub fn rest(&self) {
        sound::com();
        let mut b = self.book.lock().unwrap();
        if b.resting {
            return;
        }
        let mut here = desk::open_windows(&b.current, &[]);
        desk::note_folders(&mut here);
        desk::show(&b.hidden);
        b.hidden.extend(here);
        b.hushed = sound::hush(&HashSet::new(), &b.hushed, &mut |_| true);
        b.resting = true;
        let _ = self.save(&b);
    }
    /// The shutdown was called off. Everything is on screen, so everything is in this room now.
    pub fn stay(&self) {
        let mut b = self.book.lock().unwrap();
        if b.resting {
            b.resting = false;
            b.hidden.clear();
            let _ = self.save(&b);
        }
    }
    /// Gives the keyboard to the window asked for, if it is here, or else to the one in front.
    pub fn focus(&self, wanted: Option<isize>) {
        let current = self.current();
        thread::sleep(Duration::from_millis(30));
        let here = desk::open_windows(&current, &[]);
        match here.iter().find(|w| Some(w.hwnd) == wanted) {
            Some(w) => desk::focus(w),
            None => desk::focus_front(&here),
        }
    }
    /// Every room in order, as (id, name, whether you are in it).
    pub fn doors(&self) -> Vec<(String, String, bool)> {
        let b = self.book.lock().unwrap();
        b.rooms.iter().map(|r| (r.id.clone(), r.name.clone(), r.id == b.current)).collect()
    }
}

/// Runs in a second, tiny process that waits for the first to end. If windows are still hidden then, it brings them back.
pub fn guard(folder: &Path, wait: impl FnOnce()) {
    wait();
    sound::com();
    let path = folder.join("rooms.json");
    let mut b = Book::open(&path);
    desk::show(&b.hidden);
    if b.resting || (b.hidden.is_empty() && b.hushed.is_empty() && b.own_wall.is_none() && b.own_look.is_none() && b.own_pointer.is_none()) {
        return;
    }
    Core::release(&mut b);
    Core::undress(&mut b);
    let _ = b.save(&path);
}
