## What changes, and why

<!-- One thing at a time, please. If it settles an issue, write: Closes #123 -->

## How you checked it

<!-- What you ran, and what you couldn't. If you tried it on a real PC, say which version of Windows. -->

- [ ] `npx prettier --check .`, `npm run build`, `npm test` and `npm run test:e2e` pass
- [ ] `cargo test` in `src-tauri` passes, if the Rust side changed
- [ ] There's a test that fails without this change, or a reason why not
- [ ] `CHANGELOG.md` has a line under `## Unreleased`, if people will notice

## Pictures

<!-- Before and after, if it looks different. By day and by night. -->

## The rules that don't bend

- [ ] It never closes a window
- [ ] Anything it must put back is saved before it is changed
- [ ] It sends nothing off the computer

<!-- Used an AI tool? That's fine. Say which one, and check its work before you send it. -->
