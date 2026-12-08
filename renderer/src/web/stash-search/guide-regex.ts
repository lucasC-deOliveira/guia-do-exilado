import { buildModSearch, hasMin, modTokens, statLines, type ModLang, type RegexBase, type RegexModData } from './mod-regex';
import { SEARCH_LIMIT } from './regex';

const stripTags = (line: string): string => line.replace(/\{[^}]*\}/g, '');

function modKey(line: string): string {
  return stripTags(line).toLowerCase()
    .replace(/\(\s*[+-]?\d+(?:\.\d+)?\s*[-–]\s*[+-]?\d+(?:\.\d+)?\s*\)|\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ').trim();
}

export function guideBaseRegex(data: RegexModData, lang: ModLang, base: RegexBase, itemClass: string, modifiers: readonly string[], selected?: ReadonlySet<string>, minimums?: ReadonlyMap<string, number>) {
  const tokens = modTokens(data, lang);
  const baseToken = tokens.baseGroup([base]);
  if (!baseToken) return null;
  const required = [itemClass, baseToken];
  const guideLines = new Map(modifiers.map((line) => [modKey(line), stripTags(line)]));
  const options: { key: string; label: string; included: boolean; canMin: boolean; min: number }[] = [];
  for (const stat of statLines(data)) {
    if (stat.subs.length && base.sub && !stat.subs.includes(base.sub)) continue;
    const wording = [stat.en, stat.pt, ...stat.alt.flatMap((alt) => [alt.en, alt.pt])].map(modKey).find((key) => guideLines.has(key));
    if (!wording) continue;
    const canMin = hasMin(stat);
    const values = guideLines.get(wording)?.match(/\([^)]*\d\s*[-–]\s*\d[^)]*\)|-?\d+(?:\.\d+)?/g) ?? [];
    const guideMin = canMin && values.length === 1 && /^\d{1,4}$/.test(values[0]) ? Number(values[0]) : 0;
    const min = canMin ? (minimums?.get(stat.key) ?? guideMin) : 0;
    const token = tokens.term(stat.key, min);
    if (!token) continue;
    const included = selected?.has(stat.key) ?? !buildModSearch({ required: [...required, token], picked: [], mode: 'all' }, tokens).over;
    if (included) required.push(token);
    const template = stat[lang];
    const label = guideMin > 0
      ? template.replace(/[+-]?#%?\s*/g, ' ').replace(/\s+/g, ' ').trim()
      : values.length === template.split('#').length - 1
        ? template.replace(/#/g, () => values.shift() ?? '#')
        : template;
    options.push({ key: stat.key, label, included, canMin, min });
  }
  return { ...buildModSearch({ required, picked: [], mode: 'all' }, tokens), options };
}

export function guideUniqueRegex(name: string, lang: ModLang) {
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('"', '\\x22');
  const text = `"${lang === 'pt' ? 'raridade: .nico' : 'rarity: unique'}" "^${escaped}$"`;
  return escaped && text.length <= SEARCH_LIMIT ? { text, over: false, options: [] } : null;
}
