'use strict';

const { activeCharacterProfile, savedPobProfiles } = require('./pob-profiles.cjs');
const { resolvePassives } = require('./mobalytics-pob-data.cjs');
const { guideClass } = require('./mobalytics-pob.cjs');
const pob2 = require('./pob2-data.cjs');

async function overlayBuildData(config, readBuild, treeData = pob2) {
  const character = activeCharacterProfile(config);
  const guide = character?.mobalyticsGuide;
  if (guide) {
    const index = guide.variantIndex;
    const variant = guide.variants?.[index];
    if (!variant) return { ok: false, code: 'NO_GUIDE_VARIANT', error: '' };
    if (!variant.passives?.length) return { ok: false, code: 'NO_GUIDE_PASSIVES', error: '' };

    const tree = treeData.treeJson(config.pobPath);
    if (!tree.ok) return tree;
    const installed = treeData.plannerExportData(config.pobPath, tree.data.version);
    const { nodes, missing } = await resolvePassives(variant.passives, installed, tree.data.version);
    if (!nodes.length) return { ok: false, code: 'NO_GUIDE_PASSIVE_MATCHES', error: '' };
    const { cls, asc } = guideClass(tree.data.classes, variant, guide.name || variant.name);
    return { ok: true, data: {
      profileId: JSON.stringify([character.id, guide.url, index]),
      name: guide.name,
      missingPassives: missing,
      treeSpecs: [{
        id: 1, title: variant.name, active: true, treeVersion: tree.data.version,
        classId: cls?.id ?? -1, ascendClassId: asc ? cls.ascendancies.indexOf(asc) + 1 : 0, nodes,
      }],
    } };
  }

  const guideId = character?.guideProfileId;
  const profile = guideId ? savedPobProfiles(config).find((entry) => entry.id === guideId && entry.id !== character.id) : character;
  if (!profile) return { ok: false, code: guideId ? 'NO_GUIDE_BUILD' : 'NO_BUILD', error: '' };
  const result = await readBuild(profile.id);
  if (!result.ok) return result;
  const { profileId, name, treeSpecs } = result.data;
  const selected = Number(profile.treeSetId);
  const specs = treeSpecs.some((spec) => spec.id === selected)
    ? treeSpecs.map((spec) => ({ ...spec, active: spec.id === selected }))
    : treeSpecs;
  return { ok: true, data: { profileId, name, treeSpecs: specs } };
}

module.exports = { overlayBuildData };
