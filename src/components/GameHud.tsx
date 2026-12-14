import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Dna,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CreatureConfig,
  EGG_INCUBATION_SECONDS,
  HudSnapshot,
  MAX_EGGS,
  MAX_LEVEL,
  MutationKey,
} from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  config: CreatureConfig;
  toastMessage: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onSetTimeScale: (scale: 1 | 2 | 4) => void;
  onApplyMutation: (key: MutationKey) => void;
  onSnatch: () => void;
  onEatHuman: () => void;
  onLayEgg: () => void;
  onGenOrRoar: () => void;
  onResetCamera: () => void;
  onRespawn: () => void;
  onOpenCreator: () => void;
}

function formatAge(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

const MUTATION_LIST: { key: MutationKey; label: string; desc: string }[] = [
  { key: 'swimSpeed', label: 'Fin-Jet Propulsion', desc: '+Swim speed & max stamina' },
  { key: 'crawlSpeed', label: 'Shore Paddle Strength', desc: '+Beach & island crawl speed' },
  { key: 'grabRange', label: 'Head-Hand Tendon Reach', desc: '+Snatch grab distance' },
  { key: 'biteDamage', label: 'Jagged Jaw Force', desc: '+Nutrition per fish & bite power' },
  { key: 'finArmor', label: 'Calcified Scale Plating', desc: '+Max health & predator defense' },
];

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  config,
  toastMessage,
  muted,
  onToggleMute,
  onSetTimeScale,
  onApplyMutation,
  onSnatch,
  onEatHuman,
  onLayEgg,
  onGenOrRoar,
  onResetCamera,
  onRespawn,
  onOpenCreator,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showMutations, setShowMutations] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyH') setDockCollapsed((v) => !v);
      if (e.code === 'KeyM') setShowMutations((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const healthPct = Math.max(0, Math.min(100, (hud.health / Math.max(1, hud.maxHealth)) * 100));
  const hungerPct = Math.max(0, Math.min(100, (hud.hunger / Math.max(1, hud.maxHunger)) * 100));
  const staminaPct = Math.max(0, Math.min(100, (hud.stamina / Math.max(1, hud.maxStamina)) * 100));
  const xpPct = Math.max(0, Math.min(100, (hud.xp / Math.max(1, hud.xpToNext)) * 100));

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 md:p-5">
      {/* Top Row: Clean Unboxed Telemetry (Left) + Vital Gauges (Right) */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Life-Cycle, Habitat & Boat Sightings Column */}
        <div className="pointer-events-auto flex max-w-md flex-col gap-2">
          <div
            className="flex flex-col gap-1.5 rounded-lg border border-white/10 px-4 py-2.5"
            style={{ backgroundColor: 'rgba(6, 15, 22, 0.84)' }}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-200 font-mono-tabular">
              <span className="font-display text-sm font-bold text-white">
                Gen {hud.generation}
              </span>
              {hud.geneticBonusPct > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span className="text-emerald-300">+{hud.geneticBonusPct}% Traits</span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>Age: {formatAge(hud.ageSeconds)}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="text-sky-300">Stage: {hud.stage}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="text-slate-300">Habitat: {hud.habitat}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-400 font-mono-tabular">
              <span>{config.gender === 'female' ? 'Female' : 'Male'}</span>
              <span aria-hidden="true">·</span>
              <span>Prey Eaten: {hud.fishEaten}</span>
              <span aria-hidden="true">·</span>
              <span>Photos Online: {hud.photosTaken}</span>
              <span aria-hidden="true">·</span>
              <span>
                {hud.isUnderwater ? `Depth ${hud.depthMeters}m` : 'Surface / Land'}
              </span>
              {hud.stage !== 'Adult' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Next Stage {Math.round(hud.stageProgress * 100)}%</span>
                </>
              )}
            </div>
          </div>

          {hud.onlineFeed.length > 0 && (
            <div
              className="flex flex-col gap-1.5 rounded-lg border border-white/10 px-3.5 py-2.5"
              style={{ backgroundColor: 'rgba(6, 15, 22, 0.82)' }}
            >
              {hud.onlineFeed.slice(0, 2).map((item) => (
                <div key={item.id} className="flex flex-col gap-0.5 text-[11px] leading-snug">
                  <div className="flex items-center gap-1.5 text-sky-300 font-mono-tabular">
                    <span className="font-semibold">{item.author}</span>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="text-amber-300">{item.tag}</span>
                    <span aria-hidden="true" className="text-slate-500">·</span>
                    <span className="text-slate-400">{item.ageFormatted}</span>
                  </div>
                  <p className="text-slate-200">{item.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top-Right Compact Vitals & Evolution Trigger */}
        <div
          className="pointer-events-auto flex w-56 flex-col gap-2 rounded-lg border border-white/10 p-3"
          style={{ backgroundColor: 'rgba(6, 15, 22, 0.84)' }}
        >
          {/* Health */}
          <div className="flex flex-col gap-0.5">
            <div className="flex justify-between text-[11px] font-medium text-slate-300 font-mono-tabular">
              <span>Health</span>
              <span>{hud.health}/{hud.maxHealth}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-rose-500 transition-[width] duration-150"
                style={{ width: `${healthPct}%` }}
              />
            </div>
          </div>

          {/* Hunger */}
          <div className="flex flex-col gap-0.5">
            <div className="flex justify-between text-[11px] font-medium text-slate-300 font-mono-tabular">
              <span>Hunger</span>
              <span>{hud.hunger}/{hud.maxHunger}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-[width] duration-150"
                style={{ width: `${hungerPct}%` }}
              />
            </div>
          </div>

          {/* Stamina */}
          <div className="flex flex-col gap-0.5">
            <div className="flex justify-between text-[11px] font-medium text-slate-300 font-mono-tabular">
              <span>Stamina</span>
              <span>{hud.stamina}/{hud.maxStamina}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-sky-400 transition-[width] duration-150"
                style={{ width: `${staminaPct}%` }}
              />
            </div>
          </div>

          {/* XP Bar + Mutations Button */}
          <div className="mt-0.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
            <div className="flex flex-1 flex-col gap-1">
              <div className="flex justify-between text-[11px] text-slate-400 font-mono-tabular">
                <span>Lvl {hud.level}/{MAX_LEVEL}</span>
                <span>{hud.level >= MAX_LEVEL ? 'MAX' : `${hud.xp}/${hud.xpToNext} XP`}</span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-[width] duration-150"
                  style={{ width: `${hud.level >= MAX_LEVEL ? 100 : xpPct}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowMutations((v) => !v)}
              className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                hud.mutationPoints > 0
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Dna className="h-3.5 w-3.5" />
              <span>{hud.mutationPoints > 0 ? `+${hud.mutationPoints} Mutate` : 'Traits'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Event Toast & Context Prompts (Center-Bottom above dock, never occluding center creature) */}
      <div className="pointer-events-none flex flex-col items-center gap-2.5">
        {toastMessage && (
          <div
            className="rounded-md border border-sky-400/30 px-4 py-2 text-xs font-medium text-sky-100 shadow-lg"
            style={{ backgroundColor: 'rgba(8, 23, 34, 0.92)' }}
          >
            {toastMessage}
          </div>
        )}

        {/* Contextual Action Prompts */}
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium">
          {hud.nearestPreyName && (
            <div
              className={`rounded-md border px-3 py-1.5 font-mono-tabular ${
                hud.nearestTargetKind === 'human'
                  ? 'border-rose-400/55 text-rose-200'
                  : 'border-sky-400/40 text-sky-200'
              }`}
              style={{ backgroundColor: 'rgba(6, 15, 22, 0.88)' }}
            >
              {hud.nearestTargetKind === 'human'
                ? `[E] Eat ${hud.nearestPreyName} (${hud.nearestPreyDist}m)`
                : `[Click / F] Snatch ${hud.nearestPreyName} (${hud.nearestPreyDist}m)`}
            </div>
          )}

          {hud.canLayEgg && (
            <div
              className="rounded-md border border-amber-400/50 px-3 py-1.5 text-amber-200 font-mono-tabular"
              style={{ backgroundColor: 'rgba(6, 15, 22, 0.88)' }}
            >
              [R] Lay Egg Anywhere ({hud.eggsLaid}/{MAX_EGGS})
            </div>
          )}

          {hud.activeNest && (
            <div
              className="rounded-md border border-amber-400/40 px-3 py-1.5 text-amber-200 font-mono-tabular"
              style={{ backgroundColor: 'rgba(6, 15, 22, 0.88)' }}
            >
              Egg Incubating: {Math.min(EGG_INCUBATION_SECONDS, Math.ceil(EGG_INCUBATION_SECONDS - hud.activeNest.incubationProgress))}s
              {hud.activeEggCount > 1 ? ` · ${hud.activeEggCount} active` : ''}
            </div>
          )}
        </div>

        {/* Collapsible Bottom Control Dock */}
        <div className="pointer-events-auto flex flex-col items-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="flex items-center gap-1.5 rounded-t-md border border-b-0 border-white/12 px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
            style={{ backgroundColor: 'rgba(6, 15, 22, 0.88)' }}
          >
            {dockCollapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>{dockCollapsed ? 'Show Controls (H)' : 'Hide Controls (H)'}</span>
          </button>

          {!dockCollapsed && (
            <div
              className="flex max-w-[94vw] flex-wrap items-center justify-center gap-2 rounded-xl border border-white/12 px-3.5 py-2 shadow-2xl"
              style={{ backgroundColor: 'rgba(6, 15, 22, 0.9)' }}
            >
              <button
                type="button"
                onClick={onSnatch}
                className="rounded-md border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-100 hover:bg-sky-500/25 whitespace-nowrap shrink-0"
              >
                Snatch [F]
              </button>

              <button
                type="button"
                onClick={onEatHuman}
                className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  hud.nearestTargetKind === 'human'
                    ? 'border-rose-400/75 bg-rose-500/25 text-rose-100 hover:bg-rose-500/35'
                    : 'border-rose-400/35 bg-rose-500/12 text-rose-200 hover:bg-rose-500/22'
                }`}
              >
                Eat Human [E]
              </button>

              {config.gender === 'female' && (
                <button
                  type="button"
                  onClick={onLayEgg}
                  disabled={!hud.eggUnlocked || hud.eggsLaid >= MAX_EGGS}
                  title={
                    hud.eggUnlocked
                      ? `Lay Egg Anywhere [R] (${hud.eggsLaid}/${MAX_EGGS})`
                      : 'Turns on at Level 12 · Press [R]'
                  }
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors font-mono-tabular ${
                    hud.canLayEgg
                      ? 'border-amber-400/75 bg-amber-500/25 text-amber-100 hover:bg-amber-500/35'
                      : hud.eggUnlocked
                        ? 'border-amber-400/40 bg-amber-500/12 text-amber-200'
                        : 'border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {hud.eggUnlocked ? `Lay Egg [R] (${hud.eggsLaid}/${MAX_EGGS})` : 'Lay Egg [R] (Lvl 12)'}
                </button>
              )}

              <button
                type="button"
                onClick={onGenOrRoar}
                className="rounded-md border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap shrink-0 transition-colors"
              >
                {hud.roarCooldown > 0
                  ? `Roar (${hud.roarCooldown.toFixed(1)}s)`
                  : 'Roar [G]'}
              </button>

              <div className="mx-1 h-4 w-px bg-white/12" />

              {/* Time Pace Toggle */}
              <div className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 p-0.5">
                {([1, 2, 4] as const).map((pace) => (
                  <button
                    key={pace}
                    type="button"
                    onClick={() => onSetTimeScale(pace)}
                    className={`rounded px-2 py-1 text-[11px] font-medium font-mono-tabular transition-colors ${
                      hud.timeScale === pace
                        ? 'bg-sky-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {pace}x
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onResetCamera}
                title="Reset Camera"
                className="rounded-md border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                title={muted ? 'Unmute Audio' : 'Mute Audio'}
                className="rounded-md border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:text-white"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                onClick={onOpenCreator}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
              >
                Creator
              </button>

              <div className="hidden lg:flex items-center gap-2 pl-2 text-[11px] text-slate-400">
                <span>WASD Swim/Crawl</span>
                <span aria-hidden="true">·</span>
                <span>E Eat Human</span>
                {config.gender === 'female' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>R Lay Egg</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Space Up/Hop</span>
                <span aria-hidden="true">·</span>
                <span>C Dive</span>
                <span aria-hidden="true">·</span>
                <span>Shift Dash</span>
                <span aria-hidden="true">·</span>
                <span>Drag Orbit</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Evolution / Mutation Upgrade Modal */}
      {showMutations && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-black/55 p-4">
          <div
            className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-white/15 p-5 text-slate-100 shadow-2xl"
            style={{ backgroundColor: 'rgba(7, 17, 25, 0.96)' }}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Evolution Mutations
                </h2>
                <p className="text-xs text-slate-400 font-mono-tabular">
                  Available Mutation Points: {hud.mutationPoints}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMutations(false)}
                className="rounded-md border border-white/15 px-3 py-1 text-xs font-medium text-slate-300 hover:text-white"
              >
                Close (M)
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              {MUTATION_LIST.map((item) => {
                const rank = hud.mutations[item.key];
                const canUpgrade = hud.mutationPoints > 0 && rank < 5;
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/5 px-3.5 py-2.5"
                  >
                    <div className="flex flex-col">
                      <span className="text-sm font-semibold text-white">{item.label}</span>
                      <span className="text-xs text-slate-400">{item.desc}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-xs text-slate-300 font-mono-tabular">
                        {rank}/5
                      </span>
                      <button
                        type="button"
                        disabled={!canUpgrade}
                        onClick={() => onApplyMutation(item.key)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                          canUpgrade
                            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {rank >= 5 ? 'Max' : 'Evolve'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Death / Bloodline End Overlay */}
      {hud.isDead && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
          <div
            className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-rose-500/30 p-6 text-slate-100 shadow-2xl"
            style={{ backgroundColor: 'rgba(10, 16, 22, 0.96)' }}
          >
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-2xl font-bold text-rose-400">
                Creature Perished
              </h2>
              <p className="text-sm text-slate-300">
                {hud.deathReason ?? 'Lost to the abyss'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-white/5 p-3 text-xs font-mono-tabular">
              <div className="flex flex-col">
                <span className="text-slate-400">Generation</span>
                <span className="text-base font-bold text-white">Gen {hud.generation}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-slate-400">Age Reached</span>
                <span className="text-base font-bold text-white">{formatAge(hud.ageSeconds)}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-slate-400">Stage</span>
                <span className="text-sm font-semibold text-sky-300">{hud.stage}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-slate-400">Prey Eaten</span>
                <span className="text-sm font-semibold text-amber-300">{hud.fishEaten}</span>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onRespawn}
                className="flex-1 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400"
              >
                New Hatchling
              </button>
              <button
                type="button"
                onClick={onOpenCreator}
                className="rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/10"
              >
                Creator
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
