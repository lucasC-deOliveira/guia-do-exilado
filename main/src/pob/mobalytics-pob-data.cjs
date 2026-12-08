'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_TREE_BYTES = 12 * 1024 * 1024;
const officialTags = { '0_5': '0.5.0', '0_4': '0.4.0' };
const officialTrees = new Map();
const itemData = new Map();

async function officialNodes(version) {
  const tag = officialTags[version];
  if (!tag) return [];
  if (officialTrees.has(version)) return officialTrees.get(version);
  const response = await fetch(`https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/${tag}/data.json`, {
    redirect: 'error', signal: AbortSignal.timeout(9000),
  });
  if (!response.ok || !response.body) throw new Error('Official passive tree is unavailable');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_TREE_BYTES) throw new Error('Official passive tree exceeds the response size limit');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const nodes = Object.values(data.nodes ?? {});
  officialTrees.set(version, nodes);
  return nodes;
}

function normalizedName(name) {
  return String(name ?? '').replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2').replace(/[\[\]]/g, '').trim().toLowerCase();
}

async function resolvePassives(plan, tree, version) {
  if (!plan?.length || !tree) return { nodes: [], weaponSets: [[], []], missing: 0 };
  const known = new Map();
  const add = (id, hash) => {
    if (!id || !Number.isInteger(hash) || !tree.nodes[hash]) return;
    if (known.has(id) && known.get(id) !== hash) known.set(id, null);
    else known.set(id, hash);
  };
  for (const node of Object.values(tree.nodes)) add(node.stringId, node.skill);
  if (plan.some(({ id }) => !known.has(id))) {
    const fromLocal = new Set(known.keys());
    const nodes = await officialNodes(version).catch(() => []);
    for (const node of nodes) {
      const local = tree.nodes[node.skill];
      if (!fromLocal.has(node.id) && local && normalizedName(local.name) === normalizedName(node.name)) add(node.id, node.skill);
    }
  }

  const allocations = new Map();
  const missing = new Set();
  for (const { id, weaponSet } of plan) {
    const hash = known.get(id);
    if (!hash) {
      missing.add(id);
      continue;
    }
    const set = weaponSet === 1 || weaponSet === 2 ? weaponSet : 0;
    if (!allocations.has(hash)) allocations.set(hash, new Set());
    allocations.get(hash).add(set);
  }
  const weaponSets = [[], []];
  for (const [hash, sets] of allocations) {
    if (sets.size === 1 && !sets.has(0)) weaponSets[sets.values().next().value - 1].push(hash);
  }
  return { nodes: [...allocations.keys()], weaponSets, missing: missing.size };
}

function luaFiles(program, folder) {
  const dir = path.join(program, 'Data', folder);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((file) => file.isFile() && file.name.endsWith('.lua'))
    .map((file) => fs.readFileSync(path.join(dir, file.name), 'utf8'));
}

function catalog(program) {
  if (itemData.has(program)) return itemData.get(program);
  const bases = new Set(luaFiles(program, 'Bases').flatMap((text) =>
    [...text.matchAll(/itemBases\["([^"]+)"\]\s*=/g)].map((match) => match[1]),
  ));
  const uniques = new Map();
  for (const text of luaFiles(program, 'Uniques')) {
    for (const block of text.matchAll(/\[\[\s*([^\r\n]+)\r?\n([^\r\n]+)\r?\n([\s\S]*?)\]\]/g)) {
      const [, name, base, stats] = block;
      if (bases.has(base.trim()) && !uniques.has(name.trim())) {
        uniques.set(name.trim(), `Rarity: UNIQUE\n${name.trim()}\n${base.trim()}\n${stats.trim()}`);
      }
    }
  }
  const data = { bases, uniques };
  itemData.set(program, data);
  return data;
}

function resolveItems(targets, tree) {
  if (!tree) return [];
  const { bases, uniques } = catalog(tree.program);
  const items = new Map();
  for (const target of targets ?? []) {
    if (items.has(target.slot)) continue;
    const mods = (target.modifiers ?? []).filter((line) => typeof line === 'string' && !/[\r\n]/.test(line));
    const isUtility = /^(Flask|Charm) /.test(target.slot);
    const raw = target.uniqueName ? uniques.get(target.uniqueName) : bases.has(target.baseName)
      ? [
        `Rarity: ${mods.length ? (isUtility ? 'MAGIC' : 'RARE') : 'NORMAL'}`,
        ...(mods.length && !isUtility ? [target.baseName] : []),
        target.baseName,
        'Implicits: 0',
        ...mods,
      ].join('\n')
      : undefined;
    if (raw) items.set(target.slot, raw);
  }
  return [...items].map(([slot, raw]) => ({ slot, raw }));
}

module.exports = { resolvePassives, resolveItems };
