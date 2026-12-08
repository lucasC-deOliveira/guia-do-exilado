// Usage: npm run test:regex
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { statLines, modTokens, numberAtLeast, hasMin, matchingBases, buildModSearch } = await import('../renderer/src/web/stash-search/mod-regex.ts');
const { guideBaseRegex, guideUniqueRegex } = await import('../renderer/src/web/stash-search/guide-regex.ts');

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'renderer', 'public', 'data', 'regex');
let errors = 0;
let checked = 0;
const fail = (msg) => {
  if (++errors <= 30) console.log('ERRO: ' + msg);
};

for (const n of [1, 5, 9, 10, 45, 99, 100, 105, 199, 250, 999, 1000]) {
  const rx = new RegExp(`^${numberAtLeast(n)}$`);
  for (let v = 0; v <= 2500; v++) if (rx.test(String(v)) !== v >= n) fail(`numberAtLeast(${n}) errou em ${v}`);
}

const sample = (line, n) => line.replace(/#/g, String(n));

const allBases = fs.readdirSync(dir).flatMap((file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).bases.map((b) => ({ file, ...b })));

const bows = JSON.parse(fs.readFileSync(path.join(dir, 'bows.json'), 'utf8'));
const guideBase = bows.bases.find((base) => base.en === 'Dualstring Bow');
for (const lang of ['en', 'pt']) {
  const itemClass = lang === 'pt' ? 'm: arc' : 's: bow';
  const guideMods = [
    '{range:0.8}96% increased Physical Damage',
    '(12-15)% increased Attack Speed',
    'Unsupported guide text',
  ];
  const search = guideBaseRegex(bows, lang, guideBase, itemClass, guideMods);
  const included = search?.options.filter((mod) => mod.included) ?? [];
  if (!search || search.text.length > 250 || included.length !== 2) fail(`target build ${lang}: expected two recognized guide mods`);
  else {
    const terms = [...search.text.matchAll(/"([^"]+)"/g)].map(([, term]) => new RegExp(term, 'i'));
    if (!terms[1].test(guideBase[lang]) || terms[1].test(bows.bases[0][lang])) fail(`target build ${lang}: picked the wrong base`);
    const lines = statLines(bows);
    const roll = (mod, value) => sample(lines.find((line) => line.key === mod.key)[lang], value);
    if (terms.slice(2).some((term, i) => !term.test(roll(included[i], included[i].min || 12)))) fail(`target build ${lang}: the guide mod does not match`);
    const filters = [...search.text.matchAll(/"([^"]+)"/g)].map(([, term]) => term);
    const oneMod = guideBaseRegex(bows, lang, guideBase, itemClass, guideMods, new Set([included[1].key]));
    const baseOnly = guideBaseRegex(bows, lang, guideBase, itemClass, guideMods, new Set());
    if (oneMod?.text !== [filters[0], filters[1], filters[3]].map((term) => `"${term}"`).join(' ')) fail(`target build ${lang}: deselected mod stayed in regex`);
    if (baseOnly?.text !== filters.slice(0, 2).map((term) => `"${term}"`).join(' ')) fail(`target build ${lang}: deselecting all mods did not preserve the base filter`);
    const damage = included.find((mod) => mod.key === '#% increased Physical Damage');
    if (!damage?.canMin || damage.min !== 96 || damage.label.includes('96%')) fail(`target build ${lang}: expected guide roll in the minimum field only`);
    else {
      const term = terms[2 + included.indexOf(damage)];
      if (term.test(roll(damage, 95)) || !term.test(roll(damage, 96)) || !term.test(roll(damage, 105))) fail(`target build ${lang}: incorrect default minimum roll`);
      const cleared = guideBaseRegex(bows, lang, guideBase, itemClass, guideMods, new Set([damage.key]), new Map([[damage.key, 0]]));
      if (!new RegExp(cleared.text.split('"')[5], 'i').test(roll(damage, 95))) fail(`target build ${lang}: clearing the minimum did not remove the guide value`);
    }
    checked++;
    checked += 2;
  }
  const unique = guideUniqueRegex('Example (Unique)', lang);
  const name = new RegExp(unique.text.split('"')[3], 'i');
  if (!name.test('Example (Unique)') || name.test('Example Unique')) fail(`target build ${lang}: the unique name was not escaped`);
  checked += 2;
}

for (const file of fs.readdirSync(dir)) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const lines = statLines(data);
  for (const lang of ['en', 'pt']) {
    const tokens = modTokens(data, lang);
    const of = (l) => (lang === 'pt' ? l.pt : l.en);
    for (const l of lines) {
      const term = tokens.term(l.key);
      if (!term) {
        fail(`${file} ${lang}: sem token para "${of(l)}"`);
        continue;
      }
      const rx = new RegExp(term, 'i');
      checked++;
      if (!rx.test(sample(of(l), 7))) fail(`${file} ${lang}: "${term}" não acha "${of(l)}"`);
      const own = [of(l), ...l.alt.map((a) => a[lang])].map((o) => o.toLowerCase());
      for (const a of l.alt) if (!rx.test(sample(a[lang], 1))) fail(`${file} ${lang}: "${term}" não acha o singular "${a[lang]}"`);
      for (const o of [...lines.map(of), ...lines.flatMap((x) => x.alt.map((a) => a[lang])), ...data.extra[lang]]) {
        if (!own.includes(o.toLowerCase()) && rx.test(sample(o, 7))) fail(`${file} ${lang}: "${term}" de "${of(l)}" também acha "${o}"`);
      }
      if (l.dec) {
        if (!rx.test(sample(of(l), 7.86))) fail(`${file} ${lang}: "${term}" não acha o decimal de "${of(l)}"`);
        if (hasMin(l)) {
          const min = new RegExp(tokens.term(l.key, 6), 'i');
          if (!min.test(sample(of(l), 6.5)) || !min.test(sample(of(l), 18.4))) fail(`${file} ${lang}: mínimo não acha decimal em "${of(l)}" (${min.source})`);
          if (min.test(sample(of(l), 5.86))) fail(`${file} ${lang}: mínimo conta a casa decimal em "${of(l)}" (${min.source})`);
        }
      }
      if (hasMin(l)) {
        const min = new RegExp(tokens.term(l.key, 45), 'i');
        if (!min.test(sample(of(l), 45)) || !min.test(sample(of(l), 120))) fail(`${file} ${lang}: mínimo não acha "${of(l)}" (${min.source})`);
        if (min.test(sample(of(l), 12))) fail(`${file} ${lang}: mínimo aceita valor menor em "${of(l)}" (${min.source})`);
      }
    }
    for (const b of data.bases) {
      const name = lang === 'pt' ? b.pt : b.en;
      const term = tokens.base(b.en);
      if (!new RegExp(term, 'i').test(name)) fail(`${file} ${lang}: base "${term}" não acha "${name}"`);
      if (data.word) {
        const hit = allBases.find((o) => o.file !== file && new RegExp(term, 'i').test(o[lang]));
        if (hit) fail(`${file} ${lang}: base "${term}" também acha "${hit[lang]}"`);
      }
    }
    for (const attr of new Set(data.bases.map((b) => b.sub).filter(Boolean))) {
      const selected = matchingBases(data.bases, [], attr);
      const group = tokens.baseGroup(selected);
      const search = buildModSearch({ required: [group], picked: [], mode: 'any' }, tokens);
      if (!search.text || search.over) fail(`${file} ${lang}: filtro ${attr} sem regex utilizável`);
      const rx = new RegExp(group, 'i');
      for (const base of data.bases) {
        const uniqueToAttribute = !data.bases.some((other) => other.sub !== attr && other[lang] === base[lang]);
        if (rx.test(base[lang]) !== (base.sub === attr && uniqueToAttribute)) {
          fail(`${file} ${lang}: filtro ${attr} classificou errado "${base[lang]}" (${base.sub})`);
        }
      }
      for (const other of [...lines.map(of), ...data.extra[lang]]) {
        if (rx.test(sample(other, 7))) fail(`${file} ${lang}: filtro ${attr} também acha o modificador "${other}"`);
      }
      const wrong = data.bases.find((b) => b.sub !== attr);
      if (wrong && matchingBases(data.bases, [wrong.en], attr).length) {
        fail(`${file} ${lang}: uma base escolhida de outro atributo passou pelo filtro ${attr}`);
      }
      checked++;
    }
  }
}

const { buildVendorRegex, VENDOR_CLASSES, VENDOR_GROUPS } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const { recoverVendorSel } = await import('../renderer/src/web/stash-search/vendor-regex-recover.ts');
const allClasses = VENDOR_CLASSES.flatMap((g) => g.options.map((o) => o.id));
const allOptions = VENDOR_GROUPS.flatMap((g) => g.options.map((o) => `${g.id}:${o.id}`));
let seed = 7;
const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
const pick = (list, k) => [...new Set(Array.from({ length: k }, () => list[rand(list.length)]))];
const roundTrip = (sel, lang) => {
  const text = buildVendorRegex({ ...sel, classes: new Set(sel.classes), options: new Set(sel.options), lang }).text;
  if (!text) return;
  checked++;
  const back = recoverVendorSel(text);
  const again = back && buildVendorRegex({ ...back, classes: new Set(back.classes), options: new Set(back.options), lang }).text;
  if (again !== text) fail(`vendor ${lang}: não voltou para as escolhas: ${text}`);
};
const base = { classes: [], options: [], modMode: 'any', moveSpeed: 0, minItemLevel: 0, maxReqLevel: 0 };
for (const lang of ['en', 'pt']) {
  for (const c of allClasses) roundTrip({ ...base, classes: [c] }, lang);
  for (const o of allOptions) for (const modMode of ['any', 'all']) roundTrip({ ...base, options: [o], modMode }, lang);
  for (let i = 0; i < 1500; i++)
    roundTrip(
      {
        classes: pick(allClasses, rand(4)),
        options: pick(allOptions, rand(7)),
        modMode: rand(2) ? 'all' : 'any',
        moveSpeed: rand(3) ? 0 : 1 + rand(99),
        minItemLevel: rand(3) ? 0 : 1 + rand(99),
        maxReqLevel: rand(3) ? 0 : 1 + rand(99),
      },
      lang,
    );
}
for (const text of ['', 'abc', '"foo"', '"s: da" extra', '"s: da" "foo|y: r"']) if (recoverVendorSel(text)) fail(`vendor: "${text}" não devia virar escolhas do Criar`);

const { buildMapTokens } = await import('../renderer/src/web/map-check/map-regex.ts');
const mapDefs = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'renderer', 'public', 'data', 'map-mods.json'), 'utf8')).mods;
const ptTokens = buildMapTokens(mapDefs, 'pt');
for (const d of mapDefs.filter((m) => m.ptPatterns?.length)) {
  checked++;
  const tok = ptTokens.get(d.id);
  if (!tok) fail(`waystone pt: mod ${d.id} sem busca`);
  else if (!d.ptPatterns.every((v) => v.some((l) => new RegExp(tok).test(l.toLowerCase())))) fail(`waystone pt: "${tok}" não acha o mod ${d.id}`);
  else {
    const other = mapDefs.find((o) => o.id !== d.id && (o.ptPatterns ?? []).flat().some((l) => new RegExp(tok).test(l.toLowerCase().replace(/#/g, ' '))));
    if (other) fail(`waystone pt: "${tok}" (mod ${d.id}) também acha o mod ${other.id}`);
  }
}

console.log(errors ? `${errors} erro(s) em ${checked} buscas` : `Tudo certo: ${checked} buscas conferidas.`);
process.exit(errors ? 1 : 0);
