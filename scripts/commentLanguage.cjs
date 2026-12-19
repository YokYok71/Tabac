// Code comments are in English (CLAUDE.md, convention 8). This module finds
// comment blocks whose PROSE is French, for `englishComments.test.ts`.
//
// Built from the inventory used for the 19 Dec 2026 translation pass (about
// 6,500 French comment lines, 99 % precision on a hand-checked sample). Two
// halves:
//   - extraction: comments only, never strings — the TypeScript parser's own
//     comment ranges for JS/TS (a regex cannot tell `//` in a string or a
//     regex literal from a comment), `#` for YAML, `<!-- -->` plus script and
//     style comments for HTML;
//   - classification: a score of French function words against English ones,
//     after removing quotations (« … », "…", `…`), so an English comment that
//     cites a French UI label or the user's words is NOT flagged.
// Short French fragments with no function words (one or two words) are not
// caught; the test aims at prose, which is what a developer has to read.
"use strict";

const FR = new Set(("le la les des une est pas que qui dans pour avec sur cette ces sont du au aux ne n'est c'est être " +
  "il elle ils elles nous vous mais où donc quand comme sans fait très aussi encore déjà jamais toujours rien " +
  "lui leur leurs son sa ses ma mes notre votre ça cela ceci celui celle ceux car puis alors entre après avant depuis " +
  "parce lorsque chaque tout tous toute toutes même autre autres peut doit faut sinon ici là ainsi qu'il qu'on " +
  "l'utilisateur d'un d'une qu'un qu'une n'a n'y s'il c'était était sera serait ont avait été fois vers chez selon " +
  "pourquoi comment voici voilà oui jusqu quoi dont seul seule seulement plutôt surtout lors " +
  "et ou un de en à y se qu'elle n'en n'ont").split(/\s+/));
// Also common in English or in code: half weight.
const WEAK = new Set(["en", "de", "a", "y", "se", "un", "ou", "et", "la", "le", "on", "sur", "est", "ne", "car", "sans", "fait", "entre", "son", "ont", "ces"]);
const EN = new Set(("the and is of to in that it for with not this are be was were by from an or as at which have has " +
  "but when if then than so do does did can could would should will its their they there what only also into because " +
  "it's don't doesn't isn't we you one no any every after before here").split(/\s+/));

function stripQuotes(s) {
  return s
    .replace(/«[^»]*»/g, " ")
    .replace(/“[^”]*”/g, " ")
    .replace(/"[^"]{0,400}"/g, " ")
    .replace(/`[^`]{0,300}`/g, " ")
    .replace(/(^|[\s(])'[^'\n]{8,200}'(?=[\s.,;:)]|$)/g, "$1 ")
    .replace(/https?:\/\/\S+/g, " ");
}
function words(s) {
  return (s.toLowerCase().match(/[a-zà-ÿœæ]+(?:['’][a-zà-ÿ]+)?/g) || []).map(w => w.replace("’", "'"));
}
function score(s) {
  let fr = 0, en = 0;
  const distinct = new Set();
  const w = words(s);
  for (const x of w) {
    if (FR.has(x)) { fr += WEAK.has(x) ? 0.5 : 1; distinct.add(x); }
    else if (/^(l|d|qu|n|s|j|c)'[a-zà-ÿ]{2,}/.test(x)) { fr++; distinct.add("elision"); }
    else if (EN.has(x)) en++;
    if (/[éèêàçùûôîœ]/.test(x) && !FR.has(x)) { fr += 0.5; distinct.add("accent"); }
  }
  return { fr, en, n: w.length, d: distinct.size };
}
function frenchSentence(s) {
  const r = score(s);
  if (r.d < 2) return false;
  return (r.fr >= 3 && r.fr > r.en * 1.3) || (r.fr >= 2 && r.en === 0 && r.n >= 3);
}
/** Strip comment markers from a raw comment block. */
function body(raw) {
  return raw.replace(/^\s*\/\/+!?/gm, "").replace(/^\/\*+|\*+\/$/g, "").replace(/^\s*\*(?!\/)\s?/gm, "")
    .replace(/^<!--|-->$/g, "").replace(/^\s*#/gm, "");
}
/** True when the comment text reads as French prose (quotations excluded). */
function isFrenchProse(text) {
  const j = stripQuotes(String(text).replace(/\s+/g, " "));
  const tot = score(j);
  if (tot.d >= 2 && tot.fr >= 2 && tot.fr > tot.en * 1.3) return true;
  return j.split(/(?<=[.!?;])\s+|\s[—–]\s|:\s/).some(frenchSentence);
}

function lineStarts(text) { const s = [0]; for (let i = 0; i < text.length; i++) if (text[i] === "\n") s.push(i + 1); return s; }
function lineOf(starts, pos) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= pos) lo = m; else hi = m - 1; }
  return lo + 1;
}

function jsComments(ts, text, fileName, offset) {
  const kind = /\.tsx$/.test(fileName) ? ts.ScriptKind.TSX : /\.ts$/.test(fileName) ? ts.ScriptKind.TS
    : /\.jsx$/.test(fileName) ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const seen = new Map();
  // JSX text is visible UI, not trivia, yet the scanner reads `// …` inside
  // it as a comment: anything starting within a JsxText span is dropped.
  const jsxText = [];
  const inJsxText = p => jsxText.some(([s, e]) => p >= s && p < e);
  const add = rs => { if (rs) for (const r of rs) if (!seen.has(r.pos) && !inJsxText(r.pos)) seen.set(r.pos, { pos: r.pos + offset, end: r.end + offset, kind: r.kind === ts.SyntaxKind.SingleLineCommentTrivia ? "line" : "block" }); };
  (function collect(n) { if (n.kind === ts.SyntaxKind.JsxText) jsxText.push([n.pos, n.end]); n.forEachChild(collect); })(sf);
  (function walk(n) {
    add(ts.getLeadingCommentRanges(text, n.pos));
    add(ts.getTrailingCommentRanges(text, n.end));
    for (const c of n.getChildren(sf)) walk(c);
  })(sf);
  add(ts.getLeadingCommentRanges(text, sf.endOfFileToken.pos));
  return [...seen.values()].sort((a, b) => a.pos - b.pos);
}
function yamlComments(text) {
  const out = [];
  let pos = 0;
  for (const line of text.split("\n")) {
    let inS = false, inD = false, idx = -1;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === "'" && !inD) inS = !inS;
      else if (c === '"' && !inS) inD = !inD;
      else if (c === "#" && !inS && !inD && (i === 0 || /\s/.test(line[i - 1]))) { idx = i; break; }
    }
    if (idx >= 0) out.push({ pos: pos + idx, end: pos + line.length, kind: "line" });
    pos += line.length + 1;
  }
  return out;
}
function htmlComments(ts, text) {
  const out = [];
  const scripts = [];
  const sre = /<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = sre.exec(text))) scripts.push({ tag: m[1].toLowerCase(), start: m.index + m[0].indexOf(">") + 1, body: m[2] });
  const inScript = p => scripts.some(s => p >= s.start && p < s.start + s.body.length);
  const re = /<!--[\s\S]*?-->/g;
  while ((m = re.exec(text))) if (!inScript(m.index)) out.push({ pos: m.index, end: m.index + m[0].length, kind: "block" });
  for (const s of scripts) {
    if (s.tag === "script") out.push(...jsComments(ts, s.body, "inline.js", s.start));
    else { const cre = /\/\*[\s\S]*?\*\//g; let c; while ((c = cre.exec(s.body))) out.push({ pos: s.start + c.index, end: s.start + c.index + c[0].length, kind: "block" }); }
  }
  return out.sort((a, b) => a.pos - b.pos);
}

/**
 * Comment blocks of one file: consecutive line comments on adjacent lines are
 * merged, so a paragraph is judged as a whole. Returns [{ start, end, text }].
 */
function commentBlocks(ts, file, text) {
  let cs;
  if (/\.ya?ml$/.test(file)) cs = yamlComments(text);
  else if (/\.html$/.test(file)) cs = htmlComments(ts, text);
  else if (/\.(ts|tsx|js|jsx|cjs|mjs)$/.test(file)) cs = jsComments(ts, text, file, 0);
  else return [];
  const ls = lineStarts(text);
  const blocks = [];
  for (const c of cs) {
    const sl = lineOf(ls, c.pos), el = lineOf(ls, Math.max(c.pos, c.end - 1));
    const raw = text.slice(c.pos, c.end);
    const ownLine = /^\s*$/.test(text.slice(ls[sl - 1], c.pos));
    const prev = blocks[blocks.length - 1];
    if (prev && c.kind === "line" && prev.kind === "line" && prev.end + 1 === sl && ownLine === prev.ownLine) {
      prev.end = el; prev.raws.push(raw);
    } else blocks.push({ start: sl, end: el, kind: c.kind, ownLine, raws: [raw] });
  }
  return blocks.map(b => ({ start: b.start, end: b.end, text: b.raws.map(body).join("\n") }));
}

/** French comment blocks of one file: [{ start, end, excerpt }]. */
function frenchComments(ts, file, text) {
  return commentBlocks(ts, file, text)
    .filter(b => isFrenchProse(b.text))
    .map(b => ({ start: b.start, end: b.end, excerpt: b.text.replace(/\s+/g, " ").trim().slice(0, 80) }));
}

module.exports = { isFrenchProse, commentBlocks, frenchComments };
