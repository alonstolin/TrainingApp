/**
 * Schema version, validation and migrations. DOM-free, pure.
 *
 * The export format is the only contract that has to survive forever — it is the
 * user's sole backup and the only path data has off the device. Validation is
 * deliberately permissive about unknown fields (forward compatibility) and strict
 * about the handful of fields the app cannot function without.
 */

import { validateRoute } from './routes.js';
import { validatePack } from './plans.js';

export const SCHEMA_VERSION = 3;
export const BACKUP_FORMAT = 'trainingapp-backup';

export const DEFAULT_META = {
  /** exerciseId → weight increment, for gyms whose stacks are not 2.5kg. */
  increments: {},
  schemaVersion: SCHEMA_VERSION,
  startDate: null,
  bodyweightKg: null,
  /** [{ date, kg }] — every bodyweight entered, for the drift flag and the review. */
  bodyweightLog: [],
  unit: 'kg',
  programId: 'strength-hypertrophy-10k',
  programVersion: 3,
  lastExportAt: null,
  sessionsSinceExport: 0,
  onboarded: false,
  /** true | false | null (not yet asked). The one novice-runner injury predictor found in every cohort. */
  priorLowerLimbInjury: null,
  /** One-time v3 entry marker; see mesoState() in core/schedule.js. */
  v3StartedAt: null,
  /** [{ id, name }] and the one picked last, so the Today card can preselect it. */
  gyms: [],
  lastGymId: null,
  /** gymId → { exerciseId → substitute exerciseId } — "always at this gym". */
  substitutions: {},
  /** Exercises the athlete added himself, by id. See program/exercises.js. */
  customExercises: {},
  /**
   * Structured programs (core/plans.js). One entry per time through a program:
   * { id, programId, startedAt, days:[weekday], swaps:{ gymId|'any' → { slotKey → exerciseId } } }
   */
  programLogs: [],
  /** The log Today serves. null → the original program. */
  activeLogId: null,
  /**
   * The running season (core/running.js): { id, startedAt, entry:'base'|'walk',
   * days:{ skill, long }, dayChanges?:[{ until, days }] }. null → the old 10K plan.
   */
  runSeason: null,
  /** Lift key (core/ranks.js) → { weightKg, reps, increment }: what the athlete is chasing. */
  strengthGoals: {},
};

/** Migration chain: index N upgrades vN → vN+1. Append, never rewrite. */
const MIGRATIONS = [
  // v1 → v2: routes, gyms, bodyweight log. Nothing about sessions changes.
  (data) => ({
    ...data,
    routes: Array.isArray(data.routes) ? data.routes : [],
    meta: {
      ...(data.meta ?? {}),
      gyms: data.meta?.gyms ?? [],
      bodyweightLog: data.meta?.bodyweightLog ?? [],
      substitutions: data.meta?.substitutions ?? {},
      customExercises: data.meta?.customExercises ?? {},
    },
  }),
  // v2 → v3: structured programs, their logs, machines. Nothing about sessions changes.
  (data) => ({
    ...data,
    machines: Array.isArray(data.machines) ? data.machines : [],
    pack: data.pack ?? null,
    meta: {
      ...(data.meta ?? {}),
      programLogs: data.meta?.programLogs ?? [],
      activeLogId: data.meta?.activeLogId ?? null,
    },
  }),
];

export function migrate(data) {
  let v = data.schemaVersion ?? 1;
  let out = data;
  while (v < SCHEMA_VERSION) {
    const step = MIGRATIONS[v - 1];
    if (!step) break;
    out = step(out);
    v++;
  }
  out.schemaVersion = SCHEMA_VERSION;
  return out;
}

const isStr = (v) => typeof v === 'string' && v.length > 0;
export const isPhoto = (v) => isStr(v) && /^data:image\/(jpeg|png|webp);base64,/.test(v);
const isDate = (v) => isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Validate one session record. Returns an array of problem strings (empty = ok). */
export function validateSession(s, label = 'session') {
  const errs = [];
  if (!s || typeof s !== 'object') return [`${label}: not an object`];
  if (!isStr(s.id)) errs.push(`${label}: missing id`);
  if (!isDate(s.date)) errs.push(`${label}: bad date "${s.date}"`);
  if (!['lift', 'run', 'core'].includes(s.kind)) errs.push(`${label}: bad kind "${s.kind}"`);
  if (!['in_progress', 'completed', 'skipped'].includes(s.status)) {
    errs.push(`${label}: bad status "${s.status}"`);
  }
  if (s.entries != null && !Array.isArray(s.entries)) errs.push(`${label}: entries must be an array`);
  if (s.gymId != null && !isStr(s.gymId)) errs.push(`${label}: gymId must be a string`);
  if (s.run?.talkTest != null && !['yes', 'no'].includes(s.run.talkTest)) {
    errs.push(`${label}: run.talkTest must be "yes" or "no"`);
  }
  if (s.run?.painNext != null && !['yes', 'no'].includes(s.run.painNext)) {
    errs.push(`${label}: run.painNext must be "yes" or "no"`);
  }
  if (s.kind === 'run' && s.status === 'completed' && !s.run) {
    errs.push(`${label}: completed run has no run data`);
  }
  // A GPS track is optional, but a malformed one must not reach the renderer —
  // projectTrack would produce NaN coordinates and the SVG would vanish silently.
  if (s.run?.track != null) {
    if (!Array.isArray(s.run.track)) {
      errs.push(`${label}: run.track must be an array`);
    } else if (
      s.run.track.some((p) => !Number.isFinite(p?.lat) || !Number.isFinite(p?.lon))
    ) {
      errs.push(`${label}: run.track contains a point without usable coordinates`);
    }
  }
  return errs;
}

/**
 * Validate a backup envelope before it is allowed anywhere near stored data.
 * @returns {{ok:boolean, errors:string[], warnings:string[], data?:object}}
 */
export function validateBackup(raw) {
  const errors = [];
  const warnings = [];

  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return { ok: false, errors: [`Not valid JSON: ${e.message}`], warnings };
    }
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, errors: ['Backup is not an object'], warnings };
  }
  if (data.format !== BACKUP_FORMAT) {
    errors.push(`Wrong format tag: expected "${BACKUP_FORMAT}", got "${data.format ?? 'nothing'}"`);
  }
  if (!Array.isArray(data.sessions)) {
    errors.push('Backup has no sessions array');
  }
  if (data.routes != null && !Array.isArray(data.routes)) {
    errors.push('Backup routes must be an array');
  }
  if ((data.schemaVersion ?? 1) > SCHEMA_VERSION) {
    errors.push(
      `Backup is schema v${data.schemaVersion}, this app understands up to v${SCHEMA_VERSION}. Update the app first.`,
    );
  }
  if (errors.length) return { ok: false, errors, warnings };

  const clean = [];
  data.sessions.forEach((s, i) => {
    const e = validateSession(s, `session[${i}]`);
    if (e.length) warnings.push(...e);
    else clean.push(s);
  });
  const cleanRoutes = [];
  (data.routes ?? []).forEach((r, i) => {
    const e = validateRoute(r, `route[${i}]`);
    if (e.length) warnings.push(...e);
    else cleanRoutes.push(r);
  });

  const cleanMachines = [];
  for (const m of Array.isArray(data.machines) ? data.machines : []) {
    if (!isStr(m?.id) || !isStr(m?.name)) warnings.push('machine without an id or a name');
    // Rendered as an <img> source, so nothing but an inline image may come in.
    else cleanMachines.push({ ...m, photo: isPhoto(m.photo) ? m.photo : null });
  }
  let pack = null;
  if (data.pack != null) {
    const r = validatePack(data.pack);
    if (r.ok) pack = r.pack;
    else warnings.push(`programs file: ${r.errors[0]}`);
  }

  if (clean.length === 0 && data.sessions.length > 0) {
    return { ok: false, errors: ['Every session in the backup failed validation'], warnings };
  }

  return {
    ok: true,
    errors,
    warnings,
    data: migrate({
      ...data,
      sessions: clean,
      routes: cleanRoutes,
      machines: cleanMachines,
      pack,
      meta: { ...DEFAULT_META, ...(data.meta ?? {}) },
    }),
  };
}

/** Build the export envelope. `routes` and `extra` are optional for callers that predate them. */
export function buildBackup(meta, sessions, routesOrVersion, maybeVersion, { machines = [], pack = null } = {}) {
  const routes = Array.isArray(routesOrVersion) ? routesOrVersion : [];
  const appVersion = Array.isArray(routesOrVersion) ? maybeVersion : routesOrVersion;
  return {
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: appVersion ?? 'unknown',
    meta,
    sessions,
    routes,
    machines,
    pack,
  };
}

const unionById = (current = [], incoming = []) => {
  const byId = new Map(current.map((x) => [x.id, x]));
  for (const x of incoming) {
    const cur = byId.get(x.id);
    if (!cur || (x.updatedAt ?? 0) > (cur.updatedAt ?? 0)) byId.set(x.id, x);
  }
  return [...byId.values()];
};
export { unionById };

/**
 * Settings for a merge import. What is on the phone wins, but anything an
 * imported session points at (its gym, its program log, a custom exercise) has
 * to come along, or that session arrives with dangling references.
 */
export function mergeMeta(current, incoming, { here = [], theirs = [] } = {}) {
  // On a phone with no season runs yet, a season just set up gives way to the
  // one that comes with its runs. After a restart the phone's own stays.
  const takeTheirs = !here.some((s) => s.programRef?.runSeason) && theirs.some((s) => s.programRef?.runSeason && s.programRef.runSeason === incoming.runSeason?.id);
  return {
    ...current,
    startDate: current.startDate ?? incoming.startDate,
    bodyweightKg: current.bodyweightKg ?? incoming.bodyweightKg,
    onboarded: current.onboarded || incoming.onboarded,
    gyms: unionById(current.gyms, incoming.gyms),
    lastGymId: current.lastGymId ?? incoming.lastGymId ?? null,
    customExercises: { ...(incoming.customExercises ?? {}), ...(current.customExercises ?? {}) },
    increments: { ...(incoming.increments ?? {}), ...(current.increments ?? {}) },
    substitutions: { ...(incoming.substitutions ?? {}), ...(current.substitutions ?? {}) },
    strengthGoals: { ...(incoming.strengthGoals ?? {}), ...(current.strengthGoals ?? {}) },
    programLogs: unionById(current.programLogs, incoming.programLogs),
    // Null is a choice too (the original program) once this phone has logs.
    activeLogId: current.activeLogId ?? (current.programLogs?.length ? null : (incoming.activeLogId ?? null)),
    runSeason: (takeTheirs && current.runSeason?.id !== incoming.runSeason.id ? null : current.runSeason) ?? incoming.runSeason ?? null,
  };
}

/**
 * Does a logged session still agree with itself?
 *
 * A session stores three things that must describe the same day: its dayKey,
 * the programRef it was started under, and the frozen prescription snapshot
 * whose name is the title the UI shows. The entries are copied from that
 * snapshot at start, so every exercise should be one the day (or its core
 * block) prescribes — unless it was deliberately swapped or added, which the
 * entry says. Read-only: it never blocks logging, it makes a mismatch visible.
 *
 * @param program the program VERSION the session ran under (getProgram(ref.version))
 * @returns {{ok:boolean, problems:string[]}}
 */
export function sessionIntegrity(session, program) {
  const problems = [];
  if (!session || session.kind !== 'lift') return { ok: true, problems };
  const snap = session.prescriptionSnapshot;
  const ref = session.programRef ?? {};
  if (!snap) return { ok: true, problems };

  if (snap.dayKey && session.dayKey && snap.dayKey !== session.dayKey) {
    problems.push(`snapshot is ${snap.dayKey} but the session is filed as ${session.dayKey}`);
  }
  if (ref.dayKey && session.dayKey && ref.dayKey !== session.dayKey) {
    problems.push(`program reference says ${ref.dayKey}, session says ${session.dayKey}`);
  }

  // A structured program's workouts are not in the original program's day list.
  if (ref.logId) return { ok: problems.length === 0, problems };

  const letter = (snap.dayKey ?? session.dayKey ?? '').split(':')[1];
  const day = program?.liftDays?.[letter];
  if (day && ref.version === program.version && snap.name && snap.name !== day.name) {
    problems.push(`titled "${snap.name}" but ${snap.dayKey} is "${day.name}" in program v${program.version}`);
  }

  if (day) {
    const allowed = new Set(day.blocks.map((b) => b.exerciseId));
    for (const phase of program.core?.phases ?? []) for (const b of phase.blocks) allowed.add(b.exerciseId);
    // Against the version the session ran under the day's block list is the
    // truth. Against any other version it can only be lenient — the snapshot
    // itself is the best record of what that day contained.
    const strict = ref.version === program.version;
    const snapIds = new Set((snap.entries ?? []).map((e) => e.exerciseId));
    for (const e of session.entries ?? []) {
      if (e.swappedFrom || e.added) continue;
      const snapEntry = (snap.entries ?? []).find((x) => x.exerciseId === e.exerciseId);
      if (snapEntry?.swappedFrom || snapEntry?.added) continue;
      if (!allowed.has(e.exerciseId) && (strict || !snapIds.has(e.exerciseId))) {
        problems.push(`${e.exerciseId} is not part of ${snap.dayKey ?? session.dayKey}`);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}

/**
 * Merge imported sessions into existing ones. Union by id; on collision the
 * record with the newer `updatedAt` wins, so importing an older backup can never
 * clobber newer work.
 */
export function mergeSessions(existing, incoming) {
  const byId = new Map(existing.map((s) => [s.id, s]));
  let added = 0;
  let updated = 0;
  let ignored = 0;

  for (const s of incoming) {
    const cur = byId.get(s.id);
    if (!cur) {
      byId.set(s.id, s);
      added++;
    } else if ((s.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
      byId.set(s.id, s);
      updated++;
    } else {
      ignored++;
    }
  }

  const sessions = [...byId.values()].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : (a.startedAt ?? 0) - (b.startedAt ?? 0),
  );
  return { sessions, added, updated, ignored };
}
