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

module.exports = { savedPobProfiles, activeCharacterProfile };
