//! What a room is, and what is written down about it. Field names match src/lib/types.ts.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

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
}
impl Default for Room {
    fn default() -> Self {
        Room { id: String::new(), name: String::new(), light: "daybreak".into(), wall: "keep".into(), picture: None, volume: None, output: None, opens: vec![], note: String::new(), before: vec![], games: false, calls: vec![] }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub walk: bool,
    pub hush: bool,
    pub autostart: bool,
    pub everywhere: Vec<LaunchApp>,
}
impl Default for Settings {
    fn default() -> Self {
        Settings { walk: true, hush: true, autostart: false, everywhere: vec![] }
    }
}

/// Everything on disk. `hidden` is written before any window is touched, so nothing can be lost by a crash.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    pub current: String,
    pub rooms: Vec<Room>,
    pub settings: Settings,
    pub hidden: Vec<Hidden>,
    /// Apps this program muted, by path, so only those are unmuted again.
    pub hushed: Vec<String>,
    /// A copy of the user's own wallpaper, from before a room changed it.
    pub own_wall: Option<String>,
    /// Windows is shutting down: everything is on screen, but the rooms are still written down for next time.
    pub resting: bool,
}
impl Default for Book {
    fn default() -> Self {
        let room = |id: &str, name: &str, light: &str| Room { id: id.into(), name: name.into(), light: light.into(), ..Room::default() };
        Book { current: "work".into(), rooms: vec![room("work", "Work", "daybreak"), room("game", "Game", "ember")], settings: Settings::default(), hidden: vec![], hushed: vec![], own_wall: None, resting: false }
    }
}

pub const MAX_ROOMS: usize = 4;
impl Book {
    pub fn room(&self, id: &str) -> Option<&Room> {
        self.rooms.iter().find(|r| r.id == id)
    }
    pub fn room_mut(&mut self, id: &str) -> Option<&mut Room> {
        self.rooms.iter_mut().find(|r| r.id == id)
    }

    /// Reads the book. One that can't be read is set aside, never overwritten.
    pub fn open(path: &Path) -> Book {
        let Ok(text) = fs::read_to_string(path) else { return Book::default() };
        match serde_json::from_str::<Book>(&text) {
            Ok(b) if (2..=MAX_ROOMS).contains(&b.rooms.len()) && b.room(&b.current).is_some() => b,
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
        Hidden { hwnd, pid: 1, started: 1, room: room.into(), exe: exe.into(), app: exe.into(), title: String::new(), main: true }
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
