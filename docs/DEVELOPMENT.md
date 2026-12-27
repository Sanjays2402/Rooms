# Working on Rooms

Needs Node.js 24, Rust and the Visual Studio C++ Build Tools.

```
npm install
npm run dev         # the hallway in a browser, with a made-up desk
npm run app         # the real thing
npm run app:build   # an installer
npm run pictures    # retakes the pictures in the README, after npm run build
```

`npm test` and `npm run test:e2e` are safe to run anywhere. The tests in `src-tauri/tests` and `scripts/app-test.mjs` move real windows, so they only run in CI.

## How windows are kept safe

Before Rooms touches a window, it writes down which ones it is about to hide (`src-tauri/src/core.rs`). A second small process waits for the first to end. If windows are still hidden then, it brings them back. If that process is gone too, they come back the next time Rooms starts. When Windows shuts down, everything is shown first, so apps can ask about unsaved work.

[DESIGN.md](../DESIGN.md) says how it should look and sound.
