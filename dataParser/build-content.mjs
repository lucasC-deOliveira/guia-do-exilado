// Usage: npm run content (the outputs are generated: edit content/, never them)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const at = (...p) => path.join(root, ...p);

const BUILD_KEYS = ['format', 'order', 'id', 'name', 'class', 'ascendancy', 'skill', 'summary', 'summaryEn', 'purposes', 'languages', 'creator', 'image', 'status', 'league', 'playstyle', 'damage', 'investment', 'difficulty', 'difficultyEn', 'links'];
const BUILD_REQUIRED = ['name', 'class', 'ascendancy', 'skill', 'summary', 'summaryEn', 'creator'];
const CREATOR_KEYS = ['id', 'name', 'youtube', 'twitch', 'mobalytics', 'maxroll'];
const GUIDE_KEYS = ['format', 'order', 'notes', 'id', 'title', 'category', 'level', 'desc', 'creator', 'readMin', 'cover', 'about', 'chapters'];
const CATEGORIES = ['campanha', 'endgame', 'farm', 'crafting', 'economia'];
const LEVELS = ['iniciante', 'intermediario', 'avancado'];
const BLOCKS = ['p', 'h', 'rarity', 'cur', 'flow', 'callout', 'table', 'image', 'code', 'tree', 'goto', 'links'];
const BLOCK_LISTS = { rarity: ['items'], cur: ['items'], links: ['items'], table: ['head', 'rows'] };
const BLOCK_FIELDS = { flow: ['before', 'after', 'cur'], code: ['label', 'pattern'], goto: ['label', 'route'], image: ['src'] };

export function buildContent({ write = true } = {}) {
  const errors = [];
  const fail = (where, msg) => errors.push(`${where}: ${msg}`);

  const readJson = (file) => {
    const where = path.relative(root, file).replaceAll('\\', '/');
    if (!fs.existsSync(file)) return fail(where, 'arquivo não encontrado');
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    } catch (e) {
      return fail(where, 'o JSON tem erro de digitação (' + e.message + ')');
    }
  };
  const dirs = (p) => (fs.existsSync(at(p)) ? fs.readdirSync(at(p), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : []);
  const unknown = (where, obj, keys) => Object.keys(obj).filter((k) => !keys.includes(k)).forEach((k) => fail(where, `campo desconhecido "${k}"`));
  const byOrder = (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.id.localeCompare(b.id);

  // A name without "/" is a file of the item folder; otherwise a path inside renderer/public/.
  const image = (where, folder, value) => {
    if (!value) return value;
    const local = !value.includes('/');
    const file = local ? at(folder, value) : at('renderer/public', value);
    if (!fs.existsSync(file)) fail(where, `imagem não encontrada: ${value}`);
    return local ? `${folder}/${value}` : value;
  };

  const creators = [];
  const creatorFiles = fs.existsSync(at('content/creators')) ? fs.readdirSync(at('content/creators')).filter((f) => f.endsWith('.json')).sort() : [];
  for (const f of creatorFiles) {
    const where = `content/creators/${f}`;
    const c = readJson(at(where));
    if (!c) continue;
    unknown(where, c, CREATOR_KEYS);
    if (c.id !== f.slice(0, -5)) fail(where, `o "id" tem de ser igual ao nome do arquivo (${f.slice(0, -5)})`);
    if (!c.name) fail(where, 'falta "name"');
    for (const k of ['youtube', 'twitch', 'mobalytics', 'maxroll']) if (c[k] && !/^https:\/\/\S+$/.test(c[k])) fail(where, `"${k}" tem de começar com https://`);
    creators.push(c);
  }

  const builds = [];
  for (const id of dirs('content/builds')) {
    const folder = `content/builds/${id}`;
    const where = `${folder}/build.json`;
    const b = readJson(at(where));
    if (!b) continue;
    unknown(where, b, BUILD_KEYS);
    if (b.id !== id) fail(where, `o "id" tem de ser igual ao nome da pasta (${id})`);
    for (const k of BUILD_REQUIRED) if (!b[k]) fail(where, `falta "${k}"`);
    if (b.creator && !creators.some((c) => c.id === b.creator)) fail(where, `criador "${b.creator}" não existe em content/creators`);
    for (const p of b.purposes ?? []) if (!['league-start', 'endgame'].includes(p)) fail(where, `finalidade desconhecida "${p}"`);
    for (const l of b.languages ?? []) if (!['pt-BR', 'en'].includes(l)) fail(where, `idioma desconhecido "${l}"`);
    if (b.status && !['current', 'waiting', 'old'].includes(b.status)) fail(where, `status desconhecido "${b.status}"`);
    if (b.difficulty && !b.difficultyEn) fail(where, 'falta "difficultyEn"');
    for (const l of b.links ?? []) {
      if (!['mobalytics', 'maxroll', 'video', 'pob'].includes(l.type)) fail(where, `tipo de link desconhecido "${l.type}"`);
      if (!/^https:\/\/\S+$/.test(l.url ?? '')) fail(where, 'todo link precisa começar com https://');
      if (l.label && !l.labelEn) fail(where, `link "${l.label}" sem "labelEn"`);
    }
    builds.push({ ...b, image: image(where, folder, b.image) });
  }
  builds.sort(byOrder);

  const pt = [];
  const en = [];
  const guide = (folder, file, g) => {
    const where = `${folder}/${file}`;
    unknown(where, g, GUIDE_KEYS);
    for (const k of ['title', 'category', 'level', 'desc', 'readMin', 'chapters']) if (!g[k]) fail(where, `falta "${k}"`);
    if (Array.isArray(g.chapters) && !g.chapters.length) fail(where, 'o guia precisa de pelo menos um capítulo');
    if (g.creator && !creators.some((c) => c.id === g.creator)) fail(where, `criador "${g.creator}" não existe em content/creators`);
    if (g.category && !CATEGORIES.includes(g.category)) fail(where, `categoria desconhecida "${g.category}"`);
    if (g.level && !LEVELS.includes(g.level)) fail(where, `dificuldade desconhecida "${g.level}"`);
    const blocks = (id, list) =>
      (list ?? []).map((x) => {
        if (!BLOCKS.includes(x.t)) fail(where, `${id}: bloco desconhecido "${x.t}"`);
        if (['p', 'h', 'callout'].includes(x.t) && !String(x.text ?? '').trim()) fail(where, `${id}: bloco "${x.t}" sem texto`);
        // A missing list would break the whole Guides tab, not just this guide.
        for (const k of BLOCK_LISTS[x.t] ?? []) if (!Array.isArray(x[k])) fail(where, `${id}: bloco "${x.t}" sem a lista "${k}"`);
        for (const k of BLOCK_FIELDS[x.t] ?? []) if (!x[k]) fail(where, `${id}: bloco "${x.t}" sem "${k}"`);
        if (x.t === 'links' && Array.isArray(x.items)) for (const l of x.items) if (!/^https:\/\/\S+$/.test(l?.url ?? '')) fail(where, `${id}: todo link precisa começar com https://`);
        return x.t === 'image' ? { ...x, src: image(where, folder, x.src) } : x;
      });
    const chapters = (g.chapters ?? []).map((c) => ({ ...c, blocks: blocks(c.id, c.blocks) }));
    const { format: _format, order: _order, notes: _notes, ...rest } = g;
    return { ...rest, cover: image(where, folder, g.cover), ...(g.about && { about: blocks('about', g.about) }), chapters };
  };
  const parity = (folder, a, b) => {
    if (!Array.isArray(a.chapters) || !Array.isArray(b.chapters)) return fail(folder, 'falta "chapters" em pt.json ou en.json');
    if (a.chapters.length !== b.chapters.length) return fail(folder, 'número de capítulos diferente entre pt.json e en.json');
    const steps = (g) => [{ id: 'about', blocks: g.about ?? [] }, ...g.chapters];
    const other = steps(b);
    steps(a).forEach((c, i) => {
      const d = other[i];
      const where = `${folder}/${c.id}`;
      if (c.id !== d.id) return fail(where, `capítulo ${i} com id diferente no inglês`);
      if (!Array.isArray(c.blocks) || !Array.isArray(d.blocks)) return fail(where, 'falta "blocks" em pt.json ou en.json');
      if (c.blocks.length !== d.blocks.length) return fail(where, 'número de blocos diferente no inglês');
      c.blocks.forEach((x, j) => {
        const y = d.blocks[j];
        if (x.t !== y.t) return fail(where, `bloco ${j + 1} é ${x.t} em português e ${y.t} em inglês`);
        const lists = BLOCK_LISTS[x.t] ?? [];
        const missing = lists.find((k) => !Array.isArray(x[k]) || !Array.isArray(y[k]));
        if (missing) return fail(where, `falta "${missing}" no bloco ${j + 1}`);
        if (x.t === 'table' && (x.rows.length !== y.rows.length || x.head.length !== y.head.length)) fail(where, `tabela ${j + 1} com tamanho diferente`);
        if (x.t === 'code' && (x.pattern !== y.pattern || x.patternPt !== y.patternPt)) fail(where, `a busca do bloco ${j + 1} não pode mudar entre idiomas`);
        if (x.t === 'goto' && x.route !== y.route) fail(where, `o atalho do bloco ${j + 1} não pode mudar entre idiomas`);
        if ((x.t === 'cur' || x.t === 'rarity') && x.items.length !== y.items.length) fail(where, `lista do bloco ${j + 1} com tamanho diferente`);
        if (x.t === 'links' && x.items.map((l) => l.url).join() !== y.items.map((l) => l.url).join()) fail(where, 'links diferentes no inglês');
      });
    });
  };
  const guides = [];
  for (const id of dirs('content/guides')) {
    const folder = `content/guides/${id}`;
    const a = readJson(at(folder, 'pt.json'));
    const b = readJson(at(folder, 'en.json'));
    if (!a || !b) continue;
    if (a.id !== id || b.id !== id) fail(folder, `o "id" dos dois arquivos tem de ser igual ao nome da pasta (${id})`);
    if (a.creator !== b.creator) fail(folder, 'o "creator" tem de ser igual em pt.json e en.json');
    if (!a.cover !== !b.cover) fail(folder, 'a capa ("cover") tem de estar em pt.json e en.json');
    parity(folder, a, b);
    guides.push({ id, order: a.order, pt: guide(folder, 'pt.json', a), en: guide(folder, 'en.json', b) });
  }
  for (const g of guides.sort(byOrder)) {
    pt.push(g.pt);
    en.push(g.en);
  }

  if (write && !errors.length) {
    const put = (file, text) => {
      if (fs.existsSync(at(file)) && fs.readFileSync(at(file), 'utf8') === text) return;
      fs.writeFileSync(at(file), text);
    };
    const clean = builds.map(({ format: _format, order: _order, ...b }) => b);
    put('renderer/public/data/builds.json', JSON.stringify({ creators, builds: clean }, null, 1) + '\n');
    const list = (name, value) => `export const ${name}: Guide[] = ${JSON.stringify(value, null, 1)};\n`;
    put('renderer/src/web/guides/guides.generated.ts', `// Generated from content/guides by dataParser/build-content.mjs. Do not edit.\nimport type { Guide } from './guide-types';\n\n${list('GUIDES', pt)}\n${list('GUIDES_EN', en)}`);
  }
  return { errors, builds: builds.length, creators: creators.length, guides: guides.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = buildContent();
  r.errors.forEach((e) => console.log('ERRO: ' + e));
  if (r.errors.length) process.exit(1);
  console.log(`conteúdo: ${r.guides} guias, ${r.builds} builds e ${r.creators} criadores`);
}
