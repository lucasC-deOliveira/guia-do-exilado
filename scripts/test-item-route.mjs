// Usage: npm run test:items
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { routeItem, emotionOf, EMOTIONS } = require('../main/src/app/item-route.cjs');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

const fixture = fs.readFileSync(path.join(root, 'scripts/fixtures/itens-gemas-emocoes-reliquias.txt'), 'utf8');
const blocks = fixture.split(/^=====\s*$/m).map((b) => b.trim()).filter(Boolean);

const expected = [
  { kind: 'gem', lang: 'en', name: 'Ball Lightning', support: false, level: 21, quality: 20, corrupted: true },
  { kind: 'gem', lang: 'en', name: 'Shock Conduction', support: true },
  { kind: 'uncutGem', lang: 'en', type: 'spirit', level: 18 },
  { kind: 'uncutGem', lang: 'en', type: 'skill', level: 17 },
  { kind: 'emotion', lang: 'en', emotion: 'Despair', ancient: false, count: 30 },
  { kind: 'emotion', lang: 'en', emotion: 'Contempt', ancient: false, count: 1 },
  { kind: 'emotion', lang: 'en', emotion: 'Greed', ancient: false, count: 134 },
  { kind: 'emotion', lang: 'en', emotion: 'Ferocity', ancient: true, count: 5 },
  { kind: 'relic', lang: 'en', name: "Usurper's Tapestry Relic of Justification", itemLevel: 62, mods: ['Bosses take 20(16-20)% increased Damage', '+29(26-30)% to Honour Resistance'] },
  { kind: 'relic', lang: 'en', name: 'Honourable Urn Relic of Flowing', itemLevel: 64, mods: ['12(9-12)% increased maximum Honour', 'Fountains have 6(5-6)% chance to grant double Sacred Water'] },
  { kind: 'relic', lang: 'en', name: 'Galvanising Urn Relic of Worth', itemLevel: 61, mods: ['15(11-15)% increased Honour restored', '+10(8-10)% to Honour Resistance'] },
  { kind: 'uncutGem', lang: 'en', type: 'support', level: 5 },
  { kind: 'relic', lang: 'pt', name: 'Relíquia: Tapeçaria do Usurpador da Justificação', itemLevel: 62, mods: ['Chefes sofrem dano aumentado em 20(16-20)%', '+29(26-30)% à Resistência da Honra'] },
  { kind: 'uncutGem', lang: 'pt', type: 'support', level: 5 },
  { kind: 'uncutGem', lang: 'pt', type: 'skill', level: 1 },
  { kind: 'uncutGem', lang: 'pt', type: 'spirit', level: 12 },
  { kind: 'emotion', lang: 'pt', emotion: 'Despair', ancient: false, count: 30 },
  { kind: 'emotion', lang: 'pt', emotion: 'Isolation', ancient: true, count: 9 },
];

same(blocks.length, expected.length, 'número de blocos do fixture');
blocks.forEach((text, i) => {
  const got = routeItem(text);
  const want = expected[i] || {};
  const label = `bloco ${i + 1} (${text.split('\n')[2] || ''})`;
  for (const [k, v] of Object.entries(want)) same(got[k], v, `${label}.${k}`);
  same(routeItem(text.replace(/\n/g, '\r\n')), got, `${label} com CRLF`);
});

same(routeItem('').kind, null, 'texto vazio');
same(routeItem('qualquer texto\ncopiado').kind, null, 'texto que não é item');
same(routeItem('Item Class: Skill Gems\nRarity: Normal\nLightning Arrow\n--------\nLevel: 14'), {
  kind: 'gem', lang: 'en', name: 'Lightning Arrow', support: false, level: 14, quality: 0, corrupted: false,
}, 'gema equipada reconhecida pela classe do item');
same(routeItem('Classe do Item: Gemas de Suporte\nGarfada\n--------').support, true, 'gema de suporte sem raridade');
same(routeItem('Item Class: Uncut Skill Gems\nRarity: Gem\nUncut Skill Gem (Level 8)').kind, 'uncutGem', 'gema bruta conserva sua rota');
same(routeItem('Item Class: Stackable Currency\nRarity: Currency\nExalted Orb\n--------\nStack Size: 3/20').kind, null, 'moeda comum');
same(routeItem('Item Class: Rings\nRarity: Rare\nLiquid Band\nRuby Ring').kind, null, 'anel com "Liquid" no nome');

const names = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/names-pt.json'), 'utf8'));
const all = { ...names.items, ...names.bases, ...names.uniques };
let ptFound = 0;
for (const [en, pt] of Object.entries(all)) {
  const e = emotionOf(en);
  if (!e || !/Liquid/.test(en)) continue;
  ok(EMOTIONS.includes(e.emotion), `${en}: emoção desconhecida ${e.emotion}`);
  same(emotionOf(pt), e, `${en} = ${pt}`);
  ptFound++;
}
ok(ptFound >= 10, `poucas emoções em português no names-pt.json (${ptFound})`);
const ladder = { Ire: 'Diluted ', Guilt: 'Diluted ', Greed: 'Diluted ', Paranoia: '', Envy: '', Disgust: '', Despair: '', Fear: 'Concentrated ', Suffering: 'Concentrated ', Isolation: 'Concentrated ', Melancholy: 'Potent ', Ferocity: 'Potent ', Contempt: 'Potent ' };
for (const [emo, prefix] of Object.entries(ladder)) {
  same(emotionOf(`${prefix}Liquid ${emo}`), { emotion: emo, ancient: false }, `${prefix}Liquid ${emo}`);
  same(emotionOf(`Ancient ${prefix}Liquid ${emo}`), { emotion: emo, ancient: true }, `Ancient ${prefix}Liquid ${emo}`);
}
same(EMOTIONS.length, 13, '13 emoções');

if (errors) {
  console.log(`\n${errors} de ${checked} conferências falharam.`);
  process.exit(1);
}
console.log(`itens especiais: ${blocks.length} textos do jogo e ${ptFound} nomes em português, ${checked} conferências OK`);
