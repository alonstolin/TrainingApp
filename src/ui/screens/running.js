/** The running program — set it up, see its weeks, change the days. */

import { el, onTap, append, scrollTop } from '../dom.js';
import { toast } from '../toast.js';
import * as store from '../../data/store.js';
import { withSeason, validRunDays } from '../../core/running.js';
import { activeLog } from '../../core/plans.js';
import { CURRENT_PROGRAM } from '../../program/index.js';
import { navigate } from '../../router.js';

const DOW = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const DEFAULT_DAYS = { skill: 2, long: 6 };

/** One row of weekday chips; `onPick` hears the new day. */
function dayRow(label, slot, current, onPick) {
  return el('div', null,
    el('div.eyebrow', { style: { marginBottom: '0.4rem' }, text: label }),
    el('div.chips', { dataset: { runDays: slot } },
      ...DOW.map(([dow, name]) =>
        onTap(el('button.chip', { type: 'button', text: name, dataset: { dow: String(dow) }, 'aria-pressed': String(current === dow) }), () => onPick(dow)),
      ),
    ),
  );
}

function weekList(program, week) {
  return el('div.listgroup', { dataset: { seasonWeeks: '' } },
    ...program.runPlan.map((w) => {
      const target = w.long.km ? `${w.long.km} km race` : `${w.long.minutes} min`;
      return el('div.listitem', { dataset: { state: w.week < week ? 'done' : w.week === week ? 'now' : 'next' } },
        el(`span.listitem-mark${w.week < week ? '.listitem-mark--run' : ''}`),
        el('span.grow', null,
          el('div.listitem-title', { text: `${w.label} · ${w.stage}` }),
          el('div.listitem-sub', { text: `${w.skill.name} · long run ${target}` }),
        ),
        w.week === week ? el('span.pill.pill--good', { text: 'NOW' })
          : w.long.boss ? el('span.pill.pill--t1', { text: 'BOSS' })
          : w.down ? el('span.pill.pill--deload', { text: 'LIGHT' })
          : null,
      );
    }),
  );
}

export default function mountRunning(root) {
  const screen = el('div.screen');
  root.appendChild(screen);
  let entry = 'base';
  let restarting = false;
  let days = { ...(store.runSeason()?.days ?? DEFAULT_DAYS) };

  const daysBlock = (onChange) => {
    const pick = (slot) => (dow) => {
      days = { ...days, [slot]: dow };
      onChange();
    };
    return el('div.stack', null,
      dayRow('Skill run', 'skill', days.skill, pick('skill')),
      dayRow('Long run', 'long', days.long, pick('long')),
      validRunDays(days)
        ? el('p.xs.dim', { text: 'Avoid the day after a heavy leg workout for the skill run.' })
        : el('div.banner.banner--warn', null, el('span.small', { text: 'Leave at least one full day between the two runs.' })),
    );
  };

  const setup = () => {
    const option = (key, title, text) =>
      onTap(
        el('button.listitem', { type: 'button', dataset: { entry: key }, 'aria-pressed': String(entry === key) },
          el(`span.listitem-mark${entry === key ? '.listitem-mark--run' : ''}`),
          el('span.grow', null, el('div.listitem-title', { text: title }), el('div.listitem-sub', { text })),
          entry === key ? el('span.pill.pill--good', { text: 'PICKED' }) : null,
        ),
        () => { entry = key; render(); },
      );
    return el('div.stack-lg', null,
      el('p.small.muted', { text: `Twelve weeks, two runs a week: easy running first, then hills, tempo and intervals. You race a 5K boss in weeks 6 and 12. ${restarting ? 'Starting again goes back to the first week' : 'It replaces the 10K plan'}; the runs you logged stay.` }),
      el('div.stack', null,
        el('div.section-label', { text: 'Can you run 30 minutes easily today?' }),
        el('div.listgroup', null,
          option('base', 'Yes, without stopping', 'Start at week 1.'),
          option('walk', 'Not yet, or not sure', 'Three weeks of running with walk breaks first.'),
        ),
      ),
      el('div.stack', null, el('div.section-label', { text: 'Your running days' }), daysBlock(render)),
      onTap(el('button.btn.btn--primary.btn--xl.btn--block', { type: 'button', text: 'Start the season', disabled: !validRunDays(days) }), () => {
        restarting = false;
        store.startRunSeason({ entry, days });
        toast('Season started', { kind: 'good' });
        navigate('/');
      }),
      restarting ? onTap(el('button.btn.btn--ghost.btn--block', { type: 'button', text: 'Keep the current season' }), () => { restarting = false; days = { ...store.runSeason().days }; render(); }) : null,
    );
  };

  const overview = (season) => {
    const program = withSeason(CURRENT_PROGRAM, season);
    const { week } = store.runCursor();
    const cleared = week > program.runPlan.length;
    return el('div.stack-lg', null,
      cleared
        ? el('div.card.card--accent', { dataset: { seasonClear: '' } },
            el('div.hero-title', { text: 'Season clear' }),
            el('p.small.muted', { style: { marginTop: '0.4rem' }, text: 'Both bosses are done. Until you start again, Today keeps you going with one easy run with strides and one 40-minute run a week.' }),
          )
        : null,
      weekList(program, week),
      el('div.stack', null,
        el('div.section-label', { text: 'Your running days' }),
        daysBlock(() => {
          if (validRunDays(days)) store.setRunDays(days);
          render();
        }),
      ),
      onTap(el('button.btn.btn--ghost.btn--block', { type: 'button', text: cleared ? 'Run the season again' : 'Restart the season' }), () => {
        entry = cleared ? 'base' : season.entry;
        restarting = true;
        render();
        scrollTop();
      }),
    );
  };

  // The original program runs its own 10K plan. Setting up here would replace a
  // season that is only waiting for a program to go beside.
  const unavailable = () =>
    el('div.stack', { dataset: { runningUnavailable: '' } },
      el('p.small.muted', { text: 'The running program goes beside one of the programs you loaded. Follow one of them and it is here, at the week you left it.' }),
      onTap(el('button.btn.btn--primary.btn--block', { type: 'button', text: 'Choose a program' }), () => navigate('/programs')),
    );

  const render = () => {
    const season = store.runSeason();
    screen.textContent = '';
    append(screen, [
      el('header.page-head', null,
        onTap(el('button.btn.btn--sm.btn--ghost', { type: 'button', text: '‹ Today' }), () => navigate('/')),
        el('h1.page-title', { text: 'Running program', style: { marginTop: '0.75rem' } }),
      ),
      !activeLog(store.getState().meta) ? unavailable() : season && !restarting ? overview(season) : setup(),
    ]);
  };
  render();
  return { unmount: store.subscribe(render) };
}
