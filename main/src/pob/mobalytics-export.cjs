'use strict';

const { inflateRawSync } = require('node:zlib');

const MAX_EXPORT_BYTES = 2 * 1024 * 1024;
const SLOTS = {
  Weapon1: 'Weapon 1', Offhand1: 'Weapon 2',
  Weapon2: 'Weapon 1 Swap', Offhand2: 'Weapon 2 Swap',
  Helm1: 'Helmet', BodyArmour1: 'Body Armour', Gloves1: 'Gloves', Boots1: 'Boots',
  Amulet1: 'Amulet', Belt1: 'Belt', Ring1: 'Ring 1', Ring2: 'Ring 2', Ring3: 'Ring 3',
};

function clean(value, limit = 160) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function parseVariant(buffer) {
  const value = JSON.parse(buffer.toString('utf8'));
  if (!value || !clean(value.name) || !Array.isArray(value.inventory_slots) ||
      !Array.isArray(value.skills) || !Array.isArray(value.passives)) {
    throw new Error('Unrecognized PoE 2 planner export');
  }
  const items = value.inventory_slots.slice(0, 100).flatMap((item) => {
    let slot = typeof item?.inventory_id === 'string' && Object.hasOwn(SLOTS, item.inventory_id)
      ? SLOTS[item.inventory_id] : '';
    const uniqueName = clean(item?.unique_name);
    const [base, ...lines] = clean(item?.additional_text, 2000).split(/\r?\n/);
    if (item?.inventory_id === 'Flask1') {
      if (/\bLife Flask$/.test(base) || item.slot_x === 0) slot = 'Flask 1';
      if (/\bMana Flask$/.test(base) || item.slot_x === 1) slot = 'Flask 2';
    }
    if (item?.inventory_id === 'Charm1' && Number.isInteger(item.slot_x) && item.slot_x >= 0 && item.slot_x <= 2) {
      slot = `Charm ${item.slot_x + 1}`;
    }
    const baseName = !uniqueName && /^[\p{L}\p{N}][\p{L}\p{N} '\u2019-]{1,79}$/u.test(base) ? base : '';
    if (!slot || (!uniqueName && !baseName)) return [];
    return [{ slot, uniqueName, baseName, modifiers: lines.flatMap((line) => {
      const mod = /^\s*\d+\.\s*(.+)$/.exec(line)?.[1];
      return mod ? [clean(mod)] : [];
    }).slice(0, 12) }];
  });
  const isGemId = (id) => typeof id === 'string' && /^Metadata\/Items\/Gems?\/[\w-]{1,100}$/.test(id);
  const skillGroups = value.skills.slice(0, 80).flatMap((skill) => {
    if (!isGemId(skill?.id)) return [];
    const supports = Array.isArray(skill.support_skills)
      ? skill.support_skills.slice(0, 12).map((support) => support?.id).filter(isGemId) : [];
    return [{ id: skill.id, supports }];
  });
  const passives = value.passives.slice(0, 500).flatMap((node) => {
    const id = clean(node?.id);
    return /^[\w-]+$/.test(id)
      ? [{ id, weaponSet: node.weapon_set === 1 || node.weapon_set === 2 ? node.weapon_set : undefined }]
      : [];
  });
  return {
    name: clean(value.name), items,
    gems: [...new Set(skillGroups.flatMap((group) => [group.id, ...group.supports]))],
    skillGroups,
    ascendancy: clean(value.ascendancy, 50) || undefined,
    passives,
    passiveCount: new Set(passives.map((node) => node.id)).size,
  };
}

// Read entries in memory. Only bounded JSON planner files are decompressed.
function parsePlannerExport(buffer) {
  if (!buffer.length || buffer.length > MAX_EXPORT_BYTES) throw new Error('Invalid planner export size');
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) return [parseVariant(buffer)];

  let end = buffer.length - 22;
  while (end >= Math.max(0, buffer.length - 65557)) {
    if (buffer.readUInt32LE(end) === 0x06054b50 && end + 22 + buffer.readUInt16LE(end + 20) === buffer.length) break;
    end--;
  }
  if (end < Math.max(0, buffer.length - 65557)) throw new Error('Invalid planner ZIP directory');
  const count = buffer.readUInt16LE(end + 10);
  if (!count || count > 32 || buffer.readUInt32LE(end + 4) !== 0) throw new Error('Unsupported planner ZIP');
  let offset = buffer.readUInt32LE(end + 16);
  const variants = [];
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid planner ZIP entry');
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const zipped = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
    if (!/\.build$/i.test(name) || name.startsWith('__MACOSX/')) continue;
    if (flags & 1 || size > 256 * 1024 || local + 30 > end || buffer.readUInt32LE(local) !== 0x04034b50) {
      throw new Error('Invalid planner ZIP payload');
    }
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (start + zipped > end || (method !== 0 && method !== 8)) throw new Error('Unsupported planner ZIP compression');
    const payload = buffer.subarray(start, start + zipped);
    const unpacked = method === 8 ? inflateRawSync(payload, { maxOutputLength: 256 * 1024 }) : payload;
    if (unpacked.length !== size) throw new Error('Invalid planner ZIP entry size');
    variants.push(parseVariant(unpacked));
  }
  if (!variants.length) throw new Error('No variants in planner ZIP');
  return variants;
}

module.exports = { MAX_EXPORT_BYTES, parsePlannerExport };
