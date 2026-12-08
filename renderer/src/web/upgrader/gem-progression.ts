import type { Pob2GemInfo, PobSkillSet } from '../background/bridge';
import type { MobalyticsVariant } from '../background/models';

interface Gem {
  name: string;
  id: string;
  level: number | null;
}

interface SkillGroup {
  skill: Gem;
  supports: Gem[];
  slot: string;
}

export type GemStep =
  | { kind: 'skill' | 'support'; skill: string; gem: string }
  | { kind: 'level'; skill: string; gem: string; current: number; target: number };

const gemId = (id: string): string => (id.split('/').pop() ?? '').toLowerCase();
const gemName = (name: string): string => name.trim().toLowerCase();
const matches = (a: Gem, b: Gem): boolean => (a.id !== '' && a.id === b.id) || gemName(a.name) === gemName(b.name);

export function pobGemGroups(set: PobSkillSet | undefined): SkillGroup[] | undefined {
  return set?.groups.filter((group) => group.enabled && !group.source).flatMap((group) => {
    const gems = group.gems.filter((gem) => gem.enabled && gem.name).map((gem) => ({ ...gem, id: gemId(gem.gemId) }));
    const supports = gems.filter((gem) => gem.support);
    return gems.filter((gem) => !gem.support).map((skill) => ({ skill, supports, slot: group.slot }));
  });
}

export function mobalyticsGemGroups(variant: MobalyticsVariant, catalog: Record<string, Pob2GemInfo>): SkillGroup[] {
  const gems = new Map(Object.entries(catalog).filter(([, info]) => info.gameId).map(([name, info]) => [
    gemId(info.gameId!), { name, id: gemId(info.gameId!), level: null, support: info.support },
  ]));
  // Older imports have only a flat list, so only the active skills can be attributed.
  const groups = variant.skillGroups?.length ? variant.skillGroups : variant.gems.map((id) => ({ id, supports: [] }));
  return groups.flatMap((group) => {
    const skill = gems.get(gemId(group.id));
    if (!skill || skill.support) return [];
    const supports = group.supports.flatMap((id) => {
      const gem = gems.get(gemId(id));
      return gem?.support ? [gem] : [];
    });
    return [{ skill, supports, slot: '' }];
  });
}

export function gemProgression(current: SkillGroup[], guide: SkillGroup[], mainSkill: string): GemStep[] {
  const steps: { step: GemStep; priority: number }[] = [];
  for (const group of guide) {
    const skill = group.skill.name;
    const priority = gemName(skill) === gemName(mainSkill) ? 0 : 3;
    const candidates = current.filter((entry) => matches(entry.skill, group.skill));
    const sameSlot = group.slot ? candidates.filter((entry) => entry.slot === group.slot) : [];
    const supportCount = (entry: SkillGroup) => group.supports.filter((gem) => entry.supports.some((support) => matches(gem, support))).length;
    const equipped = (sameSlot.length ? sameSlot : candidates).sort((a, b) =>
      supportCount(b) - supportCount(a) || (b.skill.level ?? 0) - (a.skill.level ?? 0),
    )[0];
    if (!equipped) {
      steps.push({ step: { kind: 'skill', skill, gem: skill }, priority });
      continue;
    }
    for (const support of group.supports) {
      if (!equipped.supports.some((gem) => matches(gem, support))) {
        steps.push({ step: { kind: 'support', skill, gem: support.name }, priority: priority + 1 });
      }
    }
    const from = equipped.skill.level;
    const to = group.skill.level;
    if (from !== null && to !== null && from > 0 && to > from) {
      steps.push({ step: { kind: 'level', skill, gem: skill, current: from, target: to }, priority: priority + 2 });
    }
  }
  return [...new Map(steps.sort((a, b) => a.priority - b.priority).map(({ step }) => [JSON.stringify(step), step])).values()];
}
