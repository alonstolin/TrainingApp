/** Today while following a structured program: its next workout, plus the runs. */

import { el, onTap, append } from '../dom.js';
import { openSheet } from '../sheet.js';
import { textSheet } from '../stepper.js';
import { toast } from '../toast.js';
import { begin, startAndGo, sessionCard, notices, resumeBlock, loggedToday, programsButton, routesFor } from '../todayparts.js';
import { rankPanel, stageClear } from '../arcade.js';
import { lifter } from '../sprites.js';
import * as store from '../../data/store.js';
import { resolveToday, alternatives } from '../../core/schedule.js';
import { activeLog, planCursor, weekInfo } from '../../core/plans.js';
import { runLoadWarnings } from '../../core/progression.js';
import { painQuestion } from '../../core/running.js';
import { trainingDate, formatRelativeDate, dayName, dayOfWeek, addDays } from '../../core/dates.js';
import { navigate } from '../../router.js';

/** The next training weekday after `date`, or `date` itself when it is one. */
function nextTrainingDay(days, date) {
  for (let i = 0; i < 7; i++) if (days.includes(dayOfWeek(addDays(date, i)))) return addDays(date, i);
  return date;
}

/** Where are you training? The machines and their weights follow from it. */
function gymChips(meta) {
  const chips = el('div.chips', { dataset: { gymPicker: '' } });
  for (const g of meta.gyms ?? []) {
    chips.appendChild(
      onTap(el('button.chip', { type: 'button', text: g.name, 'aria-pressed': String(meta.lastGymId === g.id) }), () => store.setMeta({ lastGymId: g.id })),
    );
  }
  chips.appendChild(
    onTap(el('button.chip', { type: 'button', text: '+ Add a gym', dataset: { addGym: '' } }), () =>
      textSheet({
        title: 'Gym name',
        subtitle: 'Machines and their weights are kept per gym.',
        placeholder: 'e.g. Downtown',
        onSubmit: (v) => {
          const g = store.addGym(v);
          store.setMeta({ lastGymId: g.id });
        },
      }),
    ),
  );
  return el('div', null, el('div.eyebrow', { style: { marginBottom: '0.4rem' } }, 'Training at'), chips);
}

/** Asked the day after a run: next-morning pain decides whether the plan moves on. */
function painCard(run) {
  const answer = (v) => store.updateSession(run.id, (s) => { s.run.painNext = v; });
  return el('div.card', { dataset: { painQuestion: '' } },
    el('div.listitem-title', { text: 'Any pain the morning after your last run?' }),
    el('p.small.muted', { style: { margin: '0.35rem 0 0.75rem' }, text: 'Count it from 3 out of 10. Tired muscles don’t count. Pain in one spot on a bone means stop running and get it checked.' }),
    el('div.btn-row', null,
      onTap(el('button.btn', { type: 'button', text: 'No' }), () => answer('no')),
      onTap(el('button.btn', { type: 'button', text: 'Yes, 3 or more' }), () => answer('yes')),
    ),
  );
}

function workoutCard(session, { kicker }) {
  return el(
    'div.hero',
    { dataset: { workout: session.plan.workoutKey } },
    el('div.row-between', null,
      el('div.grow', null,
        el('div.hero-kicker', null,
          el('span.eyebrow', { text: kicker }),
          session.weekLabel ? el('span.pill.pill--deload', { text: session.weekLabel.toUpperCase() }) : null,
        ),
        el('div.hero-title', { text: session.name }),
      ),
      lifter(76),
    ),
    el('ul.stack', { style: { marginTop: '0.9rem', gap: '0.25rem' } },
      ...session.entries.map((e) =>
        el('li.row-between.small', null, el('span.truncate.grow', { text: e.name }), el('span.dim.num', { text: e.label })),
      ),
    ),
  );
}

export function renderPlanToday(screen, rerender) {
  const { meta, sessions } = store.getState();
  const base = store.baseState();
  const date = trainingDate();
  const log = activeLog(meta);
  const program = store.programOf(log);
  const open = store.activeSession();
  screen.textContent = '';

  if (!program) {
    append(screen, [
      el('header.page-head', null, el('h1.page-title', { text: 'Today' })),
      el('div.stack', null,
        el('div.banner.banner--warn', null, el('span.small', { text: 'The programs file is missing on this phone. Load it again to carry on where you were.' })),
        onTap(el('button.btn.btn--primary.btn--block', { type: 'button', text: 'Load programs' }), () => navigate('/programs')),
      ),
    ]);
    return;
  }

  const cursor = planCursor(sessions, log, program);
  const info = weekInfo(program, cursor.week);
  const startWorkout = (w) => startAndGo(store.resolveWorkout(w.week, w.workoutKey, log));
  const settledToday = sessions.filter((s) => s.date === date && s.status !== 'in_progress');
  const liftedToday = settledToday.some((s) => s.programRef?.logId === log.id && s.status === 'completed');
  const isTrainingDay = log.days.includes(dayOfWeek(date));

  append(screen, [
    el('header.page-head', null,
      el('div.eyebrow', { text: `${dayName(date)} · ${formatRelativeDate(date)}` }),
      el('h1.page-title', { text: open ? 'Session in progress' : 'Today' }),
      el('div.page-sub', {
        text: [store.logName(log.id), cursor.finished ? 'finished' : `Week ${cursor.week} of ${program.weeks}`, info.block].filter(Boolean).join(' · '),
      }),
    ),
    el('div.mesostrip', { style: { marginBottom: '1.25rem' } },
      ...Array.from({ length: program.weeks }, (_, i) => {
        const w = i + 1;
        const light = weekInfo(program, w).light;
        const state = cursor.finished || w < cursor.week ? 'done' : w > cursor.week ? 'todo' : light ? 'deload' : 'current';
        return el('span', { dataset: { state, role: light ? 'deload' : 'work' } });
      }),
    ),
  ]);
  const blocks = el('div.stack-lg');
  screen.appendChild(blocks);
  append(blocks, [stageClear(rerender), rankPanel(), ...notices(base)]);
  if (open) blocks.appendChild(resumeBlock(open));

  // ---- the runs due today: a track of its own beside the program
  const season = store.runSeason();
  if (!open && !season) {
    blocks.appendChild(
      el('div.banner.banner--info', { dataset: { runningBanner: '' } },
        el('span.grow.small', { text: 'Your new running program is ready: 12 weeks, two runs a week, and a 5K boss in weeks 6 and 12.' }),
        onTap(el('button.btn.btn--sm', { type: 'button', text: 'Set up' }), () => navigate('/running')),
      ),
    );
  }
  const hurt = open ? null : painQuestion(base.sessions, season);
  if (hurt) blocks.appendChild(painCard(hurt));
  const today = resolveToday(base, store.runProgram());
  const isRun = (c) => c?.track === 'run';
  const runs = open ? [] : [today.primary, ...today.also].filter(isRun);
  const optionalRuns = open ? [] : today.optional.filter(isRun);

  const chooseOther = () => {
    // Closed before starting anything: the sheet outlives navigation.
    let close = () => {};
    const row = (track, title, sub, go, tag) =>
      onTap(
        el('button.listitem', { type: 'button' },
          el(`span.listitem-mark.listitem-mark--${track}`),
          el('span.grow', null, el('div.listitem-title', { text: title }), el('div.listitem-sub.truncate', { text: sub })),
          tag ? el('span.pill', { text: tag }) : null,
        ),
        () => {
          close();
          go();
        },
      );
    const workouts = cursor.queue.slice(0, program.workouts.length).map((w, i) =>
      row('lift', program.workouts.find((x) => x.key === w.workoutKey).name, `Week ${w.week}`, () => startWorkout(w), i === 0 ? 'NEXT' : null),
    );
    const runRows = alternatives(base, store.runProgram())
      .filter((a) => a.track === 'run' && !a.unavailable)
      .map((a) => row('run', a.session.name, a.subtitle ?? '', () => begin(a.session)));
    close = openSheet({
      title: 'Train something else',
      subtitle: 'Doing workouts out of order is fine. The one you leave stays next.',
      content: el('div.listgroup', null, ...workouts, ...runRows),
    });
  };

  const skip = (session) =>
    openSheet({
      title: `Skip ${session.name}?`,
      subtitle: `It is recorded as skipped in ${store.logName(log.id)}, and the next workout moves up.`,
      actions: [
        {
          label: 'Mark as skipped',
          variant: 'danger',
          onSelect: () => {
            store.skipSession(session);
            toast('Marked as skipped');
            rerender();
          },
        },
        { label: 'Cancel', variant: 'ghost' },
      ],
    });

  const runBlock = (card, hero) => {
    const group = el('div.stack', { dataset: { runCard: '' } }, sessionCard(card, { hero }));
    // A season run is planned inside its own limits.
    if (card.session.target?.km && !season) {
      for (const w of runLoadWarnings(base.sessions, { km: card.session.target.km, date }, { today: date, priorInjury: meta.priorLowerLimbInjury === true })) {
        group.appendChild(el('div.banner.banner--warn', null, el('span.small', { text: w.message })));
      }
    }
    group.appendChild(
      onTap(el(`button.btn.btn--block${hero ? '.btn--primary.btn--xl' : ''}`, { type: 'button', text: `Start ${card.session.name}` }), () => begin(card.session)),
    );
    group.appendChild(
      onTap(el('button.btn.btn--ghost.btn--block.btn--sm', { type: 'button', text: `Skip ${card.session.name}` }), () => skipRun(card)),
    );
    group.appendChild(routesFor(card));
    return group;
  };
  const skipRun = (card) =>
    openSheet({
      title: `Skip ${card.session.name}?`,
      subtitle: season ? 'It is recorded as skipped. The week moves on when its long run is done.' : 'It is recorded as skipped and the 10K plan carries on.',
      actions: [
        { label: 'Mark as skipped', variant: 'danger', onSelect: () => { store.skipSession(card.session, { mesocycle: store.cursors().mesocycle }); toast('Marked as skipped'); rerender(); } },
        { label: 'Cancel', variant: 'ghost' },
      ],
    });

  // ---- a run leads only on a day with no workout due
  const workoutDue = isTrainingDay && !liftedToday && !cursor.finished;
  const leadRun = !workoutDue && runs.length > 0;
  if (leadRun) runs.forEach((c, i) => blocks.appendChild(runBlock(c, i === 0)));

  // ---- the program
  if (!open && cursor.finished) {
    blocks.appendChild(
      el('div.stack', null,
        el('div.card.card--accent', { dataset: { finished: '' } },
          el('div.hero-title', { text: `${program.name} is finished` }),
          el('p.small.muted', { style: { marginTop: '0.4rem' }, text: `${cursor.completed} of ${cursor.total} workouts done. The log stays in History and Progress.` }),
        ),
        onTap(el('button.btn.btn--primary.btn--block', { type: 'button', text: 'Choose the next program' }), () => navigate('/programs')),
        // The running season can outlast the program, and a run can be done on any day.
        season ? onTap(el('button.btn.btn--ghost.btn--block', { type: 'button', text: 'Something else' }), chooseOther) : null,
      ),
    );
  } else if (!open) {
    const session = store.resolveWorkout(cursor.next.week, cursor.next.workoutKey, log);
    const planned = nextTrainingDay(log.days, liftedToday ? addDays(date, 1) : date);
    const kicker = workoutDue ? 'Today’s workout' : `Next workout · ${dayName(planned)}`;
    blocks.appendChild(
      el('div.stack', null,
        liftedToday
          ? el('div.banner.banner--good', null, el('span.small', { text: 'Workout done for today.' }))
          : !workoutDue && !leadRun
            ? el('div.banner.banner--info', null, el('span.small', { text: 'No workout is planned today. Train anyway if you want to.' }))
            : null,
        workoutCard(session, { kicker }),
        gymChips(meta),
        onTap(
          el(`button.btn.btn--block${workoutDue || !leadRun ? '.btn--xl' : ''}${workoutDue ? '.btn--primary' : ''}`, { type: 'button', text: `Start ${session.name}`, dataset: { startWorkout: '' } }),
          () => startAndGo(session),
        ),
        el('div.btn-row', null,
          onTap(el('button.btn.btn--ghost', { type: 'button', text: 'Something else' }), chooseOther),
          onTap(el('button.btn.btn--ghost', { type: 'button', text: 'Skip' }), () => skip(session)),
        ),
      ),
    );
  }

  // ---- this week at a glance
  if (!cursor.finished) {
    blocks.appendChild(
      el('div.stack', { dataset: { planWeek: '' } },
        el('div.section-label', { text: `Week ${cursor.week}${info.label ? ` · ${info.label}` : ''}` }),
        el('div.listgroup', null,
          ...cursor.thisWeek.map((w) =>
            el('div.listitem', null,
              el(`span.listitem-mark.listitem-mark--${w.status === 'skipped' ? 'skipped' : 'lift'}`),
              el('span.grow.listitem-title', { text: w.name }),
              w.status ? el(`span.pill${w.status === 'completed' ? '.pill--good' : ''}`, { text: w.status === 'completed' ? 'DONE' : 'SKIPPED' }) : null,
            ),
          ),
        ),
      ),
    );
  }

  if (!leadRun && runs.length) append(blocks, [el('div.section-label', { text: 'Also today' }), ...runs.map((c) => runBlock(c, false))]);
  if (optionalRuns.length) {
    append(blocks, [
      el('div.stack', null,
        el('div.section-label', { text: today.restByDefault ? 'Optional · rest by default' : 'Optional' }),
        ...optionalRuns.map((c) =>
          onTap(el('button.btn.btn--block', { type: 'button', text: `Start ${c.session.name} · ${c.session.label}` }), () => begin(c.session)),
        ),
      ),
    ]);
  }
  if (settledToday.length) blocks.appendChild(loggedToday(settledToday));
  if (season) blocks.appendChild(onTap(el('button.btn.btn--ghost.btn--block', { type: 'button', text: 'Running program', dataset: { running: '' } }), () => navigate('/running')));
  blocks.appendChild(programsButton());
}
