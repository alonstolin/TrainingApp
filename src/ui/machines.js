/** Everything that shows, picks or edits a machine: photo tile, picker, editor. */

import { el, onTap } from './dom.js';
import { openSheet, confirmSheet } from './sheet.js';
import { photoPicker } from './photo.js';
import { toast } from './toast.js';
import * as store from '../data/store.js';
import { getExercise } from '../program/exercises.js';

/** A square photo, or a placeholder when there is none. */
export function machineThumb(machine, { size = 44 } = {}) {
  const style = { width: `${size}px`, height: `${size}px` };
  return machine?.photo
    ? el('img.machine-thumb', { src: machine.photo, alt: machine.name, style })
    : el('span.machine-thumb.machine-thumb--none', { 'aria-hidden': 'true', style, text: '⚙' });
}

/** The photo, as large as the phone allows. */
export function viewMachine(machine, { onEdit } = {}) {
  openSheet({
    title: machine.name,
    subtitle: store.gymName(machine.gymId) ?? undefined,
    content: machine.photo ? el('img.machine-photo', { src: machine.photo, alt: machine.name }) : el('p.small.muted', { text: 'No photo yet.' }),
    actions: [
      ...(onEdit ? [{ label: machine.photo ? 'Edit name or photo' : 'Add a photo', onSelect: onEdit }] : []),
      { label: 'Close', variant: 'ghost' },
    ],
  });
}

/**
 * Add a machine, or edit one.
 * @param o { machine?, name?, gymId, exerciseId?, onSaved(machine) }
 */
export function machineEditor({ machine = null, name = '', gymId = null, exerciseId = null, onSaved }) {
  let photo = machine?.photo ?? null;
  const field = el('input.searchfield', {
    type: 'text', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false',
    value: machine?.name ?? name, placeholder: 'e.g. Black Technogym, by the window', 'aria-label': 'Machine name',
    dataset: { machineName: '' },
  });
  const preview = el('div');
  const paint = () => {
    preview.textContent = '';
    if (photo) preview.appendChild(el('img.machine-photo', { src: photo, alt: '' }));
    button.textContent = photo ? 'Change photo' : 'Add a photo';
  };
  const picker = photoPicker({
    onPhoto: (p) => {
      photo = p;
      paint();
    },
    onError: (e) => toast(e.message, { kind: 'bad' }),
  });
  const button = onTap(el('button.btn.btn--block', { type: 'button', dataset: { addPhoto: '' } }), picker.open);
  paint();

  openSheet({
    title: machine ? 'Edit machine' : 'Add a machine',
    subtitle: gymId != null ? `At ${store.gymName(gymId)}` : undefined,
    content: el('div.stack', null, field, preview, button, picker.input),
    actions: [
      {
        label: 'Save',
        variant: 'primary',
        onSelect: async () => {
          const saved = store.saveMachine({
            id: machine?.id,
            name: field.value.trim() || name || 'Machine',
            gymId: machine ? machine.gymId : gymId,
            exerciseIds: [...new Set([...(machine?.exerciseIds ?? []), ...(exerciseId ? [exerciseId] : [])])],
            photo,
          });
          onSaved?.(saved);
          // A photo still being made smaller follows; the workout doesn't wait for it.
          const sent = photo;
          await picker.ready();
          const kept = store.machineById(saved.id);
          if (kept && photo !== sent) store.saveMachine({ ...kept, photo });
          await store.flush();
          if (store.machineUnsaved(saved.id)) toast('The phone could not save this machine. It may be out of space.', { kind: 'bad', duration: 6000 });
        },
      },
      { label: 'Cancel', variant: 'ghost' },
    ],
  });
}

/** Pick the machine one line of a workout is done on. */
export function machineSheet(session, entry, onDone) {
  const ex = getExercise(entry.exerciseId);
  // Machines saved before there were gyms are offered in every gym.
  const here = store.getState().machines.filter((m) => m.gymId == null || m.gymId === session.gymId);
  const forThis = here.filter((m) => m.exerciseIds?.includes(entry.exerciseId));
  const others = here.filter((m) => !m.exerciseIds?.includes(entry.exerciseId));
  let close = () => {};
  const pick = (id) => {
    store.setEntryMachine(session.id, entry.entryId, id);
    onDone();
  };
  const row = (m) =>
    onTap(
      el('button.listitem', { type: 'button', dataset: { pickMachine: m.id } },
        machineThumb(m, { size: 56 }),
        el('span.grow', null, el('div.listitem-title', { text: m.name })),
        entry.machineId === m.id ? el('span.pill', { text: 'CURRENT' }) : null,
      ),
      () => {
        close();
        pick(m.id);
      },
    );
  const current = store.machineById(entry.machineId);
  close = openSheet({
    title: 'Which machine?',
    subtitle: `${ex.name}${session.gymId != null ? ` at ${store.gymName(session.gymId)}` : ''}. Each machine keeps its own weights.`,
    content: el('div.stack', null,
      forThis.length ? el('div.listgroup', null, ...forThis.map(row)) : null,
      others.length ? el('div.section-label', { text: 'Your other machines here' }) : null,
      others.length ? el('div.listgroup', null, ...others.map(row)) : null,
    ),
    actions: [
      {
        label: '+ Add a machine',
        onSelect: () => machineEditor({ name: ex.name, gymId: session.gymId, exerciseId: entry.exerciseId, onSaved: (m) => pick(m.id) }),
      },
      ...(current ? [{ label: 'Edit name or photo', variant: 'ghost', onSelect: () => machineEditor({ machine: current, gymId: current.gymId, onSaved: onDone }) }] : []),
      ...(entry.machineId ? [{ label: 'Clear the machine', variant: 'ghost', onSelect: () => pick(null) }] : []),
      { label: 'Cancel', variant: 'ghost' },
    ],
  });
}

export function confirmDeleteMachine(machine) {
  confirmSheet({
    title: `Remove ${machine.name}?`,
    subtitle: 'Its photo and name go. The sets logged on it stay in your history, still separate from other machines.',
    confirmLabel: 'Remove',
    onConfirm: () => store.deleteMachine(machine.id),
  });
}
