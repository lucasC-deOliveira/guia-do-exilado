type ItemRarity = 'normal' | 'magic' | 'rare';

// Never game art: only text and rarity colours.
interface ItemCard {
  name: string;
  rarity: ItemRarity;
  mods: string[];
  empty?: string;
}

interface CurrencyRow {
  cur: string;
  name: string;
  desc: string;
}

export type GuideBlock =
  | { t: 'p'; text: string }
  | { t: 'h'; text: string }
  | { t: 'rarity'; items: { cls: 'normal' | 'magic' | 'rare' | 'unique'; name: string; desc: string }[] }
  | { t: 'cur'; items: CurrencyRow[] }
  | { t: 'flow'; before: ItemCard; cur: string; curName: string; after: ItemCard; note: string }
  | { t: 'callout'; kind: 'good' | 'bad' | 'info' | 'warn'; text: string }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'image'; src: string; alt: string; caption?: string }
  | { t: 'code'; label: string; pattern: string; /** '' = does not exist yet. */ patternPt?: string; note?: string }
  | { t: 'tree' }
  | { t: 'goto'; label: string; route: string }
  | { t: 'links'; items: { label: string; url: string }[] };

export interface GuideChapter {
  id: string;
  title: string;
  intro?: string;
  blocks: GuideBlock[];
}

export type GuideCategory = 'campanha' | 'endgame' | 'farm' | 'crafting' | 'economia';
export type GuideLevel = 'iniciante' | 'intermediario' | 'avancado';

export const GUIDE_CATEGORIES: GuideCategory[] = ['campanha', 'endgame', 'farm', 'crafting', 'economia'];
export const GUIDE_LEVELS: GuideLevel[] = ['iniciante', 'intermediario', 'avancado'];

export interface Guide {
  id: string;
  title: string;
  category: GuideCategory;
  level: GuideLevel;
  desc: string;
  creator?: string;
  readMin: number;
  cover?: string;
  about?: GuideBlock[];
  chapters: GuideChapter[];
}
