# Training

A single-user, offline iPhone app (PWA) in plain JavaScript modules with no build step: structured programs beside a beginner running season. README.md explains the program and why the app works the way it does. Rules for each part of the code are in `.claude/rules/` and load when you open a matching file.

## Commands

```bash
npm run test:all    # every check, a few minutes; exits 1 if anything fails, or if a function in src/ is run by no test
npm test            # unit tests only, seconds
node --test tests/unit/schedule.test.mjs     # one unit file
npx playwright test tests/e2e/sheet.spec.js  # one end-to-end file; -g "name" for one test
npm run serve       # http://localhost:4173/TrainingApp/
npm run build:sw    # after changing any served file, before committing it
```

The end-to-end tests use WebKit, like the iPhone. Where it isn't installed, put `CHROMIUM_PATH=/path/to/chromium` in front.

While working, run only the tests a change touches. After each change:

1. Run `npm run test:all`.
2. Run `/code-review`, fix what it finds, and run it again until it finds nothing real.
3. Run `/verify`. Claude can't start this one, so ask the athlete to type it, and don't merge until it passes.

## Tests are locked

`.claude/settings.json` blocks edits to `tests/`. When a test fails, fix the app. When the app is meant to change and a test no longer fits, or new code needs a test, say which test and what it should say, and let the athlete unlock it. Don't write to `tests/` through a script instead.

## Rules

- The repo and the live site are public. The programs are bought, and the training data is private: never commit a program file, PDF, gym photo, backup or report. Add files to git by name. Tests use the invented `tests/fixtures/mini-pack.mjs`.
- Merging to `main` publishes the app. About a minute later, run `npm run verify:live`.
- `sw.js` lists every file the app needs offline. A missing one is a blank screen, which is why `build:sw` generates it.
- No runtime dependencies beyond the vendored Leaflet.
- `src/core/` never touches the DOM and never imports from `src/ui/` or `src/data/`, so Node can test it.
- Changing what a program prescribes needs the athlete's approval first.
- Decisions about training or how a session is judged go in `coach/DECISIONS.md`; decisions about how the app is built go in `docs/adr/`.
- Issues are GitHub Issues: `docs/agents/issue-tracker.md`. Domain docs: `docs/agents/domain.md`.
