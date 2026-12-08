'use strict';

const zlib = require('node:zlib');
const pob2 = require('./pob2-data.cjs');
const { resolvePassives, resolveItems } = require('./mobalytics-pob-data.cjs');

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch],
  );
}

function gemKey(id) {
  return String(id || '').split('/').pop().toLowerCase();
}

function guideClass(classes, variant, sourceTitle, buildMeta) {
  const titleWords = sourceTitle.toLowerCase().split(/[^\p{L}]+/u);
  const ascMatches = classes.flatMap((cls) =>
    cls.ascendancies.filter((asc) => asc.id === variant.ascendancy ||
      (!variant.ascendancy && asc.name && titleWords.includes(asc.name.toLowerCase())))
      .map((asc) => ({ cls, asc })),
  );
  const sourceClass = ascMatches.length === 1 ? ascMatches[0] : null;
  const cls = sourceClass?.cls ?? classes.find((entry) => entry.name === buildMeta?.className);
  const asc = sourceClass?.asc ?? cls?.ascendancies.find((entry) => entry.name === buildMeta?.ascendClassName);
  return { cls, asc, sourceClass };
}

async function exportMobalyticsVariant({ profile, variant, pobPath, buildMeta, portuguese }) {
  const tree = pob2.treeJson(pobPath);
  const data = pob2.gemsInfo(pobPath);
  if (!tree.ok || !data.ok) throw new Error(portuguese ? 'Dados do PoB2 indisponíveis.' : 'PoB2 game data unavailable.');
  const installedTree = pob2.plannerExportData(pobPath, tree.data.version);
  const passives = await resolvePassives(variant.passives, installedTree, tree.data.version);
  const items = resolveItems(variant.items, installedTree);

  const title = variant.name;
  const guide = profile.mobalyticsGuide;
  const { cls, asc, sourceClass } = guideClass(tree.data.classes, variant, guide?.name || title, buildMeta);
  if (!cls) throw new Error(portuguese ? 'Não foi possível identificar a classe da build.' : 'Could not identify the build class.');
  const level = Math.max(1, Math.min(100, Number(buildMeta?.level) || 1));

  const gemsByKey = new Map();
  for (const [name, gem] of Object.entries(data.data)) {
    const key = gemKey(gem.gameId);
    if (key && !gemsByKey.has(key)) gemsByKey.set(key, { ...gem, name });
  }
  const unknown = new Set();
  const findGem = (id) => {
    const gem = gemsByKey.get(gemKey(id));
    if (!gem) unknown.add(id);
    return gem;
  };
  const hasGroups = Array.isArray(variant.skillGroups) && variant.skillGroups.length > 0;
  const groups = hasGroups
    ? variant.skillGroups.map((group) => [group.id, ...group.supports])
    : (variant.gems ?? []).map((id) => [id]);
  const omittedSupports = new Set();
  const skillXml = [];
  for (const group of groups) {
    const [active, ...supports] = group.map(findGem);
    if (!active || active.support) {
      if (active?.support && !hasGroups) omittedSupports.add(active.name);
      continue;
    }
    const gems = [active, ...supports.filter((gem) => gem?.support)];
    const rows = gems.map((gem) =>
      `        <Gem gemId="${escapeXml(gem.gameId)}" nameSpec="${escapeXml(gem.name)}" enabled="true" level="1" quality="0" count="1"/>`,
    ).join('\n');
    skillXml.push(`      <Skill enabled="true" mainActiveSkill="1">\n${rows}\n      </Skill>`);
  }

  const notes = [
    title,
    guide?.url,
    '',
    portuguese
      ? 'Referência do Mobalytics. Raros usam os modificadores do guia e únicos usam os valores padrão do PoB2. As gemas começam no nível 1.'
      : 'Mobalytics reference. Rares use the guide modifiers, and uniques use PoB2 defaults. Gems start at level 1.',
    !variant.passives?.length && (portuguese ? 'Reimporte o guia para recuperar os IDs das passivas.' : 'Reimport the guide to recover passive IDs.'),
    passives.missing > 0 && (portuguese
      ? `Passivas sem correspondência na versão local do PoB2: ${passives.missing}.`
      : `Passives without a match in this PoB2 version: ${passives.missing}.`),
    !sourceClass && (portuguese ? 'A classe foi preenchida com a do personagem atual.' : 'Class was taken from the current character.'),
    omittedSupports.size && (portuguese ? 'Suportes sem vínculo salvo nesta importação:' : 'Supports without saved links in this import:'),
    omittedSupports.size && [...omittedSupports].join(', '),
    unknown.size && (portuguese ? 'Gemas indisponíveis nesta versão do PoB2:' : 'Gems unavailable in this PoB2 version:'),
    unknown.size && [...unknown].map((id) => String(id).split('/').pop()).join(', '),
    '',
    ...(variant.items ?? []).flatMap((item) => [
      `${item.slot}: ${item.uniqueName || item.baseName}`,
      ...(item.modifiers ?? []).map((mod) => `  - ${mod}`),
    ]),
  ].filter((line) => typeof line === 'string').join('\n');

  return {
    xml: [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<PathOfBuilding2>',
      `  <Build targetVersion="0_1" className="${escapeXml(cls.name)}" ascendClassName="${escapeXml(asc?.name || 'None')}" level="${level}" mainSocketGroup="1" viewMode="NOTES"/>`,
      '  <Tree activeSpec="1">',
      `    <Spec classId="${escapeXml(cls.id)}" ascendClassId="${asc ? cls.ascendancies.indexOf(asc) + 1 : 0}" treeVersion="${escapeXml(tree.data.version)}" nodes="${passives.nodes.join(',')}">`,
      ...passives.weaponSets.flatMap((nodes, index) =>
        nodes.length ? [`      <WeaponSet${index + 1} nodes="${nodes.join(',')}"/>`] : [],
      ),
      '    </Spec>',
      '  </Tree>',
      '  <Skills activeSkillSet="1">',
      `    <SkillSet id="1" title="${escapeXml(title)}">`,
      ...skillXml,
      '    </SkillSet>',
      '  </Skills>',
      '  <Items activeItemSet="1">',
      ...items.map(({ raw }, index) => `    <Item id="${index + 1}">${escapeXml(raw)}</Item>`),
      '    <ItemSet id="1">',
      ...items.map(({ slot }, index) => `      <Slot name="${escapeXml(slot)}" itemId="${index + 1}" active="true"/>`),
      '    </ItemSet>',
      '  </Items>',
      `  <Notes>${escapeXml(notes)}</Notes>`,
      '</PathOfBuilding2>',
      '',
    ].join('\n'),
    activeSkills: skillXml.length,
    equippedItems: items.length,
    allocatedPassives: passives.nodes.length,
    missingPassives: passives.missing,
  };
}

function pobShareCode(xml) {
  return zlib.deflateSync(Buffer.from(xml, 'utf8')).toString('base64url');
}

module.exports = { exportMobalyticsVariant, guideClass, pobShareCode };
