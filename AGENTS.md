# For AI coding agents

Rooms is a Windows app that gives each part of your day its own room. Walking into another room hides one set of windows and shows the other. The Rust side (Tauri 2) moves windows. The page (React, TypeScript, WebGL) draws the hallway.

This file is for agents. People should start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Rules you must not break

1. **Never close, kill or move someone's window.** Rooms only hides and shows windows.
2. **Write it down first.** Anything that must be put back (hidden windows, wallpaper, mutes, light or dark mode, pointer acceleration) is saved to `rooms.json` before it is touched. A crash at any moment must lose nothing. Follow `enter` and `dress` in `src-tauri/src/core.rs`.
3. **Nothing leaves the computer.** No accounts, tracking or network requests.
4. **Don't trust a restored copy.** `src-tauri/src/backup.rs` checks everything in the file, because rooms can open programs. A new field needs a check there too.
5. **Old settings must keep working.** Add new fields with a default, and never assume a saved list is as long as today's.

## Don't run these on someone's computer

They hide, show and click real windows. CI runs them on a machine nobody is using.

- `npm run app`, or `rooms.exe`, unless the person asks for it
- `scripts/app-test.mjs`
- `cargo test` with `ROOMS_DESKTOP_TESTS` set. Without it, those tests skip themselves.

Never set `CI` or `ROOMS_DESKTOP_TESTS` to get around this.

## Check your work

These are safe anywhere. Run them in this order, because later ones need the build:

```
npm ci
npx prettier --check .
npm run build
npm test
npm run test:e2e
cd src-tauri && cargo test --locked
```

- `npm run test:e2e` needs a browser: run `npx playwright install chromium` once, or set `E2E_CHANNEL=msedge` to use Edge.
- The Rust side only builds on Windows. If you can't build it, say so in the pull request.
- `npm run dev` shows the hallway in a browser with a made-up desk. Add `?more=2`, `?time` or `?many` to the address to see other states.

## Where things are

| | |
|---|---|
| `src-tauri/src/core.rs` | Moving between rooms, and putting everything back |
| `src-tauri/src/model.rs` | What is saved, and reading older versions of it |
| `src-tauri/src/desk.rs` | Finding, hiding and showing windows, and their icons |
| `src-tauri/src/lib.rs` | The app itself: commands, keys, tray menu, opening the hallway |
| `src-tauri/src/{wall,look,pointer,sound,games}.rs` | Wallpaper, light or dark mode, the pointer, sound, spotting games |
| `src/App.tsx` | The hallway |
| `src/ui/` | Panels, the Find box, the week, shared controls |
| `src/scene/` | The light and the doors, drawn with WebGL |
| `src/lib/api.ts` | Everything the page can ask of the Rust side |
| `src/lib/preview.ts` | The same answers for the browser, with a made-up desk |

A new command usually touches four places: a function in `core.rs`, a command in `lib.rs` (also listed in `generate_handler!`), `api.ts` and `preview.ts`. Names in `types.ts` must match `model.rs`.

## Style

- Read [DESIGN.md](DESIGN.md) before you change how something looks or what it says. Colours and sizes come from the top of `src/styles.css`.
- Words on screen are plain and short: rooms, doors, notes, "put away", "bring back". Never "workspace", "profile" or "session".
- Everything works from the keyboard, in light and dark, and passes the accessibility tests.
- Comments say why, not what. Don't reformat Rust files with `cargo fmt`: they use longer lines than it allows.
- Don't add a dependency when a few lines will do.

## Pull requests

- Do one thing. Take one [issue](https://github.com/Sanjays2402/Rooms/issues), and check nobody else is already on it.
- Add a test that fails without your change.
- Add a line under `## Unreleased` in `CHANGELOG.md` when people will notice the change. Don't change the version number.
- Say what you ran and what you couldn't. Never claim a check passed if you didn't run it, or that you tried something on a real PC if you didn't.
- Add pictures if it looks different.
