//! A copy of your rooms that can be kept or taken to another computer. A file from elsewhere is read with care,
//! because rooms can open programs.
use crate::model::*;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct Backup {
    pub version: u32,
    pub rooms: Vec<Room>,
    #[serde(default)]
    pub settings: Settings,
}

const LIGHTS: [&str; 6] = ["daybreak", "ember", "reef", "moss", "rose", "moon"];

/// A file on one of this computer's own drives. Network paths are refused: merely looking at one can send a sign-in.
fn local(path: &str) -> bool {
    let b = path.as_bytes();
    b.len() > 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/')
}
fn apps(list: &mut Vec<LaunchApp>) {
    list.retain(|a| {
        let p = a.path.to_lowercase();
        local(&p) && (p.ends_with(".exe") || p.ends_with(".lnk"))
    });
    list.truncate(20);
}
fn short(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

pub fn write(rooms: &[Room], settings: &Settings) -> String {
    let rooms = rooms.iter().map(|r| Room { before: vec![], ..r.clone() }).collect();
    serde_json::to_string_pretty(&Backup { version: 1, rooms, settings: settings.clone() }).unwrap_or_default()
}

pub fn read(text: &str) -> Result<Backup, String> {
    let not_ours = || "That file isn’t a copy of your rooms.".to_string();
    let mut b: Backup = serde_json::from_str(text).map_err(|_| not_ours())?;
    if b.version != 1 {
        return Err("That copy was made by a newer Rooms. Update this one first.".into());
    }
    if !(2..=MAX_ROOMS).contains(&b.rooms.len()) {
        return Err(not_ours());
    }
    let mut seen = std::collections::HashSet::new();
    for r in &mut b.rooms {
        // The id becomes part of a file name.
        let plain = !r.id.is_empty() && r.id.len() <= 32 && r.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
        if !plain || !seen.insert(r.id.clone()) {
            return Err(not_ours());
        }
        r.name = short(r.name.trim(), 24);
        if r.name.is_empty() {
            r.name = "Room".into();
        }
        if !LIGHTS.contains(&r.light.as_str()) {
            r.light = "daybreak".into();
        }
        if !["keep", "light", "picture"].contains(&r.wall.as_str()) {
            r.wall = "keep".into();
        }
        if !["keep", "light", "dark"].contains(&r.look.as_str()) {
            r.look = "keep".into();
        }
        r.picture = r.picture.take().filter(|p| local(p));
        r.volume = r.volume.map(|v| v.min(100));
        r.note = short(&r.note, 160);
        r.before.clear();
        apps(&mut r.opens);
        apps(&mut r.calls);
    }
    apps(&mut b.settings.everywhere);
    b.settings.keys = tidy_keys(&b.settings.keys);
    Ok(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_reads_back_the_same_rooms() {
        let mut b = Book::default();
        b.rooms[0].note = "Invoice".into();
        b.rooms[1].opens = vec![LaunchApp { path: "C:\\Games\\a.exe".into(), name: "A".into() }];
        b.rooms[1].before = vec![LaunchApp { path: "C:\\b.exe".into(), name: "B".into() }];
        let back = read(&write(&b.rooms, &b.settings)).unwrap();
        assert_eq!(back.rooms[0], b.rooms[0]);
        assert_eq!(back.rooms[1], Room { before: vec![], ..b.rooms[1].clone() });
        assert_eq!(back.settings, b.settings);
    }

    #[test]
    fn a_strange_copy_cannot_reach_outside() {
        let text = r#"{"version":1,"rooms":[
            {"id":"a","name":"  ","light":"laser","volume":250,"picture":"\\\\server\\x.jpg",
             "opens":[{"path":"\\\\server\\evil.exe","name":"e"},{"path":"https://x.test/a.exe","name":"u"},{"path":"C:\\s.bat","name":"s"},{"path":"C:\\ok.exe","name":"ok"}]},
            {"id":"b","name":"B"}]}"#;
        let r = &read(text).unwrap().rooms[0];
        assert_eq!((r.name.as_str(), r.light.as_str(), r.volume, r.picture.as_deref()), ("Room", "daybreak", Some(100), None));
        assert_eq!(r.opens.len(), 1);
        for bad in ["{", r#"{"version":1,"rooms":[]}"#, r#"{"version":1,"rooms":[{"id":"..\\x"},{"id":"b"}]}"#, r#"{"version":1,"rooms":[{"id":"a"},{"id":"a"}]}"#, r#"{"version":9,"rooms":[{"id":"a"},{"id":"b"}]}"#] {
            assert!(read(bad).is_err(), "{bad}");
        }
    }
}
