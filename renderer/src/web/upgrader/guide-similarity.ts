import type { PobBuildData, PobSkillSet } from '../background/bridge';

function activeSkills(set: PobSkillSet | undefined): Set<string> {
  return new Set(set?.groups.filter((group) => group.enabled).flatMap((group) =>
    group.gems.filter((gem) => gem.enabled && !gem.support && gem.name)
      .map((gem) => gem.gemId || gem.name),
  ));
}

function coverage<T>(current: Set<T>, guide: Set<T>): number {
  let shared = 0;
  for (const entry of current) {
    if (guide.has(entry)) shared++;
  }
  return current.size ? shared / current.size : 0;
}

export function guideSimilarity(current: PobBuildData, guide: PobBuildData): number {
  const tree = current.treeSpecs.find((spec) => spec.active);
  if (!tree || !tree.ascendClassId || tree.nodes.length < 15) return 0;

  const nodes = new Set(tree.nodes);
  const skills = activeSkills(current.skillSets.find((set) => set.active));
  let treeMatch = 0;
  for (const spec of guide.treeSpecs) {
    if (spec.classId === tree.classId && spec.ascendClassId === tree.ascendClassId &&
        spec.treeVersion === tree.treeVersion) {
      treeMatch = Math.max(treeMatch, coverage(nodes, new Set(spec.nodes)));
    }
  }

  const skillMatch = Math.max(0, ...guide.skillSets.map((set) => coverage(skills, activeSkills(set))));
  // Use coverage of the player's build so a later guide stage can still match.
  return treeMatch >= 0.7 && skillMatch >= 0.6 ? treeMatch * 0.65 + skillMatch * 0.35 : 0;
}
