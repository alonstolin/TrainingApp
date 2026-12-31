/** The pieces of the Today screen that both kinds of program share. */

import { el, onTap, fmtSets } from './dom.js';
import { openSheet } from './sheet.js';
import { stepper } from './stepper.js';
import { toast } from './toast.js';
import { unlockAudio } from './timer.js';
import * as store from '../data/store.js';
import { backupNudge } from '../data/backup.js';
import { trainingDate, formatRelativeDate, dayName } from '../core/dates.js';
import { getExercise } from '../program/exercises.js';
import { navigate } from '../router.js';
import { routeFitCard } from './screens/routes.js';

const TRACK_LABEL = { lift: 'Lift', run: 'Run', core: 'Core' };

export function begin(resolved, extra = {}) {
  unlockAudio(); // must happen inside a user gesture or the rest-timer beep stays muted
  const { meta } = store.getState();
  const c = store.cursors();
  const session = store.startSession(resolved, {
    mesocycle: c.mesocycle,
    bodyweightKg: meta.bodyweightKg,
    gymId: meta.lastGymId ?? null,
    ...extra,
  });
  navigate(`/session/${session.id}`);
}

/**
 * Start a session. On days with a bodyweight-plus lift the bodyweight is asked
 * for first: weighted pull-up strength and every percentage of its reference
 * are computed on bodyweight + load, so a stale number silently shifts the
 * prescription (SYNTHESIS §1.5).
 */
export function startAndGo(resolved, extra = {}) {
  const needsBw =
    resolved.kind === 'lift' &&
    (resolved.entries ?? []).some((e) => getExercise(e.exerciseId).loadModel === 'bodyweight_plus');
  if (!needsBw) {
    begin(resolved, extra);
    return;
  }
  const { meta } = store.getState();
  let kg = meta.bodyweightKg ?? null;
  const control = stepper({
    value: kg,
    step: 0.5,
    min: 30,
    max: 250,
    label: 'kg',
    // The keypad is itself a sheet, and sheets do not nest — it would replace
    // this one. Half-kilo steps from the last reading are enough here.
    allowKeypad: false,
    onChange: (v) => {
      kg = v;
    },
  });
  openSheet({
    title: 'Bodyweight today?',
    subtitle: 'Pull-up strength is bodyweight plus the belt. Weigh in if you can; otherwise keep the last number.',
    content: control,
    actions: [
      {
        label: 'Use this weight',
        onSelect: () => {
          if (kg != null) store.logBodyweight(kg);
          begin(resolved, { ...extra, bodyweightKg: kg ?? meta.bodyweightKg ?? null });
        },
      },
      { label: 'Keep last', variant: 'ghost', onSelect: () => begin(resolved, extra) },
    ],
  });
}

/** What to do in a run of the season, in order. */
export const runSteps = (steps) =>
  el('ol.runsteps', { dataset: { runSteps: '' } }, ...steps.map((text) => el('li.small', { text })));

export function sessionCard(card, { hero = false } = {}) {
  const s = card.session;

  const kicker = el(
    'div.hero-kicker',
    null,
    el('span.eyebrow', { text: TRACK_LABEL[card.track] ?? '' }),
    s.isDeload ? el('span.pill.pill--deload', { text: 'DELOAD' }) : null,
    s.entries?.some((e) => e.tier === 'T1') ? el('span.pill.pill--t1', { text: 'HEAVY' }) : null,
    s.isGoal ? el('span.pill.pill--good', { text: 'GOAL' }) : null,
    s.isBoss ? el('span.pill.pill--t1', { text: 'BOSS' }) : null,
    s.isDown ? el('span.pill.pill--warn', { text: s.runSeason ? 'LIGHT WEEK' : 'DOWN WEEK' }) : null,
    card.offSchedule
      ? el('span.pill.pill--warn', { text: `WAS ${dayName(trainingDate()).toUpperCase()}'S` })
      : null,
  );

  const body = el(
    hero ? 'div.hero' : 'div.card',
    null,
    kicker,
    el('div.hero-title', { text: s.name }),
    s.focus ? el('div.hero-focus', { text: s.focus }) : null,
    s.kind === 'run' ? el('div.hero-focus', { text: s.weekLabel ? `${s.weekLabel} · ${s.label}` : `Target: ${s.label}` }) : null,
    s.steps ? runSteps(s.steps) : null,
    s.kind === 'run' && s.note ? el('p.small', { style: { marginTop: '0.6rem', color: 'var(--warn)' }, text: s.note }) : null,
    s.kind === 'lift'
      ? el(
          'ul.stack',
          { style: { marginTop: '0.9rem', gap: '0.25rem' } },
          ...s.entries
            .filter((e) => e.group !== 'core')
            .slice(0, 8)
            .map((e) =>
              el(
                'li.row-between.small',
                null,
                el('span.truncate.grow', { text: e.name }),
                el('span.dim.num', { text: e.label.replace(/ @ RPE.*| · last set.*| · race week.*/, '') }),
              ),
            ),
          // Core rides at the end of this day; one line, not five.
          s.entries.some((e) => e.group === 'core')
            ? el(
                'li.row-between.small',
                null,
                el('span.truncate.grow.muted', { text: `+ Core — phase ${s.corePhase ?? ''}`.trim() }),
                el('span.dim.num', { text: `${s.entries.filter((e) => e.group === 'core').length} moves` }),
              )
            : null,
        )
      : null,
    s.kind === 'core'
      ? el(
          'ul.stack',
          { style: { marginTop: '0.9rem', gap: '0.25rem' } },
          ...s.entries.map((e) =>
            el('li.row-between.small', null, el('span.truncate.grow', { text: e.name }), el('span.dim.num', { text: e.label })),
          ),
        )
      : null,
  );

  return body;
}

/** Standing questions and the backup reminder, shown above everything else. */
export function notices(state) {
  const out = [];
  // ---- first-run: bodyweight is required for honest weighted pull-up numbers
  if (state.meta.bodyweightKg == null) {
    out.push(
      el(
        'div.banner.banner--info',
        null,
        el('span.grow.small', {
          text: 'Set your bodyweight once — weighted pull-up strength is bodyweight plus added load, so without it that number drifts as you do.',
        }),
        onTap(el('button.btn.btn--sm', { type: 'button', text: 'Set' }), () => navigate('/settings')),
      ),
    );
  }

  // ---- one-time: previous lower-limb injury (SYNTHESIS §3.4)
  if (state.meta.priorLowerLimbInjury == null) {
    const ask = () =>
      openSheet({
        title: 'One question about your running',
        subtitle:
          'Have you had a lower-limb running injury before — shin, knee, Achilles or calf, foot? A previous injury is the one predictor found in every novice-runner study, and it makes the distance rules stricter.',
        actions: [
          { label: 'Yes, I have', onSelect: () => store.setMeta({ priorLowerLimbInjury: true }) },
          { label: 'No', onSelect: () => store.setMeta({ priorLowerLimbInjury: false }) },
          { label: 'Later', variant: 'ghost' },
        ],
      });
    out.push(
      el(
        'div.banner.banner--info',
        null,
        el('span.grow.small', { text: 'One question about previous running injuries sets how cautious the distance rules are.' }),
        onTap(el('button.btn.btn--sm', { type: 'button', text: 'Answer' }), ask),
      ),
    );
  }

  // ---- backup nudge
  const nudge = backupNudge(state.meta);
  if (nudge) {
    out.push(
      el(
        'div.banner.banner--warn',
        null,
        el('span.grow.small', { text: nudge }),
        onTap(el('button.btn.btn--sm', { type: 'button', text: 'Back up' }), () => navigate('/settings')),
      ),
    );
  }
  return out;
}

/** The session that was started and never finished. */
export function resumeBlock(r) {
  const logged = (r.entries ?? []).reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
  return el(
    'div.stack',
    null,
    el(
      'div.card.card--accent',
      null,
      el('div.eyebrow', { text: 'Unfinished' }),
      el('div.hero-title', { text: r.prescriptionSnapshot?.name ?? r.kind }),
      el('div.small.muted', {
        text: `${formatRelativeDate(r.date)} · ${logged} set${logged === 1 ? '' : 's'} logged`,
      }),
    ),
    onTap(
      el('button.btn.btn--primary.btn--xl.btn--block', { type: 'button', text: 'Resume session' }),
      () => navigate(`/session/${r.id}`),
    ),
    onTap(
      el('button.btn.btn--ghost.btn--block', { type: 'button', text: 'Discard it' }),
      () =>
        openSheet({
          title: 'Discard this session?',
          subtitle: `${logged} logged set${logged === 1 ? '' : 's'} will be deleted. This cannot be undone.`,
          actions: [
            {
              label: 'Discard',
              variant: 'danger',
              onSelect: () => {
                store.abandonSession(r.id);
                toast('Session discarded');
              },
            },
            { label: 'Keep it', variant: 'ghost' },
          ],
        }),
    ),
  );
}

/** Today's settled sessions, each opening its record. */
export function loggedToday(sessions) {
  const group = el('div.stack', null, el('div.section-label', { text: 'Logged today' }));
  const list = el('div.listgroup');
  for (const s of sessions) {
    const summary =
      s.kind === 'run'
        ? `${s.run?.distanceKm ?? '?'}km`
        : s.status === 'skipped'
          ? 'Skipped'
          : fmtSets((s.entries ?? []).flatMap((e) => e.sets), { max: 3 });
    list.appendChild(
      onTap(
        el(
          'button.listitem',
          { type: 'button' },
          el(`span.listitem-mark.listitem-mark--${s.status === 'skipped' ? 'skipped' : s.kind}`),
          el(
            'span.grow',
            null,
            el('div.listitem-title', { text: s.prescriptionSnapshot?.name ?? s.kind }),
            el('div.listitem-sub.truncate', { text: summary }),
          ),
        ),
        () => navigate(`/session/${s.id}`),
      ),
    );
  }
  group.appendChild(list);
  return group;
}

export const programsButton = () =>
  onTap(el('button.btn.btn--ghost.btn--block', { type: 'button', text: 'Programs', dataset: { programs: '' } }), () => navigate('/programs'));

/** The saved routes that fit a run card's target; planning one comes back here. */
export const routesFor = (card) => el('div.card', null, routeFitCard(card.session.target, { back: 'today' }));
