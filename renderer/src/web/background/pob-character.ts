import type { PobBuildProfile } from './models';

export function cleanCharacterName(name: string): string {
  return name.trim().normalize('NFC').slice(0, 64);
}

export function characterKey(name: string | undefined): string {
  return cleanCharacterName(name ?? '').toLowerCase();
}

export function findCharacterProfile(profiles: readonly PobBuildProfile[], name: string): PobBuildProfile | undefined {
  const key = characterKey(name);
  if (!key) return undefined;
  return profiles.find((p) => p.role !== 'guide' && !!p.xmlPath && characterKey(p.characterName) === key);
}

export function saveCharacterSnapshot(
  profiles: PobBuildProfile[],
  snapshot: PobBuildProfile,
  inputName: string,
  previousId?: string,
): { profile: PobBuildProfile; profiles: PobBuildProfile[] } {
  const name = cleanCharacterName(inputName);
  const existing = findCharacterProfile(profiles, name);
  const inherited = existing ?? (!name
    ? profiles.find((p) => p.id === previousId && p.role !== 'guide' && !p.characterName)
    : undefined);
  const profile: PobBuildProfile = {
    ...snapshot, role: 'character', characterName: name || undefined,
    id: existing?.id ?? snapshot.id,
    context: inherited?.context ?? snapshot.context,
    guideProfileId: inherited?.guideProfileId,
    mobalyticsGuide: inherited?.mobalyticsGuide,
  };
  return { profile, profiles: existing ? profiles.map((p) => p.id === profile.id ? profile : p) : [...profiles, profile] };
}
