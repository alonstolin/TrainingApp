/** Ranks, ghosts and the stage clear panel: the game around the structured programs. */

import { el, onTap, fmtWeight, fmtSets } from './dom.js';
import { openSheet } from './sheet.js';
import { stepper } from './stepper.js';
import { toast } from './toast.js';
import { rankBadge, rankColour, rankGlow, ghostSprite } from './sprites.js';
import * as store from '../data/store.js';
import { RANKS, programLifts, overallRank, suggestGoal, bestOf, race, workoutFeats } from '../core/ranks.js';
import { activeLog } from '../core/plans.js';
import { formatRelativeDate } from '../core/dates.js';
import { navigate } from '../router.js';

const goalsOf = (state) => state.meta.strengthGoals ?? {};

/** The lifts of the program being followed, or null without one. */
export function currentLifts() {
  const state = store.getState();
  const log = activeLog(state.meta);
  const program = store.programOf(log);
  return program ? programLifts(state.index, log, program, goalsOf(state)) : null;
}

/** Ten blocks, filled as far as `progress` (0–1) goes. */
export function blocks(progress, colour) {
  const full = Math.floor(progress * 10 + 1e-9);
  return el('div.blocks', { 'aria-hidden': 'true' }, ...Array.from({ length: 10 }, (_, i) => el('span', { style: i < full ? { background: colour } : {} })));
}

const kgFor = (weightKg, reps, unit) => `${fmtWeight(weightKg)} ${unit} × ${reps}`;

// ---------------------------------------------------------------------------
// Today
// ---------------------------------------------------------------------------

/** What it takes to get a first rank. */
export const unranked = (lifts) =>
  lifts.some((l) => l.goal)
    ? 'Your goals are set. A full week’s set at a goal’s reps starts your climb.'
    : lifts.length
      ? 'Set a goal weight for a lift to start climbing.'
      : 'Finish a workout, then set your goal weights.';

export function rankPanel() {
  const lifts = currentLifts();
  const overall = overallRank(lifts);
  const open = () => navigate('/ranks');
  if (!overall) {
    return onTap(
      el('button.rankpanel', { type: 'button', dataset: { rankPanel: '' }, style: rankGlow('Iron', 94) },
        rankBadge('Iron', 72),
        el('span.grow', null,
          el('span.rankpanel-name', { text: 'No rank yet' }),
          el('span.small.muted', { text: unranked(lifts) }),
        ),
      ),
      open,
    );
  }
  const { closest } = overall;
  const name = RANKS[overall.rank];
  return onTap(
    el('button.rankpanel', { type: 'button', dataset: { rankPanel: '' }, style: rankGlow(name, 94) },
      rankBadge(name, 72),
      el('span.grow', null,
        el('span.rankpanel-name', { text: name, style: { color: rankColour(name) } }),
        el('span.small.muted', { text: `${overall.reached} of ${overall.goals} goal${overall.goals === 1 ? '' : 's'} reached` }),
        closest
          ? el('span.small', { text: `Next: ${closest.name}, ${kgFor(closest.rank.next.weightKg, closest.reps, closest.unit)} for ${closest.rank.next.name}` })
          : el('span.small', { text: overall.reached === overall.goals ? 'Every goal reached. Set a higher one.' : 'Your other goals start with a full week’s set at their reps.' }),
      ),
    ),
    open,
  );
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

export function goalSheet(lift) {
  // Short of the reps, the heaviest set so far is still the place to pick from.
  const best = lift.best ?? bestOf(lift.rows, 1);
  const draft = { weightKg: lift.goal?.weightKg ?? suggestGoal(best, lift.increment), reps: lift.reps };
  openSheet({
    title: `Goal: ${lift.name}`,
    subtitle: lift.best == null ? 'The weight you want to reach, and for how many reps.' : `Your best so far is ${kgFor(lift.best, lift.reps, lift.unit)}. Pick the weight you want to reach.`,
    content: el('div.field-grid', { dataset: { goalFields: '' } },
      stepper({ value: draft.weightKg, step: lift.increment, unit: lift.unit, min: Math.min(0, best), label: lift.unit, allowKeypad: false, onChange: (v) => { draft.weightKg = v; } }),
      stepper({ value: draft.reps, step: 1, min: 1, max: 50, label: 'reps', allowKeypad: false, format: (v) => String(Math.round(v)), onChange: (v) => { draft.reps = v; } }),
    ),
    actions: [
      {
        label: 'Save goal',
        variant: 'primary',
        onSelect: () => {
          const same = lift.goal?.weightKg === draft.weightKg && lift.goal.reps === draft.reps;
          const lifted = bestOf(lift.rows, draft.reps);
          if (lifted != null && lifted >= draft.weightKg && !same) {
            toast('You have already lifted that. Pick a higher goal.');
            return;
          }
          // Saved as it was, the goal keeps its increment, and so its ranks.
          store.setStrengthGoal(lift.key, { ...draft, increment: (same && lift.goal.increment) || lift.increment });
          toast(`Goal set: ${kgFor(draft.weightKg, draft.reps, lift.unit)}`, { kind: 'good' });
        },
      },
      ...(lift.goal ? [{ label: 'Remove goal', variant: 'danger', onSelect: () => store.setStrengthGoal(lift.key, null) }] : []),
      { label: 'Cancel', variant: 'ghost' },
    ],
  });
}

/** One lift's ladder: every rank and the weight it takes, the goal on top. */
export function ladderSheet(lift) {
  const { rank } = lift;
  openSheet({
    title: lift.name,
    subtitle: rank ? `Best ${kgFor(rank.best, lift.reps, lift.unit)}` : `Your first set of ${lift.reps} reps in a full week puts you on the ladder.`,
    content: rank
      ? el('div.ladder', { dataset: { ladder: '' } },
          ...rank.steps.map((s, i) =>
            el('div.ladder-rung', { dataset: { state: i === rank.rank ? 'here' : i < rank.rank ? 'done' : 'ahead' } },
              rankBadge(s.name, 40),
              el('span.ladder-name.grow', { text: s.name, style: { color: rankColour(s.name) } }),
              el('span.num', { text: `${fmtWeight(s.weightKg)} ${lift.unit}` }),
            ),
          ).reverse(),
        )
      : null,
    actions: [
      { label: 'Change goal', variant: 'primary', onSelect: () => goalSheet(lift) },
      { label: 'Close', variant: 'ghost' },
    ],
  });
}

// ---------------------------------------------------------------------------
// During a workout
// ---------------------------------------------------------------------------

const raceOf = (session, entry) => {
  const program = store.programOf(store.programLog(session.programRef.logId));
  return program ? race(store.getState().index, program, session, entry) : null;
};

/** Added to the "set logged" message, because the screen has already moved on. */
export const raceNews = (session, entry) => ({ beaten: ' · Ghost beaten!', level: ' · Level with your ghost' })[raceOf(session, entry)?.result] ?? '';

/** `last`, the "last time" box, with the ghost racing set by set under it when there is one. */
export function ghostPanel(session, entry, last) {
  const r = raceOf(session, entry);
  if (!r) return last;
  const mine = entry.sets.filter((s) => s.done);
  const most = Math.max(...[...r.ghost.sets, ...mine].map((s) => s.reps ?? 0));
  const row = (who, s) =>
    el(`div.ghost-row.ghost-row--${who}`, null,
      el('span', { text: who === 'you' ? 'You' : 'Ghost' }),
      el('span.ghost-track', null, el('span', { style: { width: `${s ? (s.reps / most) * 100 : 0}%` } })),
      el('span.num', { text: s ? fmtSets([{ ...s, rpe: null }]) : '–' }),
    );
  const news = { beaten: 'Beaten!', level: 'Level', behind: 'It holds' }[r.result] ?? 'Beat it';
  return el('div.ghost', { dataset: { ghost: r.result ?? 'racing' } },
    last,
    el('div.row', null, ghostSprite(24), el('span.ghost-title.grow', { text: `Your ghost · ${formatRelativeDate(r.ghost.date, session.date)}` }), el('span.ghost-news', { text: news })),
    ...Array.from({ length: Math.max(r.ghost.sets.length, mine.length) }, (_, i) => [row('ghost', r.ghost.sets[i]), row('you', mine[i])]).flat(),
  );
}

// ---------------------------------------------------------------------------
// After a workout
// ---------------------------------------------------------------------------

let cleared = null;

/** Called as a workout is finished; the next Today shows what it changed. */
export const announceClear = (session) => {
  cleared = session.id;
};

/** Stays on Today until it is dismissed, the next workout starts or the app is closed. */
export function stageClear(rerender) {
  const session = cleared && !store.activeSession() ? store.getSession(cleared) : null;
  const log = store.programLog(session?.programRef.logId);
  const program = store.programOf(log);
  if (!program) {
    cleared = null;
    return null;
  }
  const state = store.getState();
  const { lifts, raced, beaten } = workoutFeats(state.index, log, program, goalsOf(state), session);
  const ups = lifts.filter((l) => l.rankUp);
  const bests = lifts.filter((l) => l.newBest);
  const logged = session.entries.some((e) => e.sets.some((s) => s.done));
  const light = session.programRef.isDeload;
  return el('section.stageclear', { dataset: { stageClear: '' } },
    el('div.row-between', null,
      el('div', null,
        el('div.stageclear-title', { text: 'Stage clear!' }),
        el('div.small.muted', { text: `${session.prescriptionSnapshot.name} · week ${session.programRef.week}` }),
      ),
      onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: 'Done', dataset: { stageDone: '' } }), () => {
        cleared = null;
        rerender();
      }),
    ),
    ...ups.map((l) => {
      const name = RANKS[l.rank.rank];
      return el('div.rankup', { style: rankGlow(name, 158, 'bottom') },
        rankBadge(name, 96),
        el('div.rankup-title', { text: l.rank.next ? `Rank up: ${name}` : 'Goal reached: Legend!', style: { color: rankColour(name) } }),
        el('div', { text: l.name }),
        el('div.small.muted', { text: l.rank.next ? `${l.rank.next.name} is at ${fmtWeight(l.rank.next.weightKg)} ${l.unit}` : 'Time for a higher goal.' }),
      );
    }),
    bests.length ? el('div.eyebrow', { text: 'New best weights' }) : null,
    ...bests.map((l) => el('div.row-between', null, el('span.grow', { text: l.name }), el('span.num.gain', { text: `${fmtWeight(l.previous)} → ${fmtWeight(l.best)} ${l.unit}` }))),
    raced ? el('div.row', null, ghostSprite(24), el('span.grow', { text: 'Ghosts beaten' }), el('span.num.gain', { text: `${beaten} of ${raced}` })) : null,
    logged && !bests.length && !raced ? el('p.small.muted', { text: light ? 'A light week has no ghosts to race.' : 'These numbers are the ghosts you race from now on.' }) : null,
  );
}
