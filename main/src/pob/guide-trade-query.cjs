'use strict';

function guideTradeQuery(opts) {
  const target = opts.guideTarget;
  const type = typeof target?.baseName === 'string' ? target.baseName.trim() : '';
  const name = typeof target?.uniqueName === 'string' ? target.uniqueName.trim() : '';
  if ((!type && !name) || type.length > 160 || name.length > 160) return null;

  const query = {
    status: { option: opts.tradeType || 'securable' },
    stats: [],
    filters: {
      type_filters: { filters: { rarity: { option: name ? 'unique' : 'nonunique' } } },
    },
  };
  if (type) query.type = type;
  if (name) query.name = name;
  const mods = (entries) => (Array.isArray(entries) ? entries : []).flatMap((entry) =>
    typeof entry?.id === 'string' && entry.id
      ? [{ id: entry.id, ...(Number.isFinite(entry.min) ? { value: { min: entry.min } } : {}) }]
      : [],
  );
  query.stats.push({ type: 'and', filters: mods(opts.requiredMods) });
  const blocked = mods(opts.blockedMods);
  if (blocked.length) query.stats.push({ type: 'not', filters: blocked });

  const misc = {};
  if (opts.includeMirrored !== true) misc.mirrored = { option: 'false' };
  if (opts.includeCorrupted === false) misc.corrupted = { option: 'false' };
  if (Object.keys(misc).length) query.filters.misc_filters = { filters: misc };

  const price = {};
  if (opts.maxPrice > 0) price.max = opts.maxPrice;
  if (opts.maxPriceType) price.option = opts.maxPriceType;
  if (Object.keys(price).length) query.filters.trade_filters = { filters: { price } };
  if (opts.maxLevel > 0) query.filters.req_filters = { filters: { lvl: { max: Math.floor(opts.maxLevel) } } };
  if (opts.sockets > 0) {
    query.filters.equipment_filters = { filters: { rune_sockets: { min: Math.floor(opts.sockets) } } };
  }
  return { query, sort: { price: 'asc' } };
}

module.exports = { guideTradeQuery };
