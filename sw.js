/* eslint-env serviceworker */
/**
 * Service worker.
 *
 * The app has no backend, so the strategy is simply: precache everything, serve
 * cache-first, never require the network. Once installed it works in a basement
 * gym with no signal, permanently.
 *
 * The two lines below marked GENERATED are rewritten by tools/gen-sw-manifest.mjs.
 * Forgetting to add a new file to the precache list is the #1 way this app breaks
 * offline, so that list is generated rather than hand-maintained, and CI fails if
 * it drifts (`npm run check:sw`).
 */

// <<<GENERATED-VERSION-START>>>
const VERSION = '2027.01.01-7677d83c';
// <<<GENERATED-VERSION-END>>>

const CACHE = `training-${VERSION}`;

// Map tiles are the one cross-origin thing the app fetches. They are cached
// at runtime (cache-first — a tile does not change) in their own bucket that
// survives app updates, trimmed FIFO so a summer of routes cannot fill the
// phone. Everything else cross-origin is left to the browser.
const TILE_CACHE = 'training-tiles-v1';
const TILE_HOSTS = ['tile.openstreetmap.org'];
const TILE_LIMIT = 600;
const isTileHost = (host) => TILE_HOSTS.some((h) => host === h || host.endsWith('.' + h));

async function trimTiles() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  // Cache API keys come back in insertion order; drop the oldest.
  const excess = keys.length - TILE_LIMIT;
  for (let i = 0; i < excess; i++) await cache.delete(keys[i]);
}

async function tileResponse(req) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    cache.put(req, res.clone()).then(trimTiles).catch(() => {});
  }
  return res;
}

// <<<PRECACHE-START>>>
const PRECACHE = [
  './',
  './assets/fonts/jersey-10.woff2',
  './assets/icons/apple-touch-icon-180.png',
  './assets/icons/favicon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512-maskable.png',
  './assets/icons/icon-512.png',
  './index.html',
  './manifest.webmanifest',
  './src/core/attendance.js',
  './src/core/calendar.js',
  './src/core/dates.js',
  './src/core/geo.js',
  './src/core/ids.js',
  './src/core/plans.js',
  './src/core/prescribe.js',
  './src/core/progression.js',
  './src/core/ranks.js',
  './src/core/routes.js',
  './src/core/running.js',
  './src/core/schedule.js',
  './src/core/schema.js',
  './src/core/stats.js',
  './src/core/updates.js',
  './src/data/backup.js',
  './src/data/db.js',
  './src/data/store.js',
  './src/main.js',
  './src/program/exercises.js',
  './src/program/index.js',
  './src/program/program.v1.js',
  './src/program/program.v3.js',
  './src/program/running.js',
  './src/router.js',
  './src/ui/arcade.js',
  './src/ui/chart.js',
  './src/ui/chrome.js',
  './src/ui/dom.js',
  './src/ui/machines.js',
  './src/ui/map.js',
  './src/ui/photo.js',
  './src/ui/planentry.js',
  './src/ui/planprogress.js',
  './src/ui/runtracker.js',
  './src/ui/screens/calendar.js',
  './src/ui/screens/exercise.js',
  './src/ui/screens/history.js',
  './src/ui/screens/machines.js',
  './src/ui/screens/plan-today.js',
  './src/ui/screens/programs.js',
  './src/ui/screens/progress.js',
  './src/ui/screens/rankguide.js',
  './src/ui/screens/ranks.js',
  './src/ui/screens/routes.js',
  './src/ui/screens/running.js',
  './src/ui/screens/session.js',
  './src/ui/screens/settings.js',
  './src/ui/screens/today.js',
  './src/ui/sheet.js',
  './src/ui/sprites.js',
  './src/ui/stepper.js',
  './src/ui/timer.js',
  './src/ui/toast.js',
  './src/ui/todayparts.js',
  './src/version.js',
  './styles/arcade.css',
  './styles/base.css',
  './styles/components.css',
  './styles/tokens.css',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/leaflet.js',
];
// <<<PRECACHE-END>>>

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // Deliberately NOT cache.addAll(). GitHub Pages serves assets with
      // Cache-Control: max-age=600, so a plain addAll immediately after a deploy
      // can precache the PREVIOUS version of a file straight from the HTTP cache.
      // Forcing {cache:'reload'} and putting under a clean key avoids that.
      await Promise.all(
        PRECACHE.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: 'reload' }));
            if (res.ok) await cache.put(url, res);
          } catch {
            // One unreachable asset must not abort the whole install.
          }
        }),
      );
      // No skipWaiting() here — the new worker waits until the user opts in, so
      // an update can never swap the app out from under an in-progress workout.
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== CACHE && n !== TILE_CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'VERSION') {
    event.ports[0]?.postMessage({ version: VERSION });
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    if (isTileHost(url.hostname)) event.respondWith(tileResponse(req));
    return;
  }

  // Hash routing means every route resolves to the one document, so navigations
  // always serve cached index.html. Deep links and offline nav never 404.
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cached = await caches.match('./index.html', { ignoreSearch: true });
        if (cached) return cached;
        try {
          return await fetch(req);
        } catch {
          return new Response('<h1>Offline</h1><p>Open the app once online to install it.</p>', {
            headers: { 'Content-Type': 'text/html' },
            status: 503,
          });
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(req, { ignoreSearch: false });
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') {
          const cache = await caches.open(CACHE);
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        const fallback = await caches.match(req, { ignoreSearch: true });
        if (fallback) return fallback;
        throw err;
      }
    })(),
  );
});
