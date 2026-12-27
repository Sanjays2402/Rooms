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

## Releasing

1. Write what changed under `## Unreleased` in `CHANGELOG.md`, then move it under the new version with today's date.
2. Set that version in `package.json` (the installer takes its version from there), commit and push `main`.
3. Tag and push: `git tag -a v0.2.0 -m "Rooms 0.2.0"` then `git push origin v0.2.0`.
4. The **Release** workflow builds the installer and opens a **draft** release with it and its checksum. Nobody but people with access to the repository can see a draft. Download it, install it and walk between a few rooms.
5. When it is right, publish the release on GitHub (`gh release edit v0.2.0 --draft=false`), or from the Release workflow page (`gh workflow run release.yml -f tag=v0.2.0`) to rebuild a draft.

## How windows are kept safe

Before Rooms touches a window, it writes down which ones it is about to hide (`src-tauri/src/core.rs`). A second small process waits for the first to end. If windows are still hidden then, it brings them back. If that process is gone too, they come back the next time Rooms starts. When Windows shuts down, everything is shown first, so apps can ask about unsaved work.

[DESIGN.md](../DESIGN.md) says how it should look and sound.
