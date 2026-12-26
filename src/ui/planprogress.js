/** Progress for one program log: how far along, and every line's weight since the start. */

import { el, onTap, fmtWeight } from './dom.js';
import * as store from '../data/store.js';
import { getExercise } from '../program/exercises.js';
import { planCursor, logProgress } from '../core/plans.js';
import { machineThumb } from './machines.js';
import { formatDate } from '../core/dates.js';
import { navigate } from '../router.js';

const stat = (value, label) => el('div.stat', null, el('div.stat-value.num', { text: value }), el('div.stat-label', { text: label }));

const setText = (s) => (s.reps ? `${fmtWeight(s.weightKg ?? 0)}×${s.reps}` : `${s.seconds ?? 0}s`);

export function planProgress(log) {
  const { sessions, index } = store.getState();
  const program = store.programOf(log);
  if (!program) return el('p.small.muted', { text: 'Load the programs file to see this log.' });
  const c = planCursor(sessions, log, program);

  return el('div.stack-lg', { dataset: { planProgress: log.id } },
    el('div.statgrid', null,
      stat(c.finished ? 'Done' : `${c.week}/${program.weeks}`, 'week'),
      stat(`${c.completed}/${c.total}`, 'workouts'),
      stat(String(c.skipped), 'skipped'),
      stat(formatDate(log.startedAt), 'started'),
    ),
    el('p.xs.dim', { text: 'Best set the first time and the last time, on the machine you use now. Tap a line for its chart and any other machines.' }),
    ...logProgress(index, log, program).map((w) =>
      el('section', { dataset: { workout: w.key } },
        el('div.section-label', { text: w.name }),
        el('div.listgroup', null,
          ...w.slots.map((x) => {
            const ex = getExercise(x.exerciseId);
            const machine = store.machineById(x.machineId);
            const sub = x.count ? [`${x.count} time${x.count === 1 ? '' : 's'}`, x.machineId ? store.machineName(x.machineId) : null].filter(Boolean).join(' · ') : 'Not logged yet';
            const row = el('button.listitem', { type: 'button', dataset: { slot: x.slot.key } },
              machine ? machineThumb(machine) : null,
              el('span.grow', null, el('div.listitem-title', { text: ex.name }), el('div.listitem-sub.truncate', { text: sub })),
              x.count ? el('span.num.small', { text: x.count > 1 ? `${setText(x.first)} → ${setText(x.latest)}` : setText(x.latest) }) : null,
            );
            return onTap(row, () => navigate(`/exercise/${x.exerciseId}?log=${log.id}&slot=${encodeURIComponent(x.slot.key)}`));
          }),
        ),
      ),
    ),
  );
}
