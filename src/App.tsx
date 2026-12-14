import { useCallback, useEffect, useRef, useState } from 'react';
import { CreatorScreen } from './components/CreatorScreen';
import { GameHud } from './components/GameHud';
import { soundEngine } from './game/audio';
import { GameEngine } from './game/engine';
import {
  CreatureConfig,
  HudSnapshot,
  MutationKey,
  SKIN_PALETTES,
} from './game/types';

const DEFAULT_CONFIG: CreatureConfig = {
  gender: 'female',
  skinColor: SKIN_PALETTES[0].skinColor,
  accentColor: SKIN_PALETTES[0].accentColor,
  finPattern: 'veined',
  clawStyle: 'hooked',
};

const INITIAL_HUD: HudSnapshot = {
  ageSeconds: 0,
  stage: 'Hatchling',
  stageProgress: 0,
  habitat: 'Shallow Reef',
  isUnderwater: true,
  isOnLand: false,
  generation: 1,
  geneticBonusPct: 0,
  health: 80,
  maxHealth: 80,
  hunger: 80,
  maxHunger: 80,
  stamina: 100,
  maxStamina: 100,
  xp: 0,
  xpToNext: 45,
  level: 1,
  mutationPoints: 0,
  mutations: {
    swimSpeed: 0,
    crawlSpeed: 0,
    grabRange: 0,
    biteDamage: 0,
    finArmor: 0,
  },
  fishEaten: 0,
  nearestPreyName: null,
  nearestPreyDist: null,
  nearestTargetKind: null,
  eggUnlocked: false,
  canLayEgg: false,
  eggsLaid: 0,
  activeEggCount: 0,
  activeNest: null,
  hatchedOffspringCount: 0,
  canPossessOffspring: false,
  roarCooldown: 0,
  maxRoarCooldown: 5.5,
  isDead: false,
  deathReason: null,
  timeScale: 1,
  depthMeters: 1.5,
  bestGeneration: 1,
  bestAgeSeconds: 0,
  photosTaken: 0,
  onlineFeed: [],
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [screen, setScreen] = useState<'creator' | 'playing'>('creator');
  const [config, setConfig] = useState<CreatureConfig>(DEFAULT_CONFIG);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new GameEngine(
      container,
      DEFAULT_CONFIG,
      (snapshot) => setHud(snapshot),
      (msg) => showToast(msg),
    );
    engineRef.current = engine;

    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, [showToast]);

  const handleConfigChange = (next: CreatureConfig) => {
    setConfig(next);
    engineRef.current?.setCreatureConfig(next);
  };

  const handleStartGame = () => {
    setScreen('playing');
    engineRef.current?.startNewGame(config);
  };

  const handleOpenCreator = () => {
    setScreen('creator');
    engineRef.current?.returnToCreator();
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const handleSetTimeScale = (scale: 1 | 2 | 4) => {
    engineRef.current?.setTimeScale(scale);
  };

  const handleApplyMutation = (key: MutationKey) => {
    engineRef.current?.applyMutation(key);
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#050c12]">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {screen === 'creator' ? (
        <CreatorScreen
          config={config}
          bestGeneration={hud.bestGeneration}
          bestAgeSeconds={hud.bestAgeSeconds}
          onChange={handleConfigChange}
          onStart={handleStartGame}
        />
      ) : (
        <GameHud
          hud={hud}
          config={config}
          toastMessage={toastMessage}
          muted={muted}
          onToggleMute={handleToggleMute}
          onSetTimeScale={handleSetTimeScale}
          onApplyMutation={handleApplyMutation}
          onSnatch={() => engineRef.current?.triggerSnatchOrBite()}
          onEatHuman={() => engineRef.current?.triggerEatHumanAction()}
          onLayEgg={() => engineRef.current?.triggerLayEgg()}
          onGenOrRoar={() => engineRef.current?.triggerGenOrRoar()}
          onResetCamera={() => engineRef.current?.resetCamera()}
          onRespawn={() => engineRef.current?.startNewGame(config)}
          onOpenCreator={handleOpenCreator}
        />
      )}
    </div>
  );
}
