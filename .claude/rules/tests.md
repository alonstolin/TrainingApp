---
paths:
  - "tests/**"
  - "tools/test-all.mjs"
  - "tools/functions.mjs"
  - "playwright.config.js"
---
# Tests

- End-to-end specs import `test` from `./_test.js`, not from Playwright: it fails a test on any page error, console error or failed request.
- `tests/unreached.mjs` lists the functions no test can run, each with its reason. A new entry is a last resort.
- Today shows the real weekday. Use `fixDay`, `startLift` and `acceptBodyweight` from `_helpers.js`, and never assume the main button starts a lift.
- Emulated touch in WebKit gives `page.mouse` no events. Dispatch `PointerEvent`s, as `sheet.spec.js` does; drive the route planner through `window.__planner`; block the map tile hosts.
- GPS fixes need plausible times: 9 m apart in 20 ms counts as teleporting and is dropped. Simulated GPS error must be autocorrelated, since white noise flatters any filter.
