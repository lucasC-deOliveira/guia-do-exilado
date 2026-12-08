import type { CompareMetricRow, ComparePresentation } from '../background/bridge';
import type { I18n } from '../i18n/i18n';

type Warning = NonNullable<ComparePresentation['warnings']>[number];

const ROW_KEYS = new Set([
  'primary_offense',
  'ehp',
  'worst_max_hit',
  'life',
  'energy_shield',
  'spirit',
  'mana',
  'armour',
  'evasion',
  'movement_speed',
  'fire_res',
  'cold_res',
  'lightning_res',
  'chaos_res',
  'speed',
  'crit_chance',
  'crit_multi',
  'block',
  'mana_cost',
]);

const SLOT_KEYS: Record<string, string> = {
  'Weapon 1': 'weapon1',
  'Weapon 2': 'weapon2',
  'Weapon 1 Swap': 'weapon1Swap',
  'Weapon 2 Swap': 'weapon2Swap',
  Helmet: 'helmet',
  'Body Armour': 'body',
  Gloves: 'gloves',
  Boots: 'boots',
  Amulet: 'amulet',
  'Ring 1': 'ring1',
  'Ring 2': 'ring2',
  'Ring 3': 'ring3',
  Belt: 'belt',
};

export function rowLabel(i18n: I18n, row: CompareMetricRow): string {
  return ROW_KEYS.has(row.key) ? i18n.t('compare.row.' + row.key) : row.label;
}

export function slotLabel(i18n: I18n, label: string): string {
  const key = SLOT_KEYS[label];
  if (key) return i18n.t('compare.slot.' + key);
  const socket = /^Socket (\d+)$/.exec(label);
  if (socket) return i18n.t('compare.slot.socket', { n: socket[1] });
  return label;
}

function compact(n: number, locale: string): string {
  const abs = Math.abs(n);
  if (abs < 100 && !Number.isInteger(n)) return n.toLocaleString(locale, { maximumFractionDigits: abs < 10 ? 2 : 1 });
  if (abs < 10_000) return Math.round(n).toLocaleString(locale);
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 }).format(n);
}

function signed(text: string, n: number): string {
  if (n > 0) return '+' + text;
  if (n < 0) return '−' + text;
  return text;
}

const POINT_KEYS = new Set(['movement_speed', 'crit_chance', 'crit_multi', 'block']);

function isPoints(row: CompareMetricRow): boolean {
  return row.key.endsWith('_res') || POINT_KEYS.has(row.key);
}

export function rowDelta(row: CompareMetricRow, locale: string, pointUnit = '%'): string {
  const abs = row.absolute_delta ?? 0;
  if (isPoints(row)) return signed(`${compact(Math.abs(abs), locale)}${pointUnit}`, abs);
  const pct = row.percent_delta;
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return signed(compact(Math.abs(abs), locale), abs);
  const fixed = Math.abs(pct).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return signed(`${fixed}%`, pct);
}

export function rowValues(row: CompareMetricRow, locale: string): { cur: string; cand: string } {
  if (row.cur === undefined || row.cand === undefined) return { cur: '', cand: '' };
  const unit = isPoints(row) ? '%' : '';
  return { cur: compact(row.cur, locale) + unit, cand: compact(row.cand, locale) + unit };
}

export function warningText(i18n: I18n, w: Warning): string {
  const v = w.values ?? {};
  const round = (n: number | undefined) => String(Math.round(n ?? 0));
  if ((w.code === 'RES_CAP_LOST' || w.code === 'RES_DEFICIT_WORSENED') && w.metric) {
    return i18n.t('compare.warn.' + w.code, {
      res: i18n.t('compare.row.' + w.metric),
      cur: round(v.cur),
      cand: round(v.cand),
      cap: round(v.cap),
    });
  }
  if (w.code === 'RESOURCE_FAILURE' || w.code === 'MANA_SUSTAIN_DEFICIT' || w.code === 'MANA_COST_EXCEEDS_POOL') {
    const format = new Intl.NumberFormat(i18n.locale(), { maximumFractionDigits: 2 });
    return i18n.t('compare.warn.' + w.code, { cand: format.format(v.cand ?? 0), cap: format.format(v.cap ?? 0) });
  }
  if (w.code === 'MAIN_SKILL_INVALID') return i18n.t('compare.warn.MAIN_SKILL_INVALID');
  if (w.code === 'ATTRIBUTE_REQUIREMENT_LOST' || w.code === 'EQUIP_REQUIREMENT_NOT_MET') {
    const params = { cand: round(v.cand), cap: round(v.cap) };
    if (w.metric === 'level') return i18n.t('compare.warn.EQUIP_LEVEL', params);
    return i18n.t('compare.warn.' + w.code, { ...params, attr: i18n.t('compare.attr.' + w.metric) });
  }
  return w.text || w.detail || '';
}

export function itemTitle(p: ComparePresentation): { name: string; base: string } {
  const name = p.item_name || '';
  const base = p.base_type || '';
  if (base && name.endsWith(', ' + base)) return { name: stripBase(name, base), base };
  if (base && name === base) return { name, base: '' };
  return { name, base };
}

export function stripBase(name: string, base: string): string {
  return base && name.endsWith(', ' + base) ? name.slice(0, -(base.length + 2)) : name;
}
