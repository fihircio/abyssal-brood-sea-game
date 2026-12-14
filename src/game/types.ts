export type Gender = 'male' | 'female';

export type FinPattern = 'veined' | 'spotted' | 'banded' | 'bioluminescent';

export type ClawStyle = 'hooked' | 'serrated' | 'obsidian' | 'amber';

export type GrowthStage = 'Hatchling' | 'Juvenile' | 'Sub-Adult' | 'Adult';

export type HabitatType =
  | 'Deep Abyss'
  | 'Kelp Forest'
  | 'Shallow Reef'
  | 'Tide Pool'
  | 'Sandy Beach'
  | 'Volcanic Island';

export type PreyKind = 'reef_fish' | 'lanternfish' | 'barracuda' | 'crab' | 'shark';

export type MutationKey =
  | 'swimSpeed'
  | 'crawlSpeed'
  | 'grabRange'
  | 'biteDamage'
  | 'finArmor';

export interface CreatureConfig {
  gender: Gender;
  skinColor: string;
  accentColor: string;
  finPattern: FinPattern;
  clawStyle: ClawStyle;
}

export interface MutationLevels {
  swimSpeed: number;
  crawlSpeed: number;
  grabRange: number;
  biteDamage: number;
  finArmor: number;
}

export interface SkinPalette {
  id: string;
  name: string;
  skinColor: string;
  accentColor: string;
}

export const SKIN_PALETTES: SkinPalette[] = [
  { id: 'obsidian', name: 'Abyssal Slate', skinColor: '#1f2e3b', accentColor: '#38bdf8' },
  { id: 'crimson', name: 'Volcanic Crimson', skinColor: '#5b2226', accentColor: '#fb7185' },
  { id: 'teal', name: 'Trench Teal', skinColor: '#174952', accentColor: '#2dd4bf' },
  { id: 'emerald', name: 'Kelp Emerald', skinColor: '#1d4534', accentColor: '#4ade80' },
  { id: 'indigo', name: 'Pelagic Indigo', skinColor: '#282c54', accentColor: '#818cf8' },
  { id: 'bone', name: 'Pale Leviathan', skinColor: '#7b786a', accentColor: '#f59e0b' },
];

export const FIN_PATTERNS: { id: FinPattern; label: string }[] = [
  { id: 'veined', label: 'Veined' },
  { id: 'spotted', label: 'Spotted' },
  { id: 'banded', label: 'Banded' },
  { id: 'bioluminescent', label: 'Bioluminescent' },
];

export const CLAW_STYLES: { id: ClawStyle; label: string; color: string }[] = [
  { id: 'hooked', label: 'Ivory Hooked', color: '#e2dcc8' },
  { id: 'serrated', label: 'Bone Serrated', color: '#cfc4ad' },
  { id: 'obsidian', label: 'Obsidian Talon', color: '#1e242b' },
  { id: 'amber', label: 'Amber Spine', color: '#d97706' },
];

export interface StageDefinition {
  stage: GrowthStage;
  minAge: number;
  maxAge: number;
  scale: number;
  description: string;
}

export const GROWTH_STAGES: StageDefinition[] = [
  {
    stage: 'Hatchling',
    minAge: 0,
    maxAge: 60,
    scale: 0.35,
    description: 'Nimble reef swimmer; fragile on open land.',
  },
  {
    stage: 'Juvenile',
    minAge: 60,
    maxAge: 180,
    scale: 0.65,
    description: 'Unlocks breach jumps and faster shore crawling.',
  },
  {
    stage: 'Sub-Adult',
    minAge: 180,
    maxAge: 360,
    scale: 0.9,
    description: 'Sharper fin blades and extended head-hand reach.',
  },
  {
    stage: 'Adult',
    minAge: 360,
    maxAge: Infinity,
    scale: 1.25,
    description: 'Apex scale (Age 6m+ or Level 12); unlocks Laying Eggs anywhere or Abyssal Roar.',
  },
];

export const MAX_LEVEL = 12;
export const MAX_EGGS = 500;

export function getStageForAge(ageSeconds: number, level = 1): StageDefinition {
  let ageIdx = 0;
  for (let i = GROWTH_STAGES.length - 1; i >= 0; i--) {
    if (ageSeconds >= GROWTH_STAGES[i].minAge) {
      ageIdx = i;
      break;
    }
  }
  const levelIdx = level >= MAX_LEVEL ? 3 : level >= 8 ? 2 : level >= 4 ? 1 : 0;
  return GROWTH_STAGES[Math.max(ageIdx, levelIdx)];
}

export interface NestState {
  id: number;
  x: number;
  y: number;
  z: number;
  incubationProgress: number; // 0..20 seconds
  hatched: boolean;
}

export interface OnlineSighting {
  id: number;
  author: string;
  tag: string;
  message: string;
  ageFormatted: string;
}

export interface HudSnapshot {
  ageSeconds: number;
  stage: GrowthStage;
  stageProgress: number; // 0..1 to next stage
  habitat: HabitatType;
  isUnderwater: boolean;
  isOnLand: boolean;
  generation: number;
  geneticBonusPct: number;
  health: number;
  maxHealth: number;
  hunger: number;
  maxHunger: number;
  stamina: number;
  maxStamina: number;
  xp: number;
  xpToNext: number;
  level: number;
  mutationPoints: number;
  mutations: MutationLevels;
  fishEaten: number;
  nearestPreyName: string | null;
  nearestPreyDist: number | null;
  nearestTargetKind: 'prey' | 'human' | null;
  eggUnlocked: boolean;
  canLayEgg: boolean;
  eggsLaid: number;
  activeEggCount: number;
  activeNest: NestState | null;
  hatchedOffspringCount: number;
  canPossessOffspring: boolean;
  roarCooldown: number;
  maxRoarCooldown: number;
  isDead: boolean;
  deathReason: string | null;
  timeScale: 1 | 2 | 4;
  depthMeters: number;
  bestGeneration: number;
  bestAgeSeconds: number;
  photosTaken: number;
  onlineFeed: OnlineSighting[];
}

export const WATER_LEVEL = 0;
export const WORLD_RADIUS = 165;
export const EGG_INCUBATION_SECONDS = 20;
