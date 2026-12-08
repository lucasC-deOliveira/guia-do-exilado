'use strict';

function savedPobProfiles(config) {
  return Array.isArray(config?.profiles) ? config.profiles.filter((profile) => profile?.xmlPath) : [];
}

function activeCharacterProfile(config) {
  const list = savedPobProfiles(config);
  const linked = new Set(list.filter((profile) => profile.guideProfileId !== profile.id).map((profile) => profile.guideProfileId));
  const characters = list.filter((profile) => profile.role === 'character' || (!profile.role && !linked.has(profile.id)));
  return characters.find((profile) => profile.id === config?.activeProfileId) ?? characters[0] ?? null;
}

function hasGemGuide(config, character) {
  const source = character?.mobalyticsGuide;
  if (source) {
    const variant = source.variants?.[source.variantIndex];
    return !!(variant?.skillGroups?.length || variant?.gems?.length);
  }
  return !!character?.guideProfileId && savedPobProfiles(config).some((guide) =>
    guide.id === character.guideProfileId && guide.id !== character.id,
  );
}

function linkedGuideTarget(config, character) {
  if (!character) return null;
  const source = character?.mobalyticsGuide;
  if (source) {
    const index = source.variantIndex;
    const variant = source.variants?.[index];
    return variant ? { name: variant.name, target: { kind: 'mobalytics', url: source.url, variantIndex: index } } : null;
  }
  const guide = savedPobProfiles(config).find((entry) => entry.id === character.guideProfileId && entry.id !== character.id);
  return guide ? { name: guide.name, target: { kind: 'pob', id: guide.id } } : null;
}

module.exports = { savedPobProfiles, activeCharacterProfile, hasGemGuide, linkedGuideTarget };
