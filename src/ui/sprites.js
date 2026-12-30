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
  Iron: { colours: ['#7d93c4', '#46598c', '#c0d2ff'], emblem: 'bar' },
  Bronze: { colours: ['#e8823a', '#94481a', '#ffb67a'], emblem: 'chevron' },
  Silver: { colours: ['#b4c6e6', '#6c80ab', '#f0f6ff'], emblem: 'chevrons' },
  Gold: { colours: ['#ffc21f', '#a86c00', '#ffe676'], emblem: 'star' },
  Platinum: { colours: ['#22d3bb', '#0f7a6c', '#8ffbec'], emblem: 'star', wings: true },
  Diamond: { colours: ['#3d9bff', '#1a52b8', '#a8d6ff'], emblem: 'gem', wings: true },
  Master: { colours: ['#ad62ff', '#5e27b8', '#dcbcff'], emblem: 'gem', crown: true },
  Legend: { colours: ['#ff3f68', '#9c1638', '#ffa3b6'], emblem: 'star', crown: true, wings: true },
};

/** The rank's light colour, for its name and its progress bar. */
export const rankColour = (name) => BADGES[name].colours[2];

/** A panel in the rank's colours: a solid block behind the badge, `edge` long, then the plain panel. */
export const rankGlow = (name, edge, to = 'right') => ({
  borderColor: BADGES[name].colours[0],
  background: `linear-gradient(to ${to}, ${BADGES[name].colours[1]} ${edge}px, var(--surface-2) ${edge}px)`,
});

export function rankBadge(name, size) {
  const { colours: [m, d, l], emblem, crown, wings } = BADGES[name];
  const over = (base, top) => [...base].map((c, i) => (top && top[i] && top[i] !== '.' ? top[i] : c)).join('');
  const rows = Array.from({ length: 19 }, (_, y) => {
    const shield = `....${over(SHIELD[y - 3] ?? '........', EMBLEM[emblem][y - 7])}`;
    const winged = wings && WINGS[y] ? over(WINGS[y], shield) : shield;
    return crown ? over(winged, CROWN[y]) : winged;
  });
  return sprite(mirror(rows), { o: '#130a33', d, m, l, w: '#fff', y: '#ffd23f' }, size, `${name} rank`);
}

const LIFTER = mirror([
  'kk..........', 'kkk.........', 'kkkggggggggg', 'kkk..f......', 'kk...ff.....', '.....ff..hhh', '......f.hhhh', '......ffhfff',
  '......ffhfef', '........ffff', '.......bbfff', '......bbbbbb', '.......bbbbb', '.......bbbbb', '........yyyy', '........pppp',
  '.......pppp.', '.......ppp..', '.......pp...', '.......ff...', '.......ff...', '......www...',
]);
export const lifter = (size) =>
  sprite(LIFTER, { k: '#ff4058', g: '#d5e0f5', f: '#e0a070', h: '#4a2c1a', e: '#141414', b: '#2f8bff', y: '#ffd23f', p: '#35e0f0', w: '#fff' }, size);

const GHOST = mirror(['...gg', '.gggg', '.gkkg', '.gkkg', 'ggggg', 'ggggg', 'ggggg', 'gg.gg', 'g...g']);
export const ghostSprite = (size) => sprite(GHOST, { g: '#7ff0ff', k: '#130a33' }, size);
