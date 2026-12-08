// Usage: node dataParser/import-poe2db-craft.mjs [slug ...] (no arguments = every class; pages cached in dataParser/.cache-poe2db/)
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const cacheDir = path.join(import.meta.dirname, '.cache-poe2db');
const outDir = path.join(root, 'renderer', 'public', 'data', 'craft');
const UA = 'Mozilla/5.0 (compatible; guia-do-exilado-import; +https://github.com/lucasC-deOliveira/guia-do-exilado)';

export const CLASSES = [
  { slug: 'Bows', group: 'weapon', kind: 'bow' },
  { slug: 'Rings', group: 'jewellery', kind: 'ring' },
  { slug: 'Amulets', group: 'jewellery', kind: 'amulet' },
  { slug: 'Belts', group: 'jewellery', kind: 'belt' },
  { slug: 'Body_Armours_str', group: 'armour', kind: 'body', attr: 'str' },
  { slug: 'Body_Armours_dex', group: 'armour', kind: 'body', attr: 'dex' },
  { slug: 'Body_Armours_int', group: 'armour', kind: 'body', attr: 'int' },
  { slug: 'Body_Armours_str_dex', group: 'armour', kind: 'body', attr: 'str_dex' },
  { slug: 'Body_Armours_str_int', group: 'armour', kind: 'body', attr: 'str_int' },
  { slug: 'Body_Armours_dex_int', group: 'armour', kind: 'body', attr: 'dex_int' },
  { slug: 'Shields_str', group: 'offhand', kind: 'shield', attr: 'str' },
  { slug: 'Shields_str_dex', group: 'offhand', kind: 'shield', attr: 'str_dex' },
  { slug: 'Shields_str_int', group: 'offhand', kind: 'shield', attr: 'str_int' },
];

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
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m])
    .replace(/[ \t]+/g, ' ')
    .trim();

function modsView(html) {
  const key = 'new ModsView(';
  const i = html.indexOf(key);
  if (i < 0) throw new Error('ModsView não encontrado');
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
  throw new Error('ModsView sem fim');
}

const idOf = (hover) => decodeURIComponent(String(hover ?? '')).replace(/^[?]s=/, '').replace(/^Data[^A-Za-z]+Mods[^A-Za-z]+/, '');
const tagsOf = (row) => (row.mod_no ?? []).map((h) => (/data-tag="([^"]+)"/.exec(h) || [])[1]).filter(Boolean);
const linkName = (html) => text(/>([^<]+)<\/a>/.exec(String(html))?.[1] ?? html);

function modRow(r, pt, src) {
  const out = {
    id: r.hover ? idOf(r.hover) : r.Code ?? '',
    fam: (r.ModFamilyList ?? [])[0] ?? '',
    gen: Number(r.ModGenerationTypeID),
    lvl: Number(r.Level),
    w: Number(r.DropChance),
    tags: tagsOf(r).filter((t) => !/_mod$/.test(t)),
    en: text(r.str),
    pt: pt ? text(pt.str) : '',
  };
  if (src === 'normal') out.name = { en: r.Name, pt: pt?.Name ?? r.Name };
  if (src === 'desecrated') out.lord = (tagsOf(r).find((t) => /_mod$/.test(t)) ?? '').replace(/_mod$/, '');
  if (src === 'desecrated') out.name = { en: r.Name, pt: pt?.Name ?? r.Name };
  if (src === 'socket') {
    out.essence = { en: linkName(r.Name), pt: pt ? linkName(pt.Name) : linkName(r.Name) };
  }
  if (src === 'source') {
    out.name = { en: r.Name, pt: pt?.Name ?? r.Name };
  }
  if (src === 'essence') {
    out.essence = { en: linkName(r.Name), pt: pt ? linkName(pt.Name) : linkName(r.Name) };
    out.perfect = r.IsPerfect === '1' || r.IsPerfect === 1;
    out.alloy = !!r.IsAlloy;
    out.removes = !!r.Removes;
    out.req = Number(r.reqlvl ?? 0);
    out.items = r.spawn_no ?? [];
  }
  return out;
}

function zip(en, pt, src, filter) {
  const rows = [];
  en.forEach((r, i) => {
    const p = pt[i] && (pt[i].Level === r.Level && JSON.stringify(pt[i].ModFamilyList) === JSON.stringify(r.ModFamilyList)) ? pt[i] : null;
    if (filter && !filter(r)) return;
    rows.push(modRow(r, p, src));
  });
  return rows;
}

function bases(html, slug) {
  const m = new RegExp(`id="(${slug}Item|[A-Za-z]+BaseItem)"`).exec(html);
  const start = m ? m.index : -1;
  if (start < 0) return [];
  const end = html.indexOf('id="ModifiersCalc"', start);
  const block = html.slice(start, end > 0 ? end : start + 400000);
  return block
    .split('<div class="flex-shrink-0">')
    .slice(1)
    .map((card) => {
      const name = /<a class="whiteitem[^"]*"[^>]*>([^<]+)<\/a>/.exec(card)?.[1];
      if (!name) return null;
      const img = /<img[^>]*src="([^"]+)"/.exec(card)?.[1] ?? '';
      const props = [...card.matchAll(/<div class="property">(.*?)<\/div>/g)].map((m) => text(m[1]));
      const req = text(/<div class="requirements">(.*?)<\/div>/.exec(card)?.[1] ?? '');
      const implicit = [...card.matchAll(/<div class="implicitMod">(.*?)<\/div>/g)].flatMap((m) => text(m[1]).split('\n')).filter(Boolean);
      const lvl = Number(/Level (\d+)/.exec(req)?.[1] ?? /Nível (\d+)/.exec(req)?.[1] ?? 0);
      return { name: text(name), img, props, req, lvl, implicit };
    })
    .filter(Boolean);
}

function socketRows(en, pt) {
  return en.map((r, i) => ({
    name: { en: linkName(r.Name), pt: pt[i] ? linkName(pt[i].Name) : linkName(r.Name) },
    fam: (r.ModFamilyList ?? [])[0] ?? '',
    en: text(r.str),
    pt: pt[i] ? text(pt[i].str) : '',
  }));
}

const SOURCES = [
  ['soul', 'soul'],
  ['destruction', 'destruction'],
  ['chronomancy', 'chronomancy'],
  ['marksman', 'marksman'],
  ['decay', 'decay'],
  ['berserking', 'berserking'],
  ['breach_otherworldly', 'otherworldly'],
  ['breach_minion', 'genesis_minion'],
  ['breach_caster', 'genesis_caster'],
  ['corrupted', 'corrupted'],
  ['corruption_upgrade', 'sacrifice'],
];
function sources(en, pt) {
  const out = [];
  for (const [key, id] of SOURCES) {
    const rows = en[key] ?? [];
    if (!rows.length) continue;
    const title = (x) => text(x?.config?.[key]?.title ?? id).replace(/\s+/g, ' ');
    out.push({
      id,
      title: { en: title(en), pt: title(pt) },
      rows: rows.map((r, i) => {
        const p = pt[key]?.[i];
        const row = modRow(r, p && p.Level === r.Level ? p : null, 'source');
        row.gen = Number(r.ModGenerationTypeID);
        return row;
      }),
    });
  }
  return out;
}

// Class pages are titled with the slug, so official names come from the app's name list.
const NAMES_PT = JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'names-pt.json'), 'utf8'));
function classTitle({ slug, attr }) {
  const en = (attr ? slug.slice(0, -(attr.length + 1)) : slug).replace(/_/g, ' ');
  const pt = NAMES_PT.classes?.[en];
  if (!pt) throw new Error(`sem nome em português para a classe ${en}`);
  return { en, pt };
}

const imgDir = path.join(root, 'renderer', 'public', 'icons', 'bases');
async function localImage(url) {
  if (!url) return '';
  const file = url.split('/').pop().replace(/[^A-Za-z0-9._-]/g, '_');
  const dest = path.join(imgDir, file);
  if (!fs.existsSync(dest) || fs.statSync(dest).size < 100) {
    try {
      fs.mkdirSync(imgDir, { recursive: true });
      await sleep(150);
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    } catch {
      return url;
    }
  }
  return 'icons/bases/' + file;
}

async function build(cls) {
  const [us, pt] = await Promise.all([page('us', cls.slug), page('pt', cls.slug)]);
  const en = modsView(us);
  const br = modsView(pt);
  const enBases = bases(us, cls.slug);
  const ptBases = bases(pt, cls.slug);
  const data = {
    slug: cls.slug,
    group: cls.group,
    kind: cls.kind,
    attr: cls.attr ?? '',
    code: en.opt?.ItemClassesCode ?? '',
    title: classTitle(cls),
    bases: enBases.map((b, i) => ({ ...b, pt: ptBases[i]?.name ?? b.name, ptProps: ptBases[i]?.props ?? b.props, ptImplicit: ptBases[i]?.implicit ?? b.implicit })),
    mods: zip(en.normal ?? [], br.normal ?? [], 'normal', (r) => Number(r.DropChance) > 0 && ['1', '2'].includes(String(r.ModGenerationTypeID))),
    essences: [],
    alloys: [],
    desecrated: zip(en.desecrated ?? [], br.desecrated ?? [], 'desecrated'),
    sockets: socketRows(en.socketable ?? [], br.socketable ?? []),
    sources: sources(en, br),
  };
  const ess = zip([...(en.essence ?? []), ...(en.perfect_essence ?? [])], [...(br.essence ?? []), ...(br.perfect_essence ?? [])], 'essence');
  data.essences = ess.filter((r) => !r.alloy);
  data.alloys = ess.filter((r) => r.alloy);
  for (const b of data.bases) b.img = await localImage(b.img);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${cls.slug}.json`), JSON.stringify(data));
  console.log(`${cls.slug}: ${data.bases.length} bases, ${data.mods.length} tiers, ${data.essences.length} essências, ${data.desecrated.length} profanados`);
  return { slug: cls.slug, group: cls.group, kind: cls.kind, attr: cls.attr ?? '', title: data.title, bases: data.bases.length };
}

const want = process.argv.slice(2);
const list = want.length ? CLASSES.filter((c) => want.includes(c.slug)) : CLASSES;
const index = [];
const failed = [];
for (const c of list) {
  try {
    index.push(await build(c));
  } catch (e) {
    failed.push(c.slug);
    console.log(`ERRO ${c.slug}: ${e.message}`);
  }
}
// A class that failed would vanish from the Craft tab: keep the old index instead.
if (failed.length) {
  console.log(`index.json não foi regravado (falharam: ${failed.join(', ')})`);
  process.exitCode = 1;
} else if (!want.length) fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ source: 'poe2db.tw', generated: new Date().toISOString().slice(0, 10), classes: index }));
