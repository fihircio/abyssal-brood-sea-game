import React from 'react';
import {
  CLAW_STYLES,
  CreatureConfig,
  FIN_PATTERNS,
  SKIN_PALETTES,
} from '../game/types';

interface CreatorScreenProps {
  config: CreatureConfig;
  bestGeneration: number;
  bestAgeSeconds: number;
  onChange: (next: CreatureConfig) => void;
  onStart: () => void;
}

function formatAge(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export const CreatorScreen: React.FC<CreatorScreenProps> = ({
  config,
  bestGeneration,
  bestAgeSeconds,
  onChange,
  onStart,
}) => {
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-start p-5 md:p-8">
      <div
        className="pointer-events-auto flex max-h-[92vh] w-full max-w-[410px] flex-col gap-5 overflow-y-auto rounded-xl border border-white/12 p-6 text-slate-100 shadow-2xl"
        style={{ backgroundColor: 'rgba(6, 15, 22, 0.9)' }}
      >
        {/* Title Block */}
        <div className="flex flex-col gap-1.5 border-b border-white/10 pb-4">
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">
            Abyssal Brood
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Amphibious predator survival sandbox. Hunt marine schools with your
            crown head-hand, haul onto volcanic islands, and continue your bloodline.
          </p>
          {(bestGeneration > 1 || bestAgeSeconds > 0) && (
            <div className="mt-1 flex items-center gap-2 text-xs text-sky-300/90 font-mono-tabular">
              <span>Best Gen {bestGeneration}</span>
              <span aria-hidden="true">·</span>
              <span>Longest Life {formatAge(bestAgeSeconds)}</span>
            </div>
          )}
        </div>

        {/* Gender Selection */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold tracking-wide text-slate-400">
            Sex &amp; Anatomy
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChange({ ...config, gender: 'male' })}
              className={`flex flex-col items-start gap-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                config.gender === 'male'
                  ? 'border-sky-400/70 bg-sky-500/15 text-white'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
              }`}
            >
              <span className="text-sm font-semibold whitespace-nowrap">Male</span>
              <span className="text-xs leading-snug text-slate-400">
                Heavy dorsal spines, burst swim &amp; Abyssal Roar
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChange({ ...config, gender: 'female' })}
              className={`flex flex-col items-start gap-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                config.gender === 'female'
                  ? 'border-amber-400/70 bg-amber-500/15 text-white'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
              }`}
            >
              <span className="text-sm font-semibold whitespace-nowrap">Female</span>
              <span className="text-xs leading-snug text-slate-400">
                Spiky brood-sac abdomen &amp; lay eggs anywhere (Lvl 12)
              </span>
            </button>
          </div>
        </div>

        {/* Scale Color */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold tracking-wide text-slate-400">Scale Pigment</span>
            <span className="text-slate-300">
              {SKIN_PALETTES.find((p) => p.skinColor === config.skinColor)?.name ?? 'Custom'}
            </span>
          </div>
          <div className="grid grid-cols-6 gap-2">
            {SKIN_PALETTES.map((palette) => {
              const active = config.skinColor === palette.skinColor;
              return (
                <button
                  key={palette.id}
                  type="button"
                  title={palette.name}
                  aria-label={palette.name}
                  onClick={() =>
                    onChange({
                      ...config,
                      skinColor: palette.skinColor,
                      accentColor: palette.accentColor,
                    })
                  }
                  className={`flex h-9 items-center justify-center rounded-md border transition-transform ${
                    active
                      ? 'scale-105 border-white ring-2 ring-sky-400/60'
                      : 'border-white/15 hover:scale-105'
                  }`}
                  style={{
                    background: `linear-gradient(135deg, ${palette.skinColor} 55%, ${palette.accentColor} 100%)`,
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Fin Pattern */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold tracking-wide text-slate-400">
            Fin-Arm Membrane
          </span>
          <div className="grid grid-cols-2 gap-2">
            {FIN_PATTERNS.map((fp) => {
              const active = config.finPattern === fp.id;
              return (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => onChange({ ...config, finPattern: fp.id })}
                  className={`rounded-md border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-sky-400/70 bg-sky-500/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {fp.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Crown Head-Hand Claws */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold tracking-wide text-slate-400">
            Crown Head-Hand Claws
          </span>
          <div className="grid grid-cols-2 gap-2">
            {CLAW_STYLES.map((cs) => {
              const active = config.clawStyle === cs.id;
              return (
                <button
                  key={cs.id}
                  type="button"
                  onClick={() => onChange({ ...config, clawStyle: cs.id })}
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'border-sky-400/70 bg-sky-500/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/25"
                    style={{ backgroundColor: cs.color }}
                  />
                  <span className="truncate">{cs.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Start CTA */}
        <button
          type="button"
          onClick={onStart}
          className="mt-1 w-full rounded-lg bg-sky-500 px-4 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
        >
          Enter Ocean
        </button>
      </div>
    </div>
  );
};
