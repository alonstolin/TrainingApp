/**
 * Functions `npm run test:all` does not expect any test to run, and why.
 * `line` is part of the source line the function starts on. An entry whose
 * function is tested, or gone, fails the run too, so the list cannot go stale.
 */

const placeholder = 'Stands in until the sheet it closes exists; replaced before anything can call it.';
const failure = 'Only runs when the browser fails to read or write its own storage.';
const unused = 'Nothing calls it.';

export const UNREACHED = [
  { file: 'src/router.js', line: 'export const back =', why: unused },
  { file: 'src/core/dates.js', line: 'export function formatMinutes(', why: unused },
  { file: 'src/data/store.js', line: 'export function lastTime(', why: unused },
  { file: 'src/data/store.js', line: 'export function historyFor(', why: unused },
  { file: 'src/data/store.js', line: 'export function updateCustomExercise(', why: unused },
  { file: 'src/program/exercises.js', line: 'export function getCustomExercises(', why: unused },
  { file: 'src/ui/dom.js', line: 'export const $ =', why: unused },
  { file: 'src/ui/dom.js', line: 'export const $$ =', why: unused },
  { file: 'src/ui/map.js', line: 'invalidate() {', why: unused },
  { file: 'src/ui/stepper.js', line: 'root.getValue = () => value;', why: unused },
  { file: 'src/ui/timer.js', line: 'root.reset = () => {', why: unused },
  { file: 'src/ui/screens/session.js', line: 'wrapped.stop = () =>', why: unused },
  { file: 'src/ui/chrome.js', line: 'return () => {', why: 'Would stop measuring the bottom bars; the app measures until it closes.' },

  { file: 'src/ui/machines.js', line: 'let close = () => {};', why: placeholder },
  { file: 'src/ui/screens/calendar.js', line: 'let close = () => {};', why: placeholder },
  { file: 'src/ui/screens/plan-today.js', line: 'let close = () => {};', why: placeholder },
  { file: 'src/ui/screens/session.js', line: 'let close = () => {};', why: placeholder },
  { file: 'src/ui/screens/today.js', line: 'let close = () => {};', why: placeholder },
  { file: 'src/ui/toast.js', line: 'if (!h) return () => {};', why: 'For a page without a toast area, which index.html always has.' },
  { file: 'src/ui/chart.js', line: 'formatValue = (v) => String(v), caption', why: 'A default; the one bar chart formats its own values.' },
  { file: 'src/ui/screens/session.js', line: 'header(session, () => {})', why: 'A finished session has no Finish button to press.' },

  { file: 'src/core/schedule.js', line: 'const rank = (c) =>', why: 'Orders two required sessions on one day; the weekly template has at most one.' },
  { file: 'src/core/schedule.js', line: 'required.sort((a, b) => rank(a)', why: 'As above.' },
  { file: 'src/ui/screens/today.js', line: "display: 'block', width: '100%', textAlign: 'left'", why: 'As above: the "Also today" cards.' },
  { file: 'src/ui/todayparts.js', line: '...s.entries.map((e) =>', why: 'A core-only card; core is optional in the template and optional sessions are list rows.' },
  { file: 'src/core/plans.js', line: 'const best = (row) =>', why: 'Its last fallback, for a history row with no finished set, which the index never holds.' },

  { file: 'src/data/backup.js', line: 'r.onerror = () => reject(', why: failure },
  { file: 'src/data/db.js', line: 'req.onerror = () => reject(', why: failure },
  { file: 'src/data/db.js', line: 'req.onblocked = () => reject(', why: failure },
  { file: 'src/data/db.js', line: 't.onerror = () => reject(', why: failure },
  { file: 'src/data/db.js', line: 't.onabort = () => reject(', why: failure },
  { file: 'src/data/db.js', line: 'db.onversionchange = () => db.close()', why: 'Only when a second tab upgrades the database.' },
  { file: 'src/data/store.js', line: '.catch(() => [])', why: failure },
  { file: 'src/data/store.js', line: "persist failed', e)", why: failure },
  { file: 'src/data/store.js', line: "delete failed', e)", why: failure },
  { file: 'src/main.js', line: 'store.flush().catch(() => {})', why: failure },
  { file: 'src/ui/screens/session.js', line: 'store.flush().catch(() => {})', why: failure },
  { file: 'src/ui/timer.js', line: 'lock?.release?.().catch(() => {})', why: 'Only when the phone refuses to let the screen sleep again.' },
];
