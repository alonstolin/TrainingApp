---
paths:
  - "src/ui/**"
  - "src/main.js"
  - "src/router.js"
  - "**/*.css"
  - "index.html"
---
# Screens

- Input is steppers and chips; the keyboard never opens by itself. Never snap a typed number to the stepper's grid: that once logged 6.25 as 7.5.
- Sheets live outside `#app` and don't nest. A handler that navigates closes the sheet first, or its backdrop swallows every later tap. A stepper inside a sheet needs `allowKeypad: false`, or its keypad replaces the sheet.
- A screen exports `mount(root, params)` and returns `{ unmount }`. Register what the router can't see (GPS, wake lock) with `ctx.onTeardown`.
- Space at the bottom comes from `--bottom-chrome` and `--actionbar-h`, which `ui/chrome.js` measures. Never use a constant.
- Keep the `[hidden]` reset in base.css and the `minmax(0, 1fr)` tracks on `.stack`: without them hidden elements show, and one long line widens the page past the screen.
- Charts have one y-axis and one kind of thing per line: heavy and volume days, easy and long runs, and two gyms are each separate.
- Screens reach Leaflet only through `ui/map.js`, which loads it when a map is shown and copes with containers that aren't on the page yet.
