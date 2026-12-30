//! What a room is, and what is written down about it. Field names match src/lib/types.ts.
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io, path::Path};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LaunchApp {
    pub path: String,
    pub name: String,
}

/// A window that was put away. The process and its start time make sure a reused handle is never mistaken for it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Hidden {
    pub hwnd: isize,
    pub pid: u32,
    pub started: u64,
    pub room: String,
    pub exe: String,
    pub app: String,
    pub title: String,
    /// False for dialogs and other windows that belong to a bigger one.
    pub main: bool,
    /// The folders a File Explorer window has open, so they can be opened again after a restart.
    #[serde(default)]
    pub folders: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Room {
    pub id: String,
    pub name: String,
    pub light: String,
    pub wall: String,
    pub picture: Option<String>,
    pub volume: Option<u8>,
    pub output: Option<String>,
    pub opens: Vec<LaunchApp>,
    pub note: String,
    pub before: Vec<LaunchApp>,
    /// Its door opens by itself when a game starts, or when one of these apps does.
    pub games: bool,
    pub calls: Vec<LaunchApp>,
    /// "keep", "light" or "dark".
    pub look: String,
    /// The screen stays on while you are here.
    pub awake: bool,
    /// The microphone to use, or None to leave it alone.
    pub input: Option<String>,
    /// No pointer acceleration while you are here.
    pub steady: bool,
    /// Its apps, windows and note aren't shown until you walk in.
    pub private: bool,
}
impl Default for Room {
    fn default() -> Self {
        Room { id: String::new(), name: String::new(), light: "daybreak".into(), wall: "keep".into(), picture: None, volume: None, output: None, opens: vec![], note: String::new(), before: vec![], games: false, calls: vec![], look: "keep".into(), awake: false, input: None, steady: false, private: false }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub walk: bool,
    pub hush: bool,
    pub autostart: bool,
    pub everywhere: Vec<LaunchApp>,
    /// Show how long you've been in each room today.
    pub clock: bool,
    /// The key for the hall, then one for each door, then the one that goes back to the last room.
    pub keys: Vec<String>,
}
impl Default for Settings {
    fn default() -> Self {
        Settings { walk: true, hush: true, autostart: false, everywhere: vec![], clock: true, keys: tidy_keys(&[]) }
    }
}

/// Everything on disk. `hidden` is written before any window is touched, so nothing can be lost by a crash.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    pub current: String,
    /// The room you were in before this one.
    pub last: Option<String>,
    pub rooms: Vec<Room>,
    pub settings: Settings,
    pub hidden: Vec<Hidden>,
    /// Apps this program muted, by path, so only those are unmuted again.
    pub hushed: Vec<String>,
    /// A copy of the user's own wallpaper, from before a room changed it.
    pub own_wall: Option<String>,
    /// The user's own light or dark mode, from before a room changed it: apps, then Windows.
    pub own_look: Option<[bool; 2]>,
    /// The user's own pointer acceleration, from before a room changed it.
    pub own_pointer: Option<[i32; 3]>,
    /// Windows is shutting down: everything is on screen, but the rooms are still written down for next time.
    pub resting: bool,
    /// The day that `spent` is about, and the seconds in each room on that day.
    pub day: String,
    pub spent: BTreeMap<String, u64>,
    /// The same for the days before.
    pub past: BTreeMap<String, BTreeMap<String, u64>>,
}
impl Default for Book {
    fn default() -> Self {
        let room = |id: &str, name: &str, light: &str| Room { id: id.into(), name: name.into(), light: light.into(), ..Room::default() };
        Book { current: "work".into(), last: None, rooms: vec![room("work", "Work", "daybreak"), room("game", "Game", "ember")], settings: Settings::default(), hidden: vec![], hushed: vec![], own_wall: None, own_look: None, own_pointer: None, resting: false, day: String::new(), spent: BTreeMap::new(), past: BTreeMap::new() }
    }
}

pub const MAX_ROOMS: usize = 4;

/// Ctrl or Alt, perhaps with Shift, and then a letter, a number or F1 to F12.
pub fn valid_key(k: &str) -> bool {
    let mut parts: Vec<&str> = k.split('+').collect();
    let Some(last) = parts.pop() else { return false };
    let plain = last.len() == 1 && last.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    let function = last.strip_prefix('F').and_then(|n| n.parse::<u8>().ok()).is_some_and(|n| (1..=12).contains(&n));
    (plain || function) && parts.iter().all(|p| ["Ctrl", "Alt", "Shift"].contains(p)) && parts.iter().any(|p| *p != "Shift")
}
/// Six usable keys, whatever was on disk. Anything missing, odd or used twice goes back to what it was at first.
pub fn tidy_keys(chosen: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for i in 0..=MAX_ROOMS + 1 {
        let first = match i {
            0 => "Ctrl+Alt+R".to_string(),
            i if i > MAX_ROOMS => "Ctrl+Alt+0".to_string(),
            i => format!("Ctrl+Alt+{i}"),
        };
        let k = chosen.get(i).filter(|k| valid_key(k) && !out.contains(k));
        out.push(k.cloned().unwrap_or(first));
    }
    out
}
/// The same key with Shift held, which sends a window to that room. None when the key already uses Shift.
pub fn with_shift(k: &str) -> Option<String> {
    let (held, last) = k.rsplit_once('+')?;
    (!held.split('+').any(|p| p == "Shift")).then(|| format!("{held}+Shift+{last}"))
}
/// A web address, and nothing cleverer.
pub fn is_link(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    ["https://", "http://"].iter().any(|s| p.strip_prefix(s).is_some_and(|rest| !rest.is_empty() && !rest.starts_with('/'))) && !p.chars().any(|c| c.is_whitespace() || c.is_control())
}
impl Book {
    pub fn room(&self, id: &str) -> Option<&Room> {
        self.rooms.iter().find(|r| r.id == id)
    }
    /// Forgets the time of rooms that aren't `kept`, so a new room never starts with an old one's.
    pub fn forget_time(&mut self, kept: impl Fn(&str) -> bool) {
        self.spent.retain(|id, _| kept(id));
        for day in self.past.values_mut() {
            day.retain(|id, _| kept(id));
        }
    }
    /// Adds time to a room. A new day starts from nothing.
    pub fn tally(&mut self, day: &str, seconds: u64) {
        if self.day != day {
            let (was, spent) = (std::mem::replace(&mut self.day, day.into()), std::mem::take(&mut self.spent));
            if !spent.is_empty() {
                self.past.insert(was, spent);
            }
            // Enough for a week, even if a day or two pass before anyone looks.
            while self.past.len() > 10 {
                self.past.pop_first();
            }
        }
        *self.spent.entry(self.current.clone()).or_default() += seconds;
    }

    pub fn room_mut(&mut self, id: &str) -> Option<&mut Room> {
        self.rooms.iter_mut().find(|r| r.id == id)
    }

    /// Moves a room one door to the left (-1) or right (+1). Its key follows the door, because keys are looked up by
    /// place. Says whether anything moved.
    pub fn shift_room(&mut self, id: &str, by: i32) -> bool {
        let Some(at) = self.rooms.iter().position(|r| r.id == id) else { return false };
        let to = match by.signum() {
            -1 => match at.checked_sub(1) {
                Some(t) => t,
                None => return false,
            },
            1 => at + 1,
            _ => return false,
        };
        if to >= self.rooms.len() {
            return false;
        }
        let room = self.rooms.remove(at);
        self.rooms.insert(to, room);
        true
    }

    /// The room a person means by an id or a name, in any case.
    pub fn room_named(&self, name: &str) -> Option<String> {
        let want = name.trim();
        self.rooms
            .iter()
            .find(|r| r.id.eq_ignore_ascii_case(want))
            .or_else(|| self.rooms.iter().find(|r| r.name.eq_ignore_ascii_case(want)))
            .map(|r| r.id.clone())
    }

    /// Reads the book. One that can't be read is set aside, never overwritten.
    pub fn open(path: &Path) -> Book {
        let Ok(text) = fs::read_to_string(path) else { return Book::default() };
        match serde_json::from_str::<Book>(&text) {
            Ok(mut b) if (2..=MAX_ROOMS).contains(&b.rooms.len()) && b.room(&b.current).is_some() => {
                // An older version knew fewer keys, and the page counts on there being one of each.
                b.settings.keys = tidy_keys(&b.settings.keys);
                b
            }
            _ => {
                let _ = fs::rename(path, path.with_extension("damaged.json"));
                Book::default()
            }
        }
    }

    /// Written beside the old one and flushed to the disk before it takes its place.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        use io::Write;
        let next = path.with_extension("next");
        let mut f = fs::File::create(&next)?;
        f.write_all(&serde_json::to_vec_pretty(self)?)?;
        f.sync_all()?;
        drop(f);
        fs::rename(next, path)
    }

    /// Windows that no longer exist become apps to open again, in the room they were in.
    pub fn forget_dead(&mut self, alive: impl Fn(&Hidden) -> bool, restarted: bool) {
        let (kept, gone): (Vec<_>, Vec<_>) = std::mem::take(&mut self.hidden).into_iter().partition(|h| alive(h));
        self.hidden = kept;
        if !restarted {
            return;
        }
        for h in gone {
            // Store apps share one host program, and starting that opens nothing.
            if h.exe.to_lowercase().ends_with("applicationframehost.exe") {
                continue;
            }
            if let Some(room) = self.room_mut(&h.room) {
                for f in &h.folders {
                    if !room.before.iter().any(|a| a.path.eq_ignore_ascii_case(f)) {
                        let name = Path::new(f).file_name().map_or(f.clone(), |n| n.to_string_lossy().into_owned());
                        room.before.push(LaunchApp { path: f.clone(), name });
                    }
                }
                if !h.folders.is_empty() {
                    continue;
                }
                if !room.before.iter().any(|a| a.path.eq_ignore_ascii_case(&h.exe)) {
                    room.before.push(LaunchApp { path: h.exe, name: h.app });
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hidden(room: &str, exe: &str, hwnd: isize) -> Hidden {
        Hidden { hwnd, pid: 1, started: 1, room: room.into(), exe: exe.into(), app: exe.into(), title: String::new(), main: true, folders: vec![] }
    }

    #[test]
    fn a_book_survives_being_closed_and_opened() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rooms.json");
        assert_eq!(Book::open(&path), Book::default());
        let mut b = Book { hidden: vec![hidden("game", "a.exe", 7)], own_wall: Some("w.jpg".into()), ..Book::default() };
        b.rooms[0].note = "Finish the invoice “today”".into();
        b.save(&path).unwrap();
        assert_eq!(Book::open(&path), b);
    }

    #[test]
    fn time_adds_up_by_room_and_starts_again_each_day() {
        let mut b = Book::default();
        b.tally("2026-12-27", 15);
        b.tally("2026-12-27", 15);
        b.current = "game".into();
        b.tally("2026-12-27", 15);
        assert_eq!((b.spent["work"], b.spent["game"]), (30, 15));
        b.tally("2026-12-28", 15);
        assert_eq!(b.spent.clone().into_iter().collect::<Vec<_>>(), [("game".to_string(), 15)]);
        assert_eq!((b.past["2026-12-27"]["work"], b.past["2026-12-27"]["game"]), (30, 15));
        for d in 1..=20 {
            b.tally(&format!("2027-01-{d:02}"), 15);
        }
        assert_eq!(b.past.len(), 10);
        assert!(b.past.contains_key("2027-01-19") && !b.past.contains_key("2026-12-27"));
        b.forget_time(|id| id == "work");
        assert!(b.spent.is_empty() && b.past.values().all(|d| d.is_empty()));
    }

    #[test]
    fn folders_open_again_in_place_of_file_explorer() {
        let mut b = Book::default();
        let folders = vec!["C:\\Papers".to_string(), "D:\\".into(), "c:\\papers".into()];
        b.hidden = vec![Hidden { folders, ..hidden("work", "C:\\Windows\\explorer.exe", 1) }];
        b.forget_dead(|_| false, true);
        let names: Vec<_> = b.room("work").unwrap().before.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["Papers", "D:\\"]);
    }

    #[test]
    fn a_book_from_an_older_version_gets_every_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rooms.json");
        for keys in [r#"["Ctrl+Alt+H"]"#, r#"["Ctrl+Alt+H","Ctrl+Alt+1","Ctrl+Alt+2","Ctrl+Alt+3","Ctrl+Alt+4"]"#] {
            fs::write(&path, format!(r#"{{"current":"work","rooms":[{{"id":"work"}},{{"id":"game"}}],"settings":{{"keys":{keys}}}}}"#)).unwrap();
            assert_eq!(Book::open(&path).settings.keys, ["Ctrl+Alt+H", "Ctrl+Alt+1", "Ctrl+Alt+2", "Ctrl+Alt+3", "Ctrl+Alt+4", "Ctrl+Alt+0"]);
        }
    }

    #[test]
    fn odd_or_doubled_keys_go_back_to_the_first_ones() {
        assert_eq!(tidy_keys(&[]), ["Ctrl+Alt+R", "Ctrl+Alt+1", "Ctrl+Alt+2", "Ctrl+Alt+3", "Ctrl+Alt+4", "Ctrl+Alt+0"]);
        let chosen: Vec<String> = ["Alt+Shift+F12", "Alt+Shift+F12", "Shift+A", "R", "Ctrl+H"].map(String::from).into();
        assert_eq!(tidy_keys(&chosen), ["Alt+Shift+F12", "Ctrl+Alt+1", "Ctrl+Alt+2", "Ctrl+Alt+3", "Ctrl+H", "Ctrl+Alt+0"]);
        assert_eq!(with_shift("Ctrl+Alt+2").as_deref(), Some("Ctrl+Alt+Shift+2"));
        assert_eq!(with_shift("Alt+Shift+F12"), None);
        for good in ["https://a.test/x?y=1", "HTTP://a.test"] {
            assert!(is_link(good), "{good}");
        }
        for bad in ["https://", "file:///C:/x", "ms-settings:", "javascript:1", "https://a b", "C:\\x"] {
            assert!(!is_link(bad), "{bad}");
        }
        for bad in ["", "Ctrl+", "Win+R", "Ctrl+Delete", "Ctrl+F13", "Ctrl+r"] {
            assert!(!valid_key(bad), "{bad}");
        }
    }

    #[test]
    fn a_damaged_book_is_kept_aside() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rooms.json");
        for bad in ["{", r#"{"current":"nowhere"}"#, r#"{"rooms":[]}"#] {
            fs::write(&path, bad).unwrap();
            assert_eq!(Book::open(&path), Book::default());
            assert_eq!(fs::read_to_string(dir.path().join("rooms.damaged.json")).unwrap(), bad);
        }
    }

    #[test]
    fn older_books_gain_new_settings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rooms.json");
        fs::write(&path, r#"{"current":"game","rooms":[{"id":"work","name":"Desk"},{"id":"game","name":"Game"}]}"#).unwrap();
        let b = Book::open(&path);
        assert_eq!((b.current.as_str(), b.rooms[0].name.as_str(), b.settings.walk), ("game", "Desk", true));
    }

    #[test]
    fn a_door_moves_one_place_and_stops_at_the_end() {
        let mut b = Book::default();
        b.rooms.push(Room { id: "room-1".into(), name: "Movie".into(), ..Room::default() });
        let ids = |b: &Book| b.rooms.iter().map(|r| r.id.clone()).collect::<Vec<_>>();
        assert!(b.shift_room("room-1", -1));
        assert_eq!(ids(&b), ["work", "room-1", "game"]);
        assert!(b.shift_room("room-1", -1));
        assert_eq!(ids(&b), ["room-1", "work", "game"]);
        // The first door has nowhere to go, and neither does the last.
        assert!(!b.shift_room("room-1", -1));
        assert!(!b.shift_room("game", 1));
        assert!(!b.shift_room("nowhere", 1));
        assert!(!b.shift_room("game", 0));
        assert_eq!(ids(&b), ["room-1", "work", "game"]);
        // Moving a door keeps what is in its room, and which room is open.
        b.current = "work".into();
        b.rooms[1].note = "still here".into();
        assert!(b.shift_room("work", 1));
        assert_eq!(ids(&b), ["room-1", "game", "work"]);
        assert_eq!((b.current.as_str(), b.room("work").unwrap().note.as_str()), ("work", "still here"));
    }

    #[test]
    fn a_room_is_found_by_id_or_name_in_any_case() {
        let mut b = Book::default();
        b.rooms.push(Room { id: "room-1".into(), name: "Movie".into(), ..Room::default() });
        assert_eq!(b.room_named("WORK").as_deref(), Some("work"));
        assert_eq!(b.room_named("  movie ").as_deref(), Some("room-1"));
        assert_eq!(b.room_named("room-1").as_deref(), Some("room-1"));
        assert_eq!(b.room_named("nowhere"), None);
        assert_eq!(b.room_named(""), None);
    }

    #[test]
    fn after_a_restart_lost_windows_can_be_opened_again_once_each() {
        let all = vec![hidden("game", "C:\\A.exe", 1), hidden("game", "c:\\a.EXE", 2), hidden("work", "B.exe", 3), hidden("work", "C:\\Windows\\ApplicationFrameHost.exe", 4)];
        let mut b = Book { hidden: all.clone(), ..Book::default() };
        b.forget_dead(|h| h.hwnd == 3, true);
        assert_eq!(b.hidden, vec![all[2].clone()]);
        assert_eq!(b.room("game").unwrap().before.len(), 1);
        assert!(b.room("work").unwrap().before.is_empty());
        // Closing a window by hand is not a restart, so it isn't offered again.
        let mut b = Book { hidden: all, ..Book::default() };
        b.forget_dead(|_| false, false);
        assert!(b.hidden.is_empty() && b.rooms.iter().all(|r| r.before.is_empty()));
    }
}
