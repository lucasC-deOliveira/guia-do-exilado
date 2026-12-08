// Usage: npm run test:pob-data
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { gemProgression, mobalyticsGemGroups, pobGemGroups } from '../renderer/src/web/upgrader/gem-progression.ts';

const require = createRequire(import.meta.url);
const bd = require('../main/src/pob/pob-build-data.cjs');
const pob2 = require('../main/src/pob/pob2-data.cjs');
const { overlayBuildData } = require('../main/src/pob/pob-overlay-tree.cjs');
const { hasGemGuide, linkedGuideTarget } = require('../main/src/pob/pob-profiles.cjs');
const { recordCharacterLevel, activeCharacterLevel, buildXmlAtLevel } = require('../main/src/pob/character-progress.cjs');

const root = path.resolve(import.meta.dirname, '..');
let errors = 0;
let checked = 0;
const ok = (cond, msg) => {
  checked++;
  if (!cond && ++errors <= 30) console.log('ERRO: ' + msg);
};
const same = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

const gem = (name, level, support = false) => ({ name, level, support, gemId: `Metadata/Gems/${name}`, enabled: true, quality: 0 });
const group = (...gems) => ({ label: '', enabled: true, slot: '', source: '', gems });
const gemSet = (...groups) => pobGemGroups({ id: 1, title: '', active: true, groups });
const currentGems = gemSet(group(gem('Ice Shot', 12)), group(gem('Herald of Ice', 7), gem('Fork', null, true)));
const targetGems = gemSet(group(gem('Blink', 15)), group(gem('Ice Shot', 16), gem('Fork', null, true)));
same(gemProgression(currentGems, targetGems, 'Ice Shot'), [
  { kind: 'support', skill: 'Ice Shot', gem: 'Fork' },
  { kind: 'level', skill: 'Ice Shot', gem: 'Ice Shot', current: 12, target: 16 },
  { kind: 'skill', skill: 'Blink', gem: 'Blink' },
], 'gemas do PoB: suporte no grupo certo e nível da habilidade principal');

const mobaGems = mobalyticsGemGroups({
  gems: ['Ice Shot', 'Fork'], skillGroups: [{ id: 'Ice Shot', supports: ['Fork'] }],
}, {
  'Ice Shot': { gameId: 'Metadata/Gems/Ice Shot', support: false },
  Fork: { gameId: 'Metadata/Gems/Fork', support: true },
});
same(gemProgression(currentGems, mobaGems, 'Ice Shot'), [
  { kind: 'support', skill: 'Ice Shot', gem: 'Fork' },
], 'gemas do Mobalytics: recomenda o suporte sem inventar o nível');

const xml = fs.readFileSync(path.join(root, 'scripts/fixtures/pob2-build-sintetica.xml'), 'utf8');
const liveCharacter = { id: 'live', characterName: 'Test Ranger', xmlPath: 'current.xml', role: 'character' };
const liveConfig = { activeProfileId: liveCharacter.id, profiles: [liveCharacter] };
recordCharacterLevel({ character: 'Test Ranger', level: 8, time: '2026/12/08 10:00:00' });
recordCharacterLevel({ character: 'Test Ranger', level: 7, time: '2026/12/08 09:55:00' });
same(activeCharacterLevel(liveConfig, 'current.xml'), 8, 'nível recente sobrepõe o XML apenas para o personagem vinculado');
same(activeCharacterLevel(liveConfig, 'target.xml'), undefined, 'nível do personagem não altera o guia alvo');
same(bd.parseBuildData(buildXmlAtLevel(xml, 8)).meta.level, 8, 'exportação PoB contém o nível detectado');
same(buildXmlAtLevel(xml, undefined), xml, 'exportação sem nível detectado preserva o XML');
const readTree = async (id) => ({ ok: true, data: { profileId: id, name: id, ...bd.parseBuildData(xml) } });
const character = { id: 'personagem', role: 'character', xmlPath: 'current.xml' };
const target = { id: 'alvo', name: 'Build alvo PoB', role: 'guide', xmlPath: 'target.xml', treeSetId: '1' };
const overlayConfig = (active = character) => ({ activeProfileId: active.id, profiles: [active, target] });
same(hasGemGuide(overlayConfig(), character), false, 'personagem sem guia mantém a rota normal');
same(linkedGuideTarget(overlayConfig(), character), null, 'comparação sem guia não usa o estado atual como alvo');
same(linkedGuideTarget(overlayConfig(), { ...character, guideProfileId: target.id }), { name: target.name, target: { kind: 'pob', id: target.id } }, 'comparação seleciona o guia PoB vinculado');
same(hasGemGuide(overlayConfig(), { ...character, guideProfileId: target.id }), true, 'guia PoB permite consultar gemas com estado atual vazio');
same(hasGemGuide(overlayConfig(), { ...character, mobalyticsGuide: { variantIndex: 0, variants: [{ skillGroups: [{ id: 'Ice Shot', supports: ['Fork'] }] }] } }), true, 'variante Mobalytics permite consultar gemas com estado atual vazio');
const guideTree = await overlayBuildData(overlayConfig({ ...character, guideProfileId: target.id }), readTree);
same([guideTree.data.profileId, guideTree.data.treeSpecs.find((spec) => spec.active)?.id], ['alvo', 1], 'overlay usa o guia PoB vinculado e a árvore configurada');
same((await overlayBuildData(overlayConfig(), readTree)).data.profileId, 'personagem', 'overlay mantém a árvore do personagem sem guia');
same((await overlayBuildData(overlayConfig({ ...character, guideProfileId: 'ausente' }), readTree)).code, 'NO_GUIDE_BUILD', 'guia ausente não abre a árvore do personagem');

const mobalytics = {
  name: 'Deadeye', url: 'https://mobalytics.gg/poe-2/builds/test', variantIndex: 1,
  variants: [{ name: 'Inicial', passives: [{ id: 'node1' }] }, { name: 'Final', passives: [{ id: 'node2' }] }],
};
same(linkedGuideTarget(overlayConfig(), { ...character, mobalyticsGuide: mobalytics }), { name: 'Final', target: { kind: 'mobalytics', url: mobalytics.url, variantIndex: 1 } }, 'comparação seleciona a variante Mobalytics ativa');
const gameTree = {
  treeJson: () => ({ ok: true, data: { version: 'test', classes: [{ id: 2, name: 'Ranger', ascendancies: [{ id: 'Deadeye', name: 'Deadeye' }] }] } }),
  plannerExportData: () => ({ nodes: { 1: { skill: 1, stringId: 'node1' }, 2: { skill: 2, stringId: 'node2' } } }),
};
const readUnexpected = async () => { throw new Error('Unexpected PoB character read'); };
const variantTree = await overlayBuildData(overlayConfig({ ...character, mobalyticsGuide: mobalytics }), readUnexpected, gameTree);
same(variantTree.data.treeSpecs[0], { id: 1, title: 'Final', active: true, treeVersion: 'test', classId: 2, ascendClassId: 1, nodes: [2] }, 'overlay resolve somente as passivas da variante Mobalytics selecionada');
const missingVariant = await overlayBuildData(overlayConfig({ ...character, mobalyticsGuide: { ...mobalytics, variantIndex: undefined } }), readUnexpected, gameTree);
same(missingVariant.code, 'NO_GUIDE_VARIANT', 'overlay pede a seleção da variante quando necessário');

ok(bd.isPobXml(xml), 'reconhece o XML do PoB2');
ok(!bd.isPobXml('<html></html>'), 'recusa outro XML');

const sets = bd.parseSkillSets(xml);
same(sets.map((s) => [s.id, s.title, s.active, s.groups.length]), [[1, 'Early & mid', false, 1], [2, '', true, 2], [3, 'Empty', false, 0]], 'conjuntos');
const g1 = sets[0].groups[0];
same([g1.label, g1.enabled], ['Main', true], 'grupo 1');
same(g1.gems, [
  { name: 'Ice Shot', support: false, enabled: true, level: 20, quality: 20, gemId: 'Metadata/Items/Gems/SkillGemIceShot' },
  { name: 'Fork', support: true, enabled: false, level: 1, quality: 0, gemId: 'Metadata/Items/Gems/SupportGemFork' },
], 'gemas do grupo 1');
const g2 = sets[1].groups[0];
same(g2.slot, 'Weapon 1', 'slot do grupo');
same(g2.gems.map((g) => [g.name, g.support, g.level, g.quality]), [['Tornado Shot', false, 19, 0], ["Garukhan's Resolve", true, 1, 0], ['Rapid Attacks II', true, null, 0]], 'gemas do grupo 2 (nome com apóstrofo, sem gemId, "nil")');
same([sets[1].groups[1].enabled, sets[1].groups[1].source, sets[1].groups[1].gems.length], [false, 'Item:3:Some Unique', 0], 'grupo vazio vindo de item');

const legacy = '<PathOfBuilding2><Skills><Skill enabled="true"><Gem nameSpec="Fireball" skillId="FireballPlayer" level="5"/></Skill></Skills></PathOfBuilding2>';
same(bd.parseSkillSets(legacy).map((s) => [s.id, s.active, s.groups[0].gems[0].name]), [[1, true, 'Fireball']], 'build antiga sem SkillSet');
same(bd.parseSkillSets('<PathOfBuilding2></PathOfBuilding2>'), [], 'build sem gemas');

const specs = bd.parseTreeSpecs(xml);
same(specs, [
  { id: 1, title: 'Leveling', active: false, treeVersion: '0_4', classId: 2, ascendClassId: 1, nodes: [100, 200, 300] },
  { id: 2, title: '', active: true, treeVersion: '0_5', classId: 2, ascendClassId: 2, nodes: [100, 200, 300, 400, 500] },
], 'árvores');
same(bd.parseTreeSpecs('<PathOfBuilding2/>'), [], 'build sem árvore');

same(bd.parseBuildMeta(xml), { className: 'Ranger', ascendClassName: 'Pathfinder', level: 90, targetVersion: '0_1' }, 'cabeçalho');
same(Object.keys(bd.parseBuildData(xml)), ['meta', 'skillSets', 'treeSpecs'], 'parseBuildData');

const lua = [
  'return {',
  '\t["Metadata/Items/Gems/SkillGemIceShot"] = {',
  '\t\tname = "Ice Shot",',
  '\t\tgameId = "Metadata/Items/Gem/SkillGemIceShot",',
  '\t\ttags = {',
  '\t\t\tdexterity = true,',
  '\t\t\tgrants_active_skill = true,',
  '\t\t\tattack = true,',
  '\t\t},',
  '\t\tgemType = "Attack",',
  '\t\treqStr = 0,',
  '\t\treqDex = 100,',
  '\t\treqInt = 0,',
  '\t\tTier = 9,',
  '\t\tnaturalMaxLevel = 20,',
  '\t},',
  '\t["Metadata/Items/Gems/SkillGemForkSupport"] = {',
  '\t\tname = "Fork",',
  '\t\ttags = {',
  '\t\t\tsupport = true,',
  '\t\t\tprojectile = true,',
  '\t\t},',
  '\t\tgemType = "Support",',
  '\t\tgemFamily = "Fork",',
  '\t\treqStr = 0,',
  '\t\treqDex = 0,',
  '\t\treqInt = 0,',
  '\t\tTier = 1,',
  '\t\tnaturalMaxLevel = 1,',
  '\t},',
  '}',
].join('\n');
const gems = pob2.parseGemsLua(lua);
same(gems['Ice Shot'], { support: false, attribute: 'dex', color: 'green', gemType: 'Attack', tags: ['attack'], tier: 9, maxLevel: 20, family: '', gameId: 'Metadata/Items/Gem/SkillGemIceShot' }, 'Gems.lua: gema de habilidade');
same([gems.Fork.support, gems.Fork.attribute, gems.Fork.color, gems.Fork.family], [true, 'none', 'white', 'Fork'], 'Gems.lua: gema de suporte');

// Installed PoB2 (optional): only counts are printed, never paths
const missing = pob2.treeJson('Z:/pasta-que-nao-existe');
same([missing.ok, missing.code], [false, 'POB2_MISSING'], 'sem PoB2: erro amigável');
const tree = pob2.treeJson('');
let installed = '';
if (tree.ok) {
  const t = tree.data;
  ok(Object.keys(t.nodes).length > 1000, 'árvore com nós');
  ok(t.constants.orbitRadii.length > 0 && t.constants.skillsPerOrbit.length === t.constants.orbitRadii.length, 'constantes das órbitas');
  ok(t.classes.every((c) => c.startNode && t.nodes[c.startNode]), 'cada classe tem o nó inicial');
  const n = Object.values(t.nodes).find((x) => x.group);
  ok(n && t.groups[n.group], 'grupo do nó existe (índice começando em 1)');
  const old = pob2.treeJson('', t.versions[t.versions.length - 1]);
  same(old.data.version, t.versions[t.versions.length - 1], 'versão pedida da árvore');
  const an = pob2.anointRecipes('');
  ok(an.ok && an.data.recipes.length >= 800, `receitas de unção (${an.data?.recipes.length})`);
  const emotions = new Set(an.data.recipes.flatMap((r) => r.recipe));
  same([...emotions].sort(), ['Contempt', 'Despair', 'Disgust', 'Envy', 'Fear', 'Ferocity', 'Greed', 'Guilt', 'Ire', 'Isolation', 'Melancholy', 'Paranoia', 'Suffering'], 'as 13 emoções das receitas');
  const gi = pob2.gemsInfo('');
  ok(gi.ok && Object.keys(gi.data).length > 500, 'gemas do PoB2');
  installed = ` PoB2: árvore ${t.version} (${t.versions.join(', ')}), ${an.data.recipes.length} receitas, ${Object.keys(gi.data).length} gemas.`;
} else {
  installed = ' PoB2 não instalado: parte do PoB2 pulada.';
}

if (errors) {
  console.log(`\n${errors} de ${checked} conferências falharam.`);
  process.exit(1);
}
console.log(`build do PoB2: ${checked} conferências OK.${installed}`);
