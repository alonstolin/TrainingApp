/** Pixel art, drawn from character grids: one letter is one pixel. */

const NS = 'http://www.w3.org/2000/svg';

/** Each run of one colour in a row becomes one rectangle of that colour's path. */
function sprite(rows, colours, size, label = null) {
  const width = rows[0].length;
  const svg = document.createElementNS(NS, 'svg');
  const attrs = {
    viewBox: `0 0 ${width} ${rows.length}`, width: size, height: Math.round((size * rows.length) / width),
    'shape-rendering': 'crispEdges', class: 'sprite', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }),
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const [letter, fill] of Object.entries(colours)) {
    const runs = rows.flatMap((row, y) => [...row.matchAll(new RegExp(`${letter}+`, 'g'))].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`));
    if (!runs.length) continue;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('fill', fill);
    path.setAttribute('d', runs.join(''));
    svg.appendChild(path);
  }
  return svg;
}

/** The left half is drawn; the right half is its mirror image. */
const mirror = (rows) => rows.map((r) => r + [...r].reverse().join(''));

const SHIELD = [
  '........', '..oooooo', '.ollllll', '.olmmmmm', '.olmmmmm', '.olmmmmm', '.olmmmmm', '.olmmmmm',
  '.olmmmmm', '.odmmmmm', '..odmmmm', '..odmmmm', '...odmmm', '....oddm', '.....ood', '.......o',
];
// Emblems start on the shield's fifth row.
const EMBLEM = {
  bar: ['........', '...ww...', '...wwwww', '...wwwww', '...ww...'],
  chevron: ['........', '.......w', '......ww', '.....www', '....www.', '....w...'],
  chevrons: ['.......w', '......ww', '.....ww.', '....ww.w', '......ww', '.....ww.', '....ww..'],
  star: ['.......w', '.......w', '...wwwww', '....wwww', '.....www', '....www.', '....w...'],
  gem: ['.....www', '....wwww', '...wwwww', '....wwww', '.....www', '......ww', '.......w'],
};
const CROWN = ['.......y...y', '.......yy.yy', '.......yyyyy', '.......yyyyy'];
const WINGS = { 5: 'll..........', 6: 'llll........', 7: 'lllll.......', 8: '.llll.......', 9: '.mmmm.......', 10: '..mmm.......', 11: '...mm.......' };

// colours: [middle, dark, light]
const BADGES = {
  Iron: { colours: ['#8b919b', '#5b606a', '#b9bec7'], emblem: 'bar' },
  Bronze: { colours: ['#c4763a', '#7e4519', '#eaa56f'], emblem: 'chevron' },
  Silver: { colours: ['#aab6c4', '#6d7988', '#e6edf5'], emblem: 'chevrons' },
  Gold: { colours: ['#f5b921', '#9c6c08', '#ffe27a'], emblem: 'star' },
  Platinum: { colours: ['#2fb8a6', '#14695f', '#8df0e2'], emblem: 'star', wings: true },
  Diamond: { colours: ['#3f93f5', '#1a4f9c', '#a5d2ff'], emblem: 'gem', wings: true },
  Master: { colours: ['#9a5cf0', '#54279c', '#d3b2ff'], emblem: 'gem', crown: true },
  Legend: { colours: ['#f0405f', '#8c1730', '#ff9fb0'], emblem: 'star', crown: true, wings: true },
};

/** The rank's light colour, for its name and its progress bar. */
export const rankColour = (name) => BADGES[name].colours[2];

export function rankBadge(name, size) {
  const { colours: [m, d, l], emblem, crown, wings } = BADGES[name];
  const over = (base, top) => [...base].map((c, i) => (top && top[i] && top[i] !== '.' ? top[i] : c)).join('');
  const rows = Array.from({ length: 19 }, (_, y) => {
    const shield = `....${over(SHIELD[y - 3] ?? '........', EMBLEM[emblem][y - 7])}`;
    const winged = wings && WINGS[y] ? over(WINGS[y], shield) : shield;
    return crown ? over(winged, CROWN[y]) : winged;
  });
  return sprite(mirror(rows), { o: d, d, m, l, w: '#fff', y: '#ffd23f' }, size, `${name} rank`);
}

const LIFTER = mirror([
  'kk..........', 'kkk.........', 'kkkggggggggg', 'kkk..f......', 'kk...ff.....', '.....ff..hhh', '......f.hhhh', '......ffhfff',
  '......ffhfef', '........ffff', '.......bbfff', '......bbbbbb', '.......bbbbb', '.......bbbbb', '........yyyy', '........pppp',
  '.......pppp.', '.......ppp..', '.......pp...', '.......ff...', '.......ff...', '......www...',
]);
export const lifter = (size) =>
  sprite(LIFTER, { k: '#e5484d', g: '#aab6c4', f: '#e0a070', h: '#4a2c1a', e: '#141414', b: '#3987e5', y: '#ffd23f', p: '#4a5a86', w: '#fff' }, size);

const GHOST = mirror(['...gg', '.gggg', '.gkkg', '.gkkg', 'ggggg', 'ggggg', 'ggggg', 'gg.gg', 'g...g']);
export const ghostSprite = (size) => sprite(GHOST, { g: '#a9c7ff', k: '#0d0d0d' }, size);
