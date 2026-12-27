/**
 * Which functions of the app did the tests run?
 *
 * WebKit cannot report it and a page's counters die when it reloads, so for the
 * full test run the local server hands out each file with one call added to the
 * top of every function: `__ran("src/…js:<offset>")`. Only `npm run test:all`
 * does this; the files on disk and the published app are never touched.
 */

import { parse } from 'acorn';

const FUNCTION = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** Every function in a module: { start, end, body: { start, end, braces } }. */
export function functionsIn(source) {
  const found = [];
  const walk = (node) => {
    if (FUNCTION.has(node.type)) {
      found.push({ start: node.start, end: node.end, body: { start: node.body.start, end: node.body.end, braces: node.body.type === 'BlockStatement' } });
    }
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) if (typeof child?.type === 'string') walk(child);
    }
  };
  walk(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }));
  return found;
}

export function withReports(source, path) {
  const inserts = [];
  for (const { start, body } of functionsIn(source)) {
    const call = `globalThis.__ran?.("${path}:${start}")`;
    if (body.braces) inserts.push([body.start + 1, `${call};`]);
    // An arrow's bare expression has to stay one expression.
    else inserts.push([body.start, `(${call},`], [body.end, ')']);
  }
  // From the end, so earlier offsets hold; of two at one spot, an outer arrow's opening goes first.
  let out = source;
  for (const [at, text] of inserts.map((x, i) => [...x, i]).sort((a, b) => b[0] - a[0] || b[2] - a[2])) out = out.slice(0, at) + text + out.slice(at);
  return out;
}
