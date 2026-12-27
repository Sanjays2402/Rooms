# Rooms

Leave a room and come back to it exactly as it was.

Your PC gets two rooms, Work and Game. Press **Ctrl+Alt+R** to step into the hallway and choose a door. The windows you were using are put away, and the other room's windows are back where you left them, with that room's wallpaper, sound and light. Leave yourself a note, and it's on the door when you return.

## Using it

| Keys | |
|---|---|
| Ctrl+Alt+R | Step into the hall |
| Ctrl+Alt+1, Ctrl+Alt+2 | Go straight to Work or Game |
| Esc | Back to where you were |

- **Arrange It** sets a room's light, wallpaper, volume, sound device, and the apps that open with it.
- **Settings** has apps that stay in every room, and **Bring Everything Back**.

## Your windows are safe

Rooms hides windows. It never closes or moves them. Before it touches one, it writes down which windows it is about to hide. If Rooms crashes or is killed, a second small process brings every window back. If that is gone too, they come back the next time Rooms starts. When Windows shuts down, everything is shown first, so apps can ask about unsaved work.

## Limits

- Apps running as administrator can't be put away. Rooms tells you which ones stayed.
- After a restart, a room's apps open again, but not always at the same document.
- Notifications aren't silenced. Windows gives other programs no supported way to do that.
- Keyboard lights aren't controlled yet.
- Windows only.

## Building it

Needs Node.js 24, Rust and the Visual Studio C++ Build Tools.

```
npm install
npm run dev         # the hallway in a browser, with a made-up desk
npm run app         # the real thing
npm run app:build   # an installer
```

`npm test` and `npm run test:e2e` are safe to run anywhere. The tests in `src-tauri/tests` and `scripts/app-test.mjs` move real windows, so they only run in CI.

See [DESIGN.md](DESIGN.md) for how it should look and sound.
