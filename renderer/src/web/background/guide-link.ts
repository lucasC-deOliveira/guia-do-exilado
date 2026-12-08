import type { MobalyticsGuide, PobBuildProfile } from './models';

type GuideLink = { kind: 'pob'; id: string } | { kind: 'mobalytics'; guide: MobalyticsGuide } | null;

export function withGuideLink(profile: PobBuildProfile, link: GuideLink): PobBuildProfile {
  return {
    ...profile,
    guideProfileId: link?.kind === 'pob' ? link.id : undefined,
    mobalyticsGuide: link?.kind === 'mobalytics' ? link.guide : undefined,
  };
}

export function normalizeGuideLink(profile: PobBuildProfile): PobBuildProfile {
  const mobalytics = profile.mobalyticsGuide;
  if (!profile.guideProfileId || !mobalytics) return profile;
  // Older versions displayed Mobalytics first when a variant was selected.
  const index = mobalytics.variantIndex;
  return index !== undefined && mobalytics.variants?.[index]
    ? withGuideLink(profile, { kind: 'mobalytics', guide: mobalytics })
    : withGuideLink(profile, { kind: 'pob', id: profile.guideProfileId });
}
