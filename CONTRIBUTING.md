# Helping with Rooms

Thank you for wanting to help. Trying Rooms and saying what went wrong is worth as much as code.

## Tell us about a problem

Open an [issue](https://github.com/Sanjays2402/Rooms/issues) with:

- your version of Rooms and Windows
- what you did, what you expected, and what happened
- the name of the app, if a window stayed behind or came back wrong

Hide anything private in screenshots. Window titles can say a lot. For a security problem, see [SECURITY.md](SECURITY.md) instead.

## Suggest something

Look at the [roadmap](ROADMAP.md) first, then open an issue about what you were trying to do. The problem is more useful than the solution.

## Change something

For anything bigger than a small fix, open an issue first, so nobody's work is wasted.

1. [Working on Rooms](docs/DEVELOPMENT.md) explains how to set it up and run it.
2. Read [DESIGN.md](DESIGN.md) if you change how it looks or what it says.
3. Before you send it, run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:e2e`, and in `src-tauri`, `cargo test`. They're safe to run while you work.
4. Open a pull request that does one thing, and say how you checked it.

The tests that move real windows run on GitHub, not on your computer.

## Rules that don't bend

- **Nothing is ever closed.** Rooms only hides windows.
- **Write it down first.** Anything Rooms changes and must put back is saved to disk before it is touched, so a crash can't lose it.
- **Nothing leaves the computer.** No accounts and no tracking.

By contributing, you agree that your work is shared under the [MIT License](LICENSE). Please also read the [code of conduct](CODE_OF_CONDUCT.md).
