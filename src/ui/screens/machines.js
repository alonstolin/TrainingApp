/** Machines — every machine by gym, with its photo. */

import { el, onTap, append } from '../dom.js';
import { openSheet } from '../sheet.js';
import { machineThumb, machineEditor, viewMachine, confirmDeleteMachine } from '../machines.js';
import * as store from '../../data/store.js';
import { getExercise } from '../../program/exercises.js';
import { navigate } from '../../router.js';

export default function mountMachines(root) {
  const screen = el('div.screen');
  root.appendChild(screen);

  const render = () => {
    const { machines, meta } = store.getState();
    screen.textContent = '';
    append(screen, [
      el('header.page-head', null,
        onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: '‹ Settings' }), () => navigate('/settings')),
        el('h1.page-title', { text: 'Machines', style: { marginTop: '0.75rem' } }),
        el('div.page-sub', { text: 'Each machine keeps its own weights. Add one from its exercise during a workout.' }),
      ),
    ]);
    if (!machines.length) {
      append(screen, [el('div.empty', null, el('div.empty-mark', { text: '⚙' }), el('p', { text: 'No machines yet.' }))]);
      return;
    }
    const gymIds = [...new Set([...(meta.gyms ?? []).map((g) => g.id), ...machines.map((m) => m.gymId ?? null)])];
    for (const gymId of gymIds) {
      const list = machines.filter((m) => (m.gymId ?? null) === gymId).sort((a, b) => a.name.localeCompare(b.name));
      if (!list.length) continue;
      append(screen, [
        el('div.section-label', { text: store.gymName(gymId) ?? 'No gym set' }),
        el('div.listgroup', null, ...list.map((m) =>
          onTap(
            el('button.listitem', { type: 'button', dataset: { machine: m.id } },
              machineThumb(m, { size: 56 }),
              el('span.grow', null,
                el('div.listitem-title', { text: m.name }),
                el('div.listitem-sub.truncate', { text: (m.exerciseIds ?? []).map((id) => getExercise(id).name).join(', ') }),
              ),
            ),
            () => openSheet({
              title: m.name,
              actions: [
                { label: 'See photo', onSelect: () => viewMachine(m) },
                { label: 'Edit name or photo', onSelect: () => machineEditor({ machine: m, gymId: m.gymId }) },
                { label: 'Remove', variant: 'danger', onSelect: () => confirmDeleteMachine(m) },
                { label: 'Cancel', variant: 'ghost' },
              ],
            }),
          ),
        )),
      ]);
    }
  };
  render();
  return { unmount: store.subscribe(render) };
}
