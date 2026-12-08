'use strict';

const path = require('node:path');
const { activeCharacterProfile } = require('./pob-profiles.cjs');

const levels = new Map();
const characterKey = (name) => String(name || '').trim().normalize('NFC').toLowerCase();

function recordCharacterLevel(event) {
  const key = characterKey(event.character);
  if (!key || !Number.isInteger(event.level) || event.level < 1 || event.level > 100) return null;
  const previous = levels.get(key);
  if (previous?.time && event.time && event.time < previous.time) return null;
  levels.set(key, event);
  return { character: event.character, level: event.level };
}

function characterLevel(profile) {
  return profile?.role === 'guide' ? undefined : levels.get(characterKey(profile?.characterName))?.level;
}

function activeCharacterLevel(config, buildPath) {
  const profile = activeCharacterProfile(config);
  if (!profile || !buildPath || path.resolve(profile.xmlPath) !== path.resolve(buildPath)) return undefined;
  return characterLevel(profile);
}

function buildXmlAtLevel(xml, level) {
  if (!Number.isInteger(level) || level < 1 || level > 100) return xml;
  return xml.replace(/<Build\b[^>]*>/, (tag) => {
    const attrs = tag.replace(/\s+(?:level|characterLevelAutoMode)\s*=\s*(?:"[^"]*"|'[^']*')/g, '');
    return attrs.replace(/\s*\/?>$/, (end) => ` level="${level}" characterLevelAutoMode="false"${end}`);
  });
}

module.exports = { recordCharacterLevel, characterLevel, activeCharacterLevel, buildXmlAtLevel };
