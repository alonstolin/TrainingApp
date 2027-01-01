/** Ranks — every weight lift in the program and both running goals: how far each has come. */

import { el, onTap, append, fmtWeight } from '../dom.js';
import * as store from '../../data/store.js';
import { currentLifts, blocks, goalSheet, ladderSheet, unranked, runRows, rankTabs } from '../arcade.js';
import { RANKS, overallRank } from '../../core/ranks.js';
import { needsMachine } from '../../core/plans.js';
import { rankBadge, rankColour, rankGlow } from '../sprites.js';
import { machineThumb } from '../machines.js';
import { navigate } from '../../router.js';

function liftRow(lift) {
  const name = lift.rank ? RANKS[lift.rank.rank] : null;
  const where = lift.machineId ? store.machineName(lift.machineId) : needsMachine(lift.exerciseId) && lift.gymId ? store.gymName(lift.gymId) : null;
  const status = !lift.goal
    ? 'Set a goal'
    : !lift.rank
      ? `Not ranked until a set of ${lift.reps} in a full week`
      : lift.rank.next
        ? `${lift.rank.next.name} at ${fmtWeight(lift.rank.next.weightKg)} ${lift.unit}`
        : 'Goal reached';
  return onTap(
    el('button.liftrow', { type: 'button', dataset: { lift: lift.key }, style: name ? rankGlow(name, 78) : {} },
      name ? rankBadge(name, 56) : machineThumb(store.machineById(lift.machineId), { size: 48 }),
      el('span.grow', null,
        el('span.listitem-title', { text: lift.name }),
        where ? el('span.xs.muted', { text: where }) : null,
        lift.rank ? blocks(lift.rank.progress, rankColour(name)) : null,
        el('span.row-between.small', null,
          el('span', { text: status, class: lift.goal ? 'muted' : 'gain' }),
          el('span.num', { text: [lift.best, lift.goal?.weightKg].filter((x) => x != null).map(fmtWeight).join(' / ') + (lift.best != null || lift.goal ? ` ${lift.unit}` : '') }),
        ),
      ),
    ),
    () => (lift.goal ? ladderSheet(lift) : goalSheet(lift)),
  );
}

export default function mountRanks(root) {
  const screen = el('div.screen');
  root.appendChild(screen);
  const render = () => {
    screen.textContent = '';
    const followed = currentLifts();
    const lifts = followed ?? [];
    const overall = overallRank(lifts);
    append(screen, [
      onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: '‹ Today' }), () => navigate('/')),
      el('header.page-head', { style: { marginTop: '0.75rem' } },
        el('h1.page-title', { text: 'Ranks' }),
        el('div.page-sub', { text: overall ? `Overall: ${RANKS[overall.rank]}, the average of your ranked lifts` : followed ? unranked(lifts) : 'Strength ranks need a program.' }),
      ),
      rankTabs('mine'),
      lifts.length
        ? el('section.stack', { dataset: { ranks: 'strength' } }, el('div.section-label', { text: 'Strength', style: { margin: '0' } }), ...lifts.map(liftRow))
        : followed
          ? el('div.card', null, el('p.small.muted', { text: 'Log a workout in your program first. Each exercise you lift weights on appears here.' }))
          : el('div.card.stack', { dataset: { ranksNoProgram: '' } },
              el('p.small.muted', { text: 'Choose a program to follow. Each exercise you lift weights on in it gets a rank here.' }),
              onTap(el('button.btn', { type: 'button', text: 'Choose a program' }), () => navigate('/programs')),
            ),
      el('p.small.muted', {
        style: { marginTop: '1.25rem' },
        text: 'For strength, only the weight you lift counts. You start at Iron with your first weight, and your goal is Legend. A set counts once it has the reps you chose.',
      }),
      store.runSeason()
        ? el('section.stack', { dataset: { ranks: 'running' }, style: { marginTop: '1.5rem' } }, el('div.section-label', { text: 'Running', style: { margin: '0' } }), ...runRows())
        : null,
    ]);
  };
  render();
  return { unmount: store.subscribe(render) };
}
