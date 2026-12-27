---
paths:
  - "src/data/**"
  - "src/main.js"
  - "src/core/updates.js"
  - "sw.js"
  - "tools/gen-sw-manifest.mjs"
---
# Storage, offline and updates

- There is no server. Everything is in IndexedDB, loaded into memory at launch, and backup is a JSON file. A new store must also go into the backup and its import.
- Writes go through one chain, so `await flush()` waits for all of them. `pagehide` is the only closing event iOS sends reliably, and the page is gone right after it.
- Register the service worker with `updateViaCache: 'none'`, because GitHub Pages caches `sw.js` for ten minutes.
- `registerSW()` must check `reg.waiting` at launch as well as listen for `updatefound`. A worker that already installed never fires that event again, and the app once got stuck on an old build.
- Updates apply at launch and ask only during a workout.
- Map tiles from OpenStreetMap are the only requests to another site. Their cache is separate and survives app updates.
