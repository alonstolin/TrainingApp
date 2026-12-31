/** Programs — load the private file, choose which program to follow, see each log. */

import { el, onTap, append } from '../dom.js';
import { openSheet } from '../sheet.js';
import { toast } from '../toast.js';
import * as store from '../../data/store.js';
import { readFile } from '../../data/backup.js';
import { planCursor, defaultDays, withoutPlanSessions } from '../../core/plans.js';
import { formatDate, formatRelativeDate } from '../../core/dates.js';
import { navigate } from '../../router.js';

const DOW = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];

/** Weekday chips. Exactly `n` have to be on before `onChange` reports them. */
function dayPicker(days, n, onChange) {
  let picked = [...days];
  const note = el('p.xs.dim');
  const chips = el('div.chips', { dataset: { dayPicker: '' } });
  const paint = () => {
    for (const c of chips.children) c.setAttribute('aria-pressed', String(picked.includes(Number(c.dataset.dow))));
    note.textContent = picked.length === n ? store.runSeason() ? 'Your running days are set in Running program.' : 'Your 10K runs are planned for Tuesday and Saturday.' : `Pick ${n} days (${picked.length} picked).`;
  };
  for (const [dow, label] of DOW) {
    chips.appendChild(
      onTap(el('button.chip', { type: 'button', text: label, dataset: { dow: String(dow) } }), () => {
        picked = picked.includes(dow) ? picked.filter((d) => d !== dow) : [...picked, dow];
        paint();
        onChange(picked.length === n ? picked : null);
      }),
    );
  }
  paint();
  return el('div.stack', null, chips, note);
}

export function editDays(log) {
  const n = store.programOf(log).workouts.length;
  let days = log.days;
  openSheet({
    title: 'Training days',
    subtitle: 'Used by Today and the Calendar. Missing one never loses a workout.',
    content: dayPicker(log.days, n, (d) => { days = d; }),
    actions: [
      { label: 'Save', variant: 'primary', onSelect: () => (days ? store.setLogDays(log.id, days) : toast(`Not saved: pick ${n} days`)) },
      { label: 'Cancel', variant: 'ghost' },
    ],
  });
}

function startSheet(program, { again }) {
  const n = program.workouts.length;
  let days = defaultDays(n);
  openSheet({
    title: `${again ? 'Start again' : 'Start'}: ${program.name}`,
    subtitle: again
      ? 'This begins a new, empty log at week 1. The earlier log stays as it is.'
      : `${program.weeks} weeks, ${n} workouts a week. It gets its own log.`,
    content: el('div.stack', null, el('div.eyebrow', { text: 'Training days' }), dayPicker(days, n, (d) => { days = d; })),
    actions: [
      {
        label: 'Start program',
        variant: 'primary',
        onSelect: () => {
          if (!days) {
            toast(`Not started: pick ${n} days`);
            return;
          }
          store.startProgram(program.id, days);
          navigate('/');
        },
      },
      { label: 'Cancel', variant: 'ghost' },
    ],
  });
}

export default function mountPrograms(root) {
  const screen = el('div.screen');
  root.appendChild(screen);

  const file = el('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' }, dataset: { packInput: '' } });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    let r;
    try {
      r = await store.importPack(await readFile(f));
    } catch {
      r = { ok: false, errors: ['The phone could not read or save it. Check that the file is downloaded and that there is free space.'] };
    }
    if (r.ok) toast(`${r.pack.programs.length} programs loaded`, { kind: 'good' });
    else openSheet({ title: 'Could not load that file', subtitle: r.errors.join(' '), actions: [{ label: 'OK', variant: 'ghost' }] });
  });

  /** Changing program under an open workout would leave it without a home. */
  const guard = (fn) => () => {
    if (store.activeSession()) toast('Finish or discard the open session first');
    else fn();
  };

  const render = () => {
    const { meta, pack, sessions } = store.getState();
    const logs = meta.programLogs ?? [];
    screen.textContent = '';
    append(screen, [
      el('header.page-head', null,
        onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: '‹ Today' }), () => navigate('/')),
        el('h1.page-title', { text: 'Programs', style: { marginTop: '0.75rem' } }),
      ),
    ]);

    const blocks = el('div.stack-lg');
    screen.appendChild(blocks);

    if (!pack) {
      blocks.appendChild(
        el('div.stack', null,
          el('div.card', null,
            el('div.listitem-title', { text: 'Load your programs' }),
            el('p.small.muted', {
              style: { marginTop: '0.4rem' },
              text: 'Your programs are private, so they are not part of the public app. Save the programs file to this phone, then choose it here. You only do this once.',
            }),
          ),
          onTap(el('button.btn.btn--primary.btn--block', { type: 'button', text: 'Choose the programs file' }), () => file.click()),
        ),
      );
    }

    for (const p of pack?.programs ?? []) {
      const mine = logs.filter((l) => l.programId === p.id);
      const active = mine.find((l) => l.id === meta.activeLogId) ?? null;
      const card = el(`div.card${active ? '.card--accent' : ''}`, { dataset: { program: p.id } },
        el('div.row-between', null,
          el('div.hero-title', { text: p.name }),
          active ? el('span.pill.pill--t1', { text: 'FOLLOWING' }) : null,
        ),
        el('p.small.muted', { style: { marginTop: '0.3rem' }, text: `${p.workouts.length} days a week · ${p.weeks} weeks` }),
        el('p.small.muted', { text: p.split }),
      );
      for (const l of mine) {
        const c = planCursor(sessions, l, p);
        card.appendChild(
          el('div.row-between', { style: { marginTop: '0.9rem', gap: '0.75rem' }, dataset: { log: l.id } },
            el('div.grow', null,
              el('div.small', { text: c.finished ? 'Finished' : `Week ${c.week} of ${p.weeks}` }),
              el('div.xs.dim', { text: `${c.completed} of ${c.total} workouts done · started ${formatDate(l.startedAt)}` }),
            ),
            l.id === meta.activeLogId
              ? onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: 'Training days' }), () => editDays(l))
              : c.finished
                ? null
                : onTap(el('button.btn.btn--sm', { type: 'button', text: 'Continue' }), guard(() => { store.activateLog(l.id); navigate('/'); })),
          ),
        );
        if (!sessions.some((s) => s.programRef?.logId === l.id)) {
          card.appendChild(
            onTap(el('button.btn.btn--sm.btn--ghost.btn--block', { type: 'button', text: 'Remove this empty log', style: { marginTop: '0.6rem' } }), guard(() => store.removeEmptyLog(l.id))),
          );
        }
      }
      card.appendChild(
        onTap(
          el(`button.btn.btn--block${mine.length ? '.btn--ghost.btn--sm' : '.btn--primary'}`, {
            type: 'button', text: mine.length ? 'Start again from week 1' : 'Start this program', style: { marginTop: '0.9rem' },
          }),
          guard(() => startSheet(p, { again: mine.length > 0 })),
        ),
      );
      blocks.appendChild(card);
    }

    const old = withoutPlanSessions(sessions).filter((s) => s.kind !== 'run');
    if (old.length) {
      blocks.appendChild(
        el('div.card', { dataset: { program: 'old' } },
          el('div.row-between', null,
            el('div.listitem-title', { text: 'Old program' }),
            meta.activeLogId ? null : el('span.pill', { text: 'CURRENT' }),
          ),
          el('p.small.muted', {
            style: { marginTop: '0.3rem' },
            text: `${old.filter((s) => s.status === 'completed').length} workouts logged, the last ${formatRelativeDate(old.map((s) => s.date).sort().at(-1))}. ${
              meta.activeLogId ? 'Kept to read in History and Progress.' : 'It becomes a read-only log when you start a program.'
            }`,
          }),
        ),
      );
    }
    if (pack) {
      blocks.appendChild(onTap(el('button.btn.btn--ghost.btn--block.btn--sm', { type: 'button', text: 'Load a newer programs file' }), guard(() => file.click())));
    }
    screen.appendChild(file);
  };

  render();
  return { unmount: store.subscribe(render) };
}
