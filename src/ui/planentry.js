/** The top of the logger for one line of a structured program. */

import { el, onTap, fmtSets } from './dom.js';
import { ghostPanel } from './arcade.js';
import { machineThumb } from './machines.js';
import * as store from '../data/store.js';
import { needsMachine } from '../core/plans.js';
import { formatRelativeDate } from '../core/dates.js';

const pair = (label, value) =>
  value ? el('span', null, el('span.dim', { text: `${label} ` }), value) : null;

/** Where a hinted number came from, so it cannot pass for this line's own. */
function hintSource(hint, entry) {
  if (hint.otherMachine) return hint.machineId ? `on ${store.machineName(hint.machineId)}` : 'on another machine';
  return hint.logId === entry.logId ? 'elsewhere in this program' : `in ${store.logName(hint.logId)}`;
}

export function planPrescription({ session, entry, snapEntry, ex, onMachine, onSwap, onAdd }) {
  const machine = store.machineById(entry.machineId);
  const started = entry.sets.some((s) => s.done);
  const rir = [...new Set(entry.sets.map((s) => s.rpeTarget).filter((x) => x != null).map((x) => 10 - x))];
  const last = snapEntry.lastTime;
  const hint = snapEntry.hint;

  return el(
    'div.stack',
    { dataset: { slot: entry.slotKey } },
    el(
      'div.exline',
      null,
      el('div', null,
        entry.superset ? el('span.pill.pill--t1', { text: `SUPERSET ${entry.superset.replace(/^S/, '')}` }) : null,
        el('h2', { text: ex.name, style: { fontSize: 'var(--fs-lg)', fontWeight: '700' } }),
        el('div.small.muted.num', { text: snapEntry.label + (rir.length ? ` · RIR ${rir.join(', ')}` : '') }),
      ),
      needsMachine(ex)
        ? onTap(
            el('button.exline-photo', { type: 'button', 'aria-label': machine ? `Machine: ${machine.name}` : 'Which machine?', dataset: { machinePhoto: '' } },
              machineThumb(machine, { size: 72 }),
              el('span.exline-machine', { text: entry.machineId ? store.machineName(entry.machineId) : 'Which machine?' }),
            ),
            onMachine,
          )
        : null,
    ),
    el('div.row.small', { style: { gap: '0.9rem', flexWrap: 'wrap' } },
      pair('Warm-up sets', snapEntry.warmup),
      pair('Rest', snapEntry.restText || (entry.superset ? 'none, go to the partner' : null)),
      ex.perSide ? el('span.dim', { text: 'Each side' }) : null,
    ),
    snapEntry.technique
      ? el('div.banner.banner--info', { dataset: { techniqueNote: '' } }, el('span.small', { text: `After the last set: ${snapEntry.technique}` }))
      : null,

    ghostPanel(session, entry, last
      ? el('div.lasttime', null,
          el('div.lasttime-label', { text: `Last time · ${formatRelativeDate(last.date, session.date)}` }),
          el('div.lasttime-sets', { text: fmtSets(last.sets, { rir: true }) }),
        )
      : el('div.lasttime.lasttime--none', null,
          el('div.lasttime-label', { text: 'Last time' }),
          el('div.small', { text: machine ? 'First time on this machine.' : 'First time on this line.' }),
        )),
    !last && hint
      ? el('div.small.muted', { dataset: { hint: '' }, text: `For reference: ${fmtSets(hint.sets, { max: 3, rir: true })}, ${hintSource(hint, { logId: session.programRef.logId })}.` })
      : null,
    snapEntry.suggestion ? el('div.suggestion', { text: snapEntry.suggestion }) : null,

    snapEntry.notes || ex.video
      ? el('details.small', { dataset: { notes: '' } },
          el('summary.muted', { text: 'How to do it' }),
          snapEntry.notes ? el('p', { style: { marginTop: '0.5rem' }, text: snapEntry.notes }) : null,
          ex.video ? el('p', { style: { marginTop: '0.5rem' } }, el('a', { href: ex.video, target: '_blank', rel: 'noopener noreferrer', text: 'Watch the video' })) : null,
        )
      : null,

    el('div.btn-row', { style: { marginTop: '0.25rem' } },
      started
        ? onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: '+ Add exercise', dataset: { addExercise: '' } }), onAdd)
        : onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: entry.swappedFrom ? 'Swapped · change' : 'Swap exercise', dataset: { swap: '' } }), onSwap),
    ),
  );
}
