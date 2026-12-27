//! Knowing a game when it comes to the front. Stores keep their games in folders of their own, so the path is enough.
use std::{fs, path::{Path, PathBuf}};

/// Where the big stores put games, as parts of a path.
const SHELVES: [&str; 7] = ["\\steamapps\\common\\", "\\xboxgames\\", "\\gog games\\", "\\gog galaxy\\games\\", "\\riot games\\", "\\ea games\\", "\\ubisoft game launcher\\games\\"];
/// Things on those shelves that aren't games. Some run all day, and would hold the door open.
const NOT_GAMES: [&str; 14] = ["wallpaper_engine", "steamvr", "steamworks shared", "soundpad", "lossless scaling", "blender", "obs studio", "krita", "aseprite", "rpg maker", "riot client", "gamesave", "easyanticheat", "crashreport"];

/// Folders of the games installed by Epic, from the notes its launcher keeps.
pub fn epic_folders(notes: &Path) -> Vec<String> {
    let Ok(list) = fs::read_dir(notes) else { return vec![] };
    list.flatten()
        .filter(|f| f.path().extension().is_some_and(|e| e == "item"))
        .filter_map(|f| serde_json::from_slice::<serde_json::Value>(&fs::read(f.path()).ok()?).ok())
        .filter(|v| v["AppCategories"].as_array().is_none_or(|c| c.iter().any(|x| x == "games")))
        .filter_map(|v| Some(v["InstallLocation"].as_str()?.replace('/', "\\").trim_end_matches('\\').to_lowercase()))
        .filter(|p| p.len() > 3)
        .collect()
}
pub fn epic_notes() -> PathBuf {
    PathBuf::from(std::env::var_os("ProgramData").unwrap_or_else(|| "C:\\ProgramData".into())).join("Epic\\EpicGamesLauncher\\Data\\Manifests")
}

pub fn is_game(exe: &str, epic: &[String]) -> bool {
    let p = exe.replace('/', "\\").to_lowercase();
    if NOT_GAMES.iter().any(|n| p.contains(n)) {
        return false;
    }
    SHELVES.iter().any(|s| p.contains(s)) || epic.iter().any(|f| p.strip_prefix(f.as_str()).is_some_and(|rest| rest.starts_with('\\')))
}
/// The folder a program lives in, which a game's own launcher and helpers share.
pub fn folder(exe: &str) -> String {
    let p = exe.to_lowercase();
    p.rsplit_once('\\').map(|(f, _)| format!("{f}\\")).unwrap_or(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_games_from_everything_else() {
        let epic = vec!["d:\\epic\\fortnite".to_string()];
        for game in ["C:\\Program Files (x86)\\Steam\\steamapps\\common\\Hades\\Hades.exe", "E:\\SteamLibrary\\steamapps\\common\\ELDEN RING\\Game\\eldenring.exe", "C:\\XboxGames\\Forza\\Content\\forza.exe", "D:\\Epic\\Fortnite\\FortniteGame\\Client.exe", "C:\\Riot Games\\VALORANT\\live\\VALORANT.exe"] {
            assert!(is_game(game, &epic), "{game}");
        }
        for other in ["C:\\Program Files (x86)\\Steam\\steam.exe", "C:\\Program Files (x86)\\Steam\\steamapps\\common\\wallpaper_engine\\wallpaper64.exe", "C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\EpicGamesLauncher.exe", "D:\\Epic\\FortniteNotes\\notes.exe", "C:\\Riot Games\\Riot Client\\RiotClientServices.exe", "C:\\Windows\\explorer.exe", ""] {
            assert!(!is_game(other, &epic), "{other}");
        }
    }
    #[test]
    fn reads_what_epic_installed() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("a.item"), r#"{"InstallLocation":"D:/Epic/Alan Wake/","AppCategories":["public","games"]}"#).unwrap();
        fs::write(d.path().join("b.item"), r#"{"InstallLocation":"D:\\Epic\\Tool","AppCategories":["software"]}"#).unwrap();
        fs::write(d.path().join("c.item"), "not json").unwrap();
        assert_eq!(epic_folders(d.path()), ["d:\\epic\\alan wake"]);
        assert!(epic_folders(Path::new("Z:\\nowhere")).is_empty());
    }
}
