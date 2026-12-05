import { useEffect, useRef, useState } from 'react';
import { ChampionSelect } from './components/ChampionSelect';
import { GameHUD } from './components/GameHUD';
import { MobaGameEngine } from './game/engine';
import { ChampionId, GameMode, HUDState } from './game/types';
import { soundEngine } from './game/audio';

export default function App() {
  const [matchConfig, setMatchConfig] = useState<{
    championId: ChampionId;
    mode: GameMode;
  } | null>(null);
  const [hud, setHud] = useState<HUDState | null>(null);
  const [muted, setMuted] = useState(false);

  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MobaGameEngine | null>(null);

  useEffect(() => {
    if (!matchConfig || !canvasContainerRef.current) return;

    const engine = new MobaGameEngine(
      canvasContainerRef.current,
      matchConfig.championId,
      matchConfig.mode,
      (snapshot) => setHud(snapshot)
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
      setHud(null);
    };
  }, [matchConfig]);

  const handleToggleMute = () => {
    soundEngine.muted = !soundEngine.muted;
    setMuted(soundEngine.muted);
  };

  if (!matchConfig) {
    return (
      <ChampionSelect
        onStartMatch={(championId, mode) => {
          soundEngine.unlock();
          setMatchConfig({ championId, mode });
        }}
      />
    );
  }

  return (
    <div className="relative w-full h-full bg-[#090e14] overflow-hidden">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={canvasContainerRef} className="w-full h-full" />

      {hud && (
        <GameHUD
          hud={hud}
          muted={muted}
          onToggleMute={handleToggleMute}
          onLevelUpAbility={(slot) => engineRef.current?.levelUpAbility(slot)}
          onTriggerAbility={(slot) => engineRef.current?.triggerAbilityFromUI(slot)}
          onTriggerSummoner={(key) => engineRef.current?.triggerSummonerFromUI(key)}
          onTriggerRecall={() => engineRef.current?.triggerRecallFromUI()}
          onToggleCameraLock={() => engineRef.current?.toggleCameraLock()}
          onToggleQuickCast={() => engineRef.current?.toggleQuickCast()}
          onBuyItem={(item) => engineRef.current?.buyShopItem(item)}
          onPanMinimap={(x, z) => engineRef.current?.panCameraTo(x, z)}
          onExitMatch={() => setMatchConfig(null)}
        />
      )}
    </div>
  );
}
