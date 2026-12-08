// Usage: node dataParser/import-poe2db-regex.mjs [id ...]
import fs from 'node:fs';
import path from 'node:path';
import { POERE_CLASSES, classData, supplement } from './regex-poere.mjs';

const root = path.resolve(import.meta.dirname, '..');
const cacheDir = path.join(import.meta.dirname, '.cache-poe2db');
const outDir = path.join(root, 'renderer', 'public', 'data', 'regex');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/lucasC-deOliveira/guia-do-exilado)';

const ATTRS = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'];
const variants = (slug, attrs) => attrs.map((a) => [a, `${slug}_${a}`]);
const single = (slug) => [['', slug]];

const WORD = { tablet: { en: 'tab', pt: 'bua' }, relic: { en: 'rel', pt: 'quia' } };

const decimals = (raw) => raw.flatMap((l, i) => (/\d\.\d/.test(l) ? [i] : []));

const SETS = {
  tablet: ['Abyss', 'Breach', 'Delirium', 'Expedition', 'Irradiated', 'Overseer', 'Ritual', 'Temple'].map((t) => [t.toLowerCase(), `${t}_Tablet`]),
  relic: ['Amphora', 'Coffer', 'Incense', 'Seal', 'Tapestry', 'Urn', 'Vase'].map((t) => [t.toLowerCase(), `${t}_Relic`]),
  helmets: variants('Helmets', ATTRS),
  body: variants('Body_Armours', ATTRS),
  gloves: variants('Gloves', ATTRS),
  boots: variants('Boots', ATTRS),
  shields: variants('Shields', ['str', 'str_dex', 'str_int']),
  bucklers: single('Bucklers'),
  foci: single('Foci'),
  quivers: single('Quivers'),
  wands: single('Wands'),
  sceptres: single('Sceptres'),
  swords1: single('One_Hand_Swords'),
  axes1: single('One_Hand_Axes'),
  maces1: single('One_Hand_Maces'),
  spears: single('Spears'),
  claws: single('Claws'),
  daggers: single('Daggers'),
  flails: single('Flails'),
  bows: single('Bows'),
  crossbows: single('Crossbows'),
  staves: single('Staves'),
  qstaves: single('Quarterstaves'),
  swords2: single('Two_Hand_Swords'),
  axes2: single('Two_Hand_Axes'),
  maces2: single('Two_Hand_Maces'),
  talismans: single('Talismans'),
  traps: single('Traps'),
  amulets: single('Amulets'),
  rings: single('Rings'),
  belts: single('Belts'),
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page(lang, slug) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, `${lang}_${slug}.html`);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  await sleep(1500);
  const res = await fetch(`https://poe2db.tw/${lang}/${slug}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${lang}/${slug}: HTTP ${res.status}`);
  const html = await res.text();
  fs.writeFileSync(file, html);
  return html;
}

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const text = (html) =>
  String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<span class=.ndash.>[^<]*<\/span>/g, '—')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m])
    .replace(/[ \t]+/g, ' ')
    .trim();

function modsView(html) {
  const key = 'new ModsView(';
  const i = html.indexOf(key);
  if (i < 0) throw new Error('ModsView not found');
  const s = html.slice(i + key.length);
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === String.fromCharCode(92)) esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return JSON.parse(s.slice(0, j + 1));
    }
  }
  throw new Error('ModsView not closed');
}

const NUM = /\(\s*-?[\d.]+\s*[—–-]\s*-?[\d.]+\s*\)|\d+(?:\.\d+)?/g;
const template = (line) => line.replace(NUM, '#').trim();
const lines = (html) => text(html).split('\n').map((l) => l.trim()).filter(Boolean);
const maxOf = (line) => Math.max(0, ...[...line.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])));

const shown = (html) => [...html.matchAll(/<div class="(?:implicitMod|property)">(.*?)<\/div>/g)].flatMap((m) => lines(m[1]));

function cards(html) {
  return html
    .split('<div class="flex-shrink-0">')
    .slice(1)
    .map((chunk) => {
      const card = chunk.slice(0, 4000);
      const name = /<a class="whiteitem[^"]*"[^>]*>([^<]+)<\/a>/.exec(card)?.[1];
      return name ? { name: text(name), extra: shown(card) } : null;
    })
    .filter(Boolean);
}

const NAMES_PT = JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'names-pt.json'), 'utf8'));
function ptName(en) {
  const find = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (typeof o[en] === 'string') return o[en];
    for (const v of Object.values(o)) {
      const hit = find(v);
      if (hit) return hit;
    }
    return null;
  };
  const hit = find(NAMES_PT);
  if (!hit) throw new Error(`no Portuguese name for ${en}`);
  return hit;
}
const implicitOf = (html) => shown(/<div class="implicitMod">.{0,1500}?<div class="separator">/s.exec(html)?.[0] ?? '');

async function build(id, pages) {
  const bases = new Map();
  const mods = new Map();
  const extra = { en: new Set(), pt: new Set() };
  for (const [sub, slug] of pages) {
    const us = await page('us', slug);
    const pt = await page('pt', slug);
    const en = modsView(us);
    const br = modsView(pt);
    const perPage = id === 'tablet' || id === 'relic';
    const title = slug.replace(/_/g, ' ');
    const enCards = perPage ? [{ name: title, extra: implicitOf(us) }] : cards(us);
    const ptCards = perPage ? [{ name: ptName(title), extra: implicitOf(pt) }] : cards(pt);
    if (!enCards.length) throw new Error(`${slug}: no bases found`);
    enCards.forEach((c, i) => {
      const p = ptCards[i];
      if (!bases.has(c.name)) bases.set(c.name, { en: c.name, pt: p?.name ?? c.name, sub });
      c.extra.forEach((l) => extra.en.add(template(l)));
      p?.extra.forEach((l) => extra.pt.add(template(l)));
    });
    // Portuguese rows are matched by modifier code (hover id); position is the fallback.
    const byHover = new Map((br.normal ?? []).filter((r) => r.hover).map((r) => [r.hover, r]));
    (en.normal ?? []).forEach((r, i) => {
      const gen = Number(r.ModGenerationTypeID);
      if (!(Number(r.DropChance) > 0) || (gen !== 1 && gen !== 2)) return;
      const p = byHover.get(r.hover) ?? br.normal?.[i];
      const raw = lines(r.str);
      const enLines = raw.map(template);
      // Rows without game text show the internal stat name ("some stat +% [#]").
      if (!enLines.length || enLines.some((l) => /^[a-z]/.test(l))) return;
      const key = `${gen}|${enLines.join('|')}`;
      const cur = mods.get(key) ?? { gen, en: enLines, pt: p ? lines(p.str).map(template) : [], max: 0, subs: new Set() };
      cur.max = Math.max(cur.max, maxOf(raw[0]));
      const dec = decimals(raw);
      if (dec.length) cur.dec = [...new Set([...(cur.dec ?? []), ...dec])];
      if (sub) cur.subs.add(sub);
      mods.set(key, cur);
    });
  }
  const data = {
    bases: [...bases.values()],
    mods: [...mods.values()].map((m) => ({ ...m, subs: [...m.subs] })),
    extra: { en: [...extra.en], pt: [...extra.pt] },
    ...(WORD[id] && { word: WORD[id] }),
  };
  await supplement(id, data.mods);
  save(id, data);
}

function save(id, data) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify(data));
  console.log(`${id}: ${data.bases.length} bases, ${data.mods.length} mods`);
}

const want = process.argv.slice(2);
let failed = 0;
for (const [id, pages] of Object.entries(SETS)) {
  if (want.length && !want.includes(id)) continue;
  try {
    await build(id, pages);
  } catch (e) {
    failed++;
    console.log(`ERROR ${id}: ${e.message}`);
  }
}
for (const id of Object.keys(POERE_CLASSES)) {
  if (want.length && !want.includes(id)) continue;
  try {
    save(id, await classData(id));
  } catch (e) {
    failed++;
    console.log(`ERROR ${id}: ${e.message}`);
  }
}
if (failed) process.exit(1);
