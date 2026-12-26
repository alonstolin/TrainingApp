/** Today — the home screen. What to do right now, and one big button to start it. */

import { el, onTap, append } from '../dom.js';
import { openSheet } from '../sheet.js';
import { stepper } from '../stepper.js';
import { toast } from '../toast.js';
import { begin, sessionCard, notices, resumeBlock, loggedToday, programsButton, routesFor } from '../todayparts.js';
import { renderPlanToday } from './plan-today.js';
import * as store from '../../data/store.js';
import { CURRENT_PROGRAM } from '../../program/index.js';
import { MUSCLE_LABELS } from '../../program/exercises.js';
import { resolveToday, alternatives, overlapWarning } from '../../core/schedule.js';
import { activeLog } from '../../core/plans.js';
import { weekPicture } from '../../core/attendance.js';
import { runLoadWarnings } from '../../core/progression.js';
import { getExercise } from '../../program/exercises.js';
import { trainingDate, formatRelativeDate, dayName } from '../../core/dates.js';
import { navigate } from '../../router.js';

const ROLE_LABEL = { probe: 'probe week', test: 'test week', deload: 'deload' };

/**
 * Start a session. On days with a bodyweight-plus lift the bodyweight is asked
 * for first: weighted pull-up strength and every percentage of its reference
 * are computed on bodyweight + load, so a stale number silently shifts the
 * prescription (SYNTHESIS §1.5).
 */
function startAndGo(resolved, extra = {}) {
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

function skipCard(card, onDone) {
  openSheet({
    title: `Skip ${card.session.name}?`,
    subtitle:
      'It gets recorded as missed and stays visible in your history. The next session moves up — nothing is silently lost.',
    actions: [
      {
        label: 'Mark as skipped',
        variant: 'danger',
        onSelect: () => {
          const c = store.cursors();
          store.skipSession(card.session, { mesocycle: c.mesocycle });
          toast('Marked as skipped');
          onDone();
        },
      },
      { label: 'Cancel', variant: 'ghost' },
    ],
  });
}

/**
 * Start a specific lift day now. Routes through `alternatives` rather than
 * touching the cursor, so nothing is skipped or consumed — swapping the order
 * of two sessions must not cost you one.
 */
function startSpecificDay(state, dayKey, onDone) {
  const alt = alternatives(state, CURRENT_PROGRAM).find((a) => a.session.dayKey === dayKey);
  if (!alt) return false;
  onDone();
  startAndGo(alt.session);
  return true;
}

function chooseOther(state, onDone) {
  const alts = alternatives(state, CURRENT_PROGRAM);

  // Forward-declared: the row handlers are built before openSheet returns its
  // close function, and they MUST close it. The sheet host lives outside #app,
  // so a sheet left open survives navigation and its backdrop then silently
  // swallows every tap on the screen underneath.
  let close = () => {};

  const content = el(
    'div.listgroup',
    null,
    ...alts.map((a) =>
      onTap(
        el(
          'button.listitem',
          { type: 'button' },
          el(`span.listitem-mark.listitem-mark--${a.track}`),
          el(
            'span.grow',
            null,
            el('div.listitem-title', { text: a.session.name }),
            el('div.listitem-sub.truncate', { text: a.subtitle ?? '' }),
          ),
          a.isNext
            ? el('span.pill', { text: 'NEXT' })
            : a.unavailable
              ? el('span.pill.pill--warn', { text: 'NOT THIS WEEK' })
              : a.optional
                ? el('span.pill', { text: 'BONUS' })
                : null,
        ),
        () => {
          if (a.unavailable) {
            toast('The bonus day is for probe weeks only — it would push this week past the volume band.');
            return;
          }
          close();
          onDone();
          startAndGo(a.session);
        },
      ),
    ),
  );

  close = openSheet({
    title: 'Train something else',
    subtitle: 'Anything here can be done today. Your place in the program follows what you actually do.',
    content,
  });
}

/**
 * The week in one line, expanding into direct sets per muscle: done (solid)
 * plus still ahead in the projection (light), against the band (shaded). A
 * details element, so it is collapsed by default and needs no state of its own.
 */
function weekLine(state) {
  const week = weekPicture(state, CURRENT_PROGRAM);
  const { muscles } = week;
  // One scale for every row, so a long bar means more sets, not a smaller band.
  const scale = Math.max(1, ...muscles.map((m) => Math.max(m.band?.max ?? 0, m.done + m.ahead)));
  const pct = (n) => `${(n / scale) * 100}%`;

  const status = week.musclesShort
    ? `${week.musclesShort} muscle${week.musclesShort === 1 ? '' : 's'} short`
    : 'every muscle on track';
  return el(
    'details.card.weekline',
    { dataset: { weekLine: '' } },
    el(
      'summary.weekline-summary',
      null,
      el('span.grow.small', {
        text: `This week: ${week.sessions.done} of ${week.sessions.template} sessions · ${status}${week.role === 'deload' ? ' · deload' : ''}`,
      }),
      el('span.weekline-chev', { 'aria-hidden': 'true', text: '›' }),
    ),
    el(
      'div.stack',
      { style: { gap: '0.5rem', marginTop: '0.75rem' } },
      ...muscles.map((m) =>
        el(
          'div.weekbar',
          { dataset: { muscle: m.muscle, short: m.short ? 'true' : 'false' } },
          el('span.truncate', { text: m.label }),
          el(
            'div.weekbar-track',
            null,
            m.band ? el('span.weekbar-band', { style: { left: pct(m.band.min), width: pct(m.band.max - m.band.min) } }) : null,
            el('span.weekbar-done', { style: { width: pct(m.done) } }),
            el('span.weekbar-ahead', { style: { left: pct(m.done), width: pct(m.ahead) } }),
          ),
          el('span.num.dim', { text: `${m.done} + ${m.ahead}` }),
        ),
      ),
      el('p.xs.dim', {
        text: `Direct sets: done + still ahead as the week is projected from where you are. The outlined span is the target band${
          week.role === 'deload' ? ', cut for the deload' : ''
        }; amber means short of it even if the rest of the week goes to plan.`,
      }),
    ),
  );
}

export default function mountToday(root) {
  const screen = el('div.screen');
  root.appendChild(screen);

  const rerender = () => {
    if (activeLog(store.getState().meta)) {
      renderPlanToday(screen, rerender);
      return;
    }
    const state = store.baseState();
    const today = resolveToday(state, CURRENT_PROGRAM);
    screen.textContent = '';

    // ---- header
    append(screen, [
      el(
        'header.page-head',
        null,
        el('div.eyebrow', { text: `${dayName(today.date)} · ${formatRelativeDate(today.date)}` }),
        el('h1.page-title', { text: today.resume ? 'Session in progress' : today.isRestDay ? 'Rest day' : 'Today' }),
        el('div.page-sub', {
          text:
            today.mesoSource === 'entry-deload'
              ? `Entry deload · one week, then the first probe week · Run week ${Math.min(today.runWeek, CURRENT_PROGRAM.runPlan.length)}`
              : `Block ${today.mesocycle} · Week ${today.weekInMeso} of ${today.blockLength ?? CURRENT_PROGRAM.mesocycleWeeks}${
                  today.role ? ` · ${ROLE_LABEL[today.role] ?? today.role}` : today.isDeload ? ' · deload' : ''
                } · Run week ${Math.min(today.runWeek, CURRENT_PROGRAM.runPlan.length)}`,
        }),
      ),
    ]);

    // ---- mesocycle strip
    const strip = el('div.mesostrip', { style: { marginBottom: '1.25rem' } });
    const blockLength = today.blockLength ?? CURRENT_PROGRAM.mesocycleWeeks;
    for (let w = 1; w <= blockLength; w++) {
      const stateAttr =
        w === today.weekInMeso ? (today.isDeload ? 'deload' : 'current') : w < today.weekInMeso ? 'done' : 'todo';
      strip.appendChild(el('span', { dataset: { state: stateAttr, role: w === blockLength ? 'deload' : w === blockLength - 1 ? 'test' : 'probe' } }));
    }
    screen.appendChild(strip);

    if (today.weekNote) {
      screen.appendChild(
        el('p.small.muted', { text: today.weekNote, style: { marginBottom: '1.25rem' } }),
      );
    }

    const blocks = el('div.stack-lg');
    screen.appendChild(blocks);

    // ---- the structured programs: load the file, or pick one
    if (!today.resume) {
      blocks.appendChild(
        el(
          'div.banner.banner--info',
          { dataset: { programsBanner: '' } },
          el('span.grow.small', {
            text: state.pack ? 'Your structured programs are loaded. Pick the one to follow.' : 'Structured programs can run here, each with its own log.',
          }),
          onTap(el('button.btn.btn--sm', { type: 'button', text: state.pack ? 'Choose' : 'Set up' }), () => navigate('/programs')),
        ),
      );
    }

    // ---- first-run: bodyweight is required for honest weighted pull-up numbers
    if (state.meta.bodyweightKg == null) {
      blocks.appendChild(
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

    append(blocks, notices(state));

    // ---- resume
    if (today.resume) blocks.appendChild(resumeBlock(today.resume));

    // ---- catch-up prompt
    if (!today.resume && today.needsCatchUp) {
      blocks.appendChild(
        el(
          'div.banner.banner--info',
          null,
          el('span.grow.small', {
            text: `You're ${today.drift.lift} lift${today.drift.lift === 1 ? '' : 's'} and ${
              today.drift.run
            } run${today.drift.run === 1 ? '' : 's'} behind schedule. Carry on in order, or skip ahead from Settings — either is fine.`,
          }),
        ),
      );
    }

    // ---- primary session
    if (!today.resume && today.primary) {
      const card = today.primary;
      const group = el('div.stack', null, sessionCard(card, { hero: true }));

      // Which gym? Only asked when there is a choice. Changing it re-resolves
      // the card: cable and machine loads, and any standing swaps, are per gym.
      const gyms = state.meta.gyms ?? [];
      if (card.track === 'lift' && gyms.length > 1) {
        const chips = el('div.chips', { dataset: { gymPicker: '' } });
        for (const g of gyms) {
          const b = el('button.chip', { type: 'button', text: g.name, 'aria-pressed': String(state.meta.lastGymId === g.id) });
          onTap(b, () => store.setMeta({ lastGymId: g.id }));
          chips.appendChild(b);
        }
        group.appendChild(el('div', null, el('div.eyebrow', { style: { marginBottom: '0.4rem' } }, 'Training at'), chips));
      }

      // Muscle-overlap guard. The template spaces overlapping days apart, but the
      // schedule follows what you actually do — fall behind and a 48h gap can
      // compress to 24h without anything looking wrong.
      if (card.track === 'lift') {
        const clash = overlapWarning(state.sessions, CURRENT_PROGRAM, card.session.dayKey);
        if (clash) {
          // Cap the list: naming six muscles reads as noise, and the point lands
          // with two or three.
          const names = clash.muscles.map((m) => (MUSCLE_LABELS[m] ?? m).toLowerCase());
          const shown = names.slice(0, 3);
          const list =
            names.length > 3
              ? `${shown.join(', ')} and more`
              : shown.length > 1
                ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
                : shown[0];
          // "yesterday" has to be true. A session finished this morning is not
          // yesterday, and saying so undermines every other number in the app.
          const when = clash.since.date === trainingDate() ? 'earlier today' : 'yesterday';
          const swapTo = clash.suggestion ? CURRENT_PROGRAM.liftDays[clash.suggestion.split(':')[1]] : null;

          const warnBlock = el('div.stack', { style: { gap: '0.5rem' } });
          const banner = el(
            'div.banner.banner--warn',
            null,
            el('span.grow.small', {
              text: `You trained ${list} ${when} on ${
                clash.since.prescriptionSnapshot?.name ?? 'your last session'
              }. ${card.session.name} leans on the same muscles, so today's heavy work will be worth less.`,
            }),
          );
          warnBlock.appendChild(banner);

          if (swapTo) {
            warnBlock.appendChild(
              el(
                'div.btn-row',
                null,
                onTap(
                  el('button.btn.btn--sm', { type: 'button', text: `Do ${swapTo.name} instead` }),
                  () => {
                    if (!startSpecificDay(state, clash.suggestion, rerender)) {
                      toast('Could not switch — pick one from “Something else”.');
                    }
                  },
                ),
              ),
            );
          }
          // Above the card, not below it: a six-exercise card can push a warning
          // off-screen entirely, and this one is meant to change what you do next.
          group.insertBefore(warnBlock, group.firstChild);
        }
      }

      // Race week: legs light, or none inside 48 h of the 10K (SYNTHESIS §4.4).
      if (card.track === 'lift' && today.raceWeek && card.session.dayKey === 'lift:B') {
        group.insertBefore(
          el(
            'div.banner.banner--warn',
            null,
            el('span.grow.small', {
              text: today.raceWeek.recommendSkip
                ? `The 10K is in about ${today.raceWeek.hoursToLongRun}h. Legs are prescribed light — skipping them is the better call this close. Upper-body work is unchanged.`
                : 'Race week: leg work is halved and kept easy so nothing lingers into the 10K. Pull-ups and curls are unchanged.',
            }),
          ),
          group.firstChild,
        );
      }

      // Running-load rails on the planned distance — single-run spike and
      // weekly jump (SYNTHESIS §3.1).
      if (card.track === 'run' && card.session.target.km) {
        for (const w of runLoadWarnings(state.sessions, { km: card.session.target.km, date: today.date }, {
          today: today.date,
          priorInjury: state.meta.priorLowerLimbInjury === true,
        })) {
          group.appendChild(el('div.banner.banner--warn', null, el('span.small', { text: w.message })));
        }
      }

      group.appendChild(
        onTap(
          el('button.btn.btn--primary.btn--xl.btn--block', { type: 'button', text: `Start ${card.session.name}` }),
          () => startAndGo(card.session),
        ),
      );
      group.appendChild(
        el(
          'div.btn-row',
          null,
          onTap(el('button.btn.btn--ghost', { type: 'button', text: 'Something else' }), () =>
            chooseOther(state, rerender),
          ),
          onTap(el('button.btn.btn--ghost', { type: 'button', text: 'Skip' }), () => skipCard(card, rerender)),
        ),
      );
      if (card.track === 'run') group.appendChild(routesFor(card));
      blocks.appendChild(group);
    }

    // ---- the week, directly below the hero (on a rest day, below the rest card)
    const week = weekLine(state);
    if (!today.isRestDay || today.resume) blocks.appendChild(week);

    // ---- also today
    if (!today.resume && today.also.length) {
      const group = el('div.stack', null, el('div.section-label', { text: 'Also today' }));
      for (const card of today.also) {
        group.appendChild(
          onTap(el('button', { type: 'button', style: { display: 'block', width: '100%', textAlign: 'left' } }, sessionCard(card)), () =>
            startAndGo(card.session),
          ),
        );
        // Beside the card, not inside it: the card is one big start button.
        if (card.track === 'run') group.appendChild(routesFor(card));
      }
      blocks.appendChild(group);
    }

    // ---- rest day
    if (!today.resume && today.isRestDay) {
      const done = today.completedToday.length;
      blocks.appendChild(
        el(
          'div.stack',
          null,
          el(
            'div.card',
            null,
            el('div.hero-title', { text: done ? 'Done for today' : today.restByDefault ? 'Rest day — by design' : 'Nothing scheduled' }),
            el('p.small.muted', {
              style: { marginTop: '0.5rem' },
              text: done
                ? 'Session logged. Recovery is where the adaptation actually happens.'
                : today.restByDefault
                  ? (today.role === 'test'
                      ? 'Test week: the optional run and bonus day are off by default so the RPE-9 triples are honest. Bone needs a rest day too.'
                      : 'The long run is 8 km or more now, so the optional run is off by default. Take it only if the legs feel fresh.')
                  : 'Rest is programmed, not a gap. Train anyway if you want to — it will slot in correctly.',
            }),
          ),
          onTap(el('button.btn.btn--block', { type: 'button', text: 'Train something anyway' }), () =>
            chooseOther(state, rerender),
          ),
        ),
      );
    }
    if (today.isRestDay && !today.resume) blocks.appendChild(week);

    // ---- optional extras
    if (!today.resume && today.optional.length) {
      const group = el('div.stack', null, el('div.section-label', { text: 'Optional' }));
      for (const card of today.optional) {
        group.appendChild(
          onTap(
            el(
              'button.listitem',
              { type: 'button', style: { border: '1px solid var(--line)', borderRadius: 'var(--r-md)', background: 'var(--surface)' } },
              el(`span.listitem-mark.listitem-mark--${card.track}`),
              el(
                'span.grow',
                null,
                el('div.listitem-title', { text: card.session.name }),
                el('div.listitem-sub.truncate', {
                  text: card.session.focus ?? card.session.label ?? '',
                }),
              ),
            ),
            () => startAndGo(card.session),
          ),
        );
      }
      blocks.appendChild(group);
    }

    // ---- what you did today
    if (today.completedToday.length) blocks.appendChild(loggedToday(today.completedToday));

    blocks.appendChild(programsButton());
  };

  rerender();
  const unsub = store.subscribe(rerender);
  return { unmount: unsub };
}
