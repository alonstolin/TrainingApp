/** How the ranks work, in the athlete's words. The rules themselves are in core/ranks.js and core/running.js. */

import { el, fmtWeight } from '../dom.js';
import { ladderRungs, rankTabs } from '../arcade.js';
import { RANKS, rankSteps } from '../../core/ranks.js';
import { formatDuration } from '../../core/dates.js';
import { SPEED_GOAL_SEC, DISTANCE_RUNGS } from '../../program/running.js';

/** An invented lift, worked out by the same rule as a real one. */
const EXAMPLE = { start: 60, goal: 80, increment: 2.5, reps: 8 };

const part = (key, title, ...children) =>
  el('section.card.stack', { dataset: { guide: key } }, el('h2.section-label', { text: title, style: { margin: '0' } }), ...children);

const points = (...lines) => el('ul.guide-points', null, ...lines.map(([lead, text]) => el('li', null, el('strong', { text: `${lead} ` }), text)));

/** A whole ladder in full colour: nobody stands on it. */
const wholeLadder = (texts) => ladderRungs(RANKS.map((name, i) => ({ name, text: texts[i] })), RANKS.length);

export default function mountRankGuide(root) {
  const { start, goal, increment, reps } = EXAMPLE;
  root.appendChild(
    el('div.screen', null,
      el('header.page-head', null,
        el('h1.page-title', { text: 'Ranks' }),
        el('div.page-sub', { text: `Eight ranks, from ${RANKS[0]} up to ${RANKS.at(-1)}. Strength and running each have their own.` }),
      ),
      rankTabs('guide'),
      el('div.stack-lg', null,
        part('strength', 'Strength',
          el('p', { text: 'Every lift has its own rank. It shows how far you are from your first weight to the goal you chose.' }),
          points(
            ['Set a goal.', 'In My ranks, tap a lift and pick a weight and a number of reps.'],
            ['Start at Iron.', 'Your first full week with a set of that many reps puts you on the ladder. A light week can’t start it.'],
            ['Climb.', 'Lift the next rank’s weight for your reps, in one set, and the rank is yours. If your goal is close, one weight can earn two ranks.'],
            ['Reach Legend.', 'That is your goal weight. Then set a higher one.'],
          ),
          el('p.small.muted', { text: `Example: you start at ${start} kg, and your goal is ${goal} kg for ${reps} reps.` }),
          wholeLadder(rankSteps(start, goal, increment).map((s) => `${fmtWeight(s.weightKg)} kg`)),
          points(
            ['Machines are separate.', 'The same exercise on two machines has two goals and two ranks. A barbell or dumbbell lift is the same everywhere.'],
            ['Lighter days are safe.', 'Lifting less never lowers a rank. Changing the goal does move the ladder.'],
            ['The rank on Today', 'is the average of your ranked lifts, rounded down.'],
          ),
        ),
        part('speed', 'Running: 5K time',
          el('p', { text: `Legend is 5 km in ${formatDuration(SPEED_GOAL_SEC)}. The other ranks are spread evenly between your starting time and that.` }),
          points(
            ['Your start', 'is your fastest run of 5 km or more from before the running season. Without one, it is your first run of 5 km in the season.'],
            ['Only a boss race climbs.', 'Running other days faster earns nothing, so easy runs can stay easy.'],
          ),
          el('p.small.muted', { text: 'Both running ranks appear in My ranks once you set up the running season from Today.' }),
        ),
        part('distance', 'Running: long run',
          el('p', { text: 'Your longest weekly long run sets this rank. The distances are the same for everyone.' }),
          wholeLadder(DISTANCE_RUNGS.map((km) => `${fmtWeight(km)} km`)),
          points(['No big jumps.', `A long run counts up to 10% past your longest run of the last 30 days. Going further that day earns nothing extra. With no run in those 30 days, it counts as ${fmtWeight(DISTANCE_RUNGS[0])} km at most.`]),
        ),
        part('nothing', 'What doesn’t count',
          el('p', { text: 'Workouts done, extra sets and extra kilometres don’t move a rank. Neither does beating your ghost: that is a race against your last full week.' }),
        ),
      ),
    ),
  );
}
