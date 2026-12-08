import React, { useEffect, useRef, useState } from 'react';
import { CHAMPIONS, SHOP_ITEMS } from '../game/champions';
import { AbilitySlot, ChampionId, HUDState, ShopItem } from '../game/types';
import { DevStudioCallbacks, DevStudioPanel } from './DevStudioPanel';
import {
  Camera,
  ShoppingBag,
  Volume2,
  VolumeX,
  Plus,
  X,
  LogOut,
  Zap,
  Heart,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface GameHUDProps {
  hud: HUDState;
  muted: boolean;
  onToggleMute: () => void;
  onLevelUpAbility: (slot: AbilitySlot) => void;
  onTriggerAbility: (slot: AbilitySlot) => void;
  onTriggerSummoner: (key: 'D' | 'F') => void;
  onTriggerRecall: () => void;
  onToggleCameraLock: () => void;
  onToggleQuickCast: () => void;
  onHoverAbility: (slot: AbilitySlot | 'P' | null) => void;
  onBuyItem: (item: ShopItem) => void;
  onPanMinimap: (x: number, z: number) => void;
  devActions: DevStudioCallbacks;
  onExitMatch: () => void;
}

const PORTRAIT_INITIALS: Record<ChampionId, string> = {
  iron_golem: 'GF',
  raku_turtle: 'RK',
  engineer: 'EN',
  mole: 'TP',
  mimic: 'MM',
  taiga: 'TG',
  zombie_king: 'RZ',
  desert_monk: 'MD',
  berserk: 'VK',
  martins: 'MT',
  ariana: 'AR',
};

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatRange(range: number): string {
  if (range <= 0) return 'Pessoal';
  return `${Number.isInteger(range) ? range : range.toFixed(1).replace('.', ',')}m`;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  muted,
  onToggleMute,
  onLevelUpAbility,
  onTriggerAbility,
  onTriggerSummoner,
  onTriggerRecall,
  onToggleCameraLock,
  onToggleQuickCast,
  onHoverAbility,
  onBuyItem,
  onPanMinimap,
  devActions,
  onExitMatch,
}) => {
  const [shopOpen, setShopOpen] = useState(false);
  const [tabOpen, setTabOpen] = useState(false);
  const [passivePanelOpen, setPassivePanelOpen] = useState(false);
  const [selectedAssimilatedId, setSelectedAssimilatedId] = useState<ChampionId | null>(null);
  const [hoveredTooltip, setHoveredTooltip] = useState<{
    title: string;
    desc: string;
    extra?: string;
  } | null>(null);
  const minimapRef = useRef<HTMLDivElement | null>(null);
  const minimapDragging = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyP') {
        setShopOpen((prev) => !prev);
      } else if (e.code === 'Tab') {
        e.preventDefault();
        setTabOpen(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        setTabOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const handleMinimapPointer = (clientX: number, clientY: number) => {
    if (!minimapRef.current) return;
    const rect = minimapRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const worldX = (nx - 0.5) * 92;
    const worldZ = (ny - 0.5) * 92;
    onPanMinimap(worldX, worldZ);
  };

  const p = hud.player;
  const champDef = CHAMPIONS[p.championId];
  const slots: AbilitySlot[] = ['Q', 'W', 'E', 'R'];

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {/* 0. Toupeira Blind Mode: Sentidos da Escuridão (Ecolocalização & Olfato) */}
      {hud.moleBlindMode && (
        <div className="pointer-events-none fixed inset-0 z-0">
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(15, 23, 42, 0.72) 0%, rgba(2, 4, 8, 0.96) 52%, rgba(0, 0, 0, 0.99) 100%)',
            }}
          />
          {/* Ecolocalização silhouettes (no HP or ability details!) */}
          {hud.sonarBlips.map((b) => {
            const size = Math.max(18, Math.round(b.radius * 26));
            const color =
              b.kind === 'enemy' ? '#ef4444' : b.kind === 'ally' ? '#38bdf8' : '#64748b';
            return (
              <div
                key={`sonar-${b.id}`}
                style={{
                  transform: `translate(${Math.round(b.screenX - size / 2)}px, ${Math.round(b.screenY - size / 2)}px)`,
                  width: size,
                  height: size,
                  borderColor: color,
                  opacity: Math.min(1, b.life / 0.8),
                  borderRadius: b.kind === 'obstacle' ? '6px' : '9999px',
                }}
                className="absolute top-0 left-0 border-2 bg-transparent shadow-[0_0_14px_rgba(255,255,255,0.12)]"
              />
            );
          })}

          {/* Olfato directional trails (orange = enemy, green = ally) */}
          {hud.scentMarkers.map((s) => {
            const col = s.kind === 'enemy' ? '#fb923c' : '#22c55e';
            const deg = (s.angle * 180) / Math.PI;
            return (
              <div
                key={`scent-${s.id}`}
                style={{
                  transform: `translate(${Math.round(s.screenX)}px, ${Math.round(s.screenY)}px) translate(-50%, -50%) rotate(${deg}deg)`,
                }}
                className="absolute top-0 left-0 flex items-center gap-0.5 opacity-85"
              >
                <span className="w-4 h-1.5 rounded-full" style={{ backgroundColor: col }} />
                <span
                  className="w-0 h-0 border-y-[5px] border-y-transparent border-l-[8px]"
                  style={{ borderLeftColor: col }}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* 0B. Ariana Dream Dimension: Distorção de Percepção Visual (no backdrop-filter over WebGL) */}
      {hud.arianaDreamDistorted && (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div
            className="absolute inset-0 animate-pulse"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(88, 28, 135, 0.08) 28%, rgba(126, 34, 206, 0.34) 64%, rgba(49, 10, 101, 0.72) 100%)',
            }}
          />
          <div
            className="absolute inset-[-12%] opacity-35 animate-[spin_22s_linear_infinite]"
            style={{
              background:
                'conic-gradient(from 0deg at 50% 50%, rgba(232,121,249,0.22), rgba(56,189,248,0.06), rgba(168,85,247,0.26), rgba(244,114,182,0.12), rgba(232,121,249,0.22))',
            }}
          />
          <div className="absolute inset-0 shadow-[inset_0_0_110px_rgba(192,132,252,0.55)]" />
        </div>
      )}

      {/* 1. World-Projected Overhead Healthbars */}
      {hud.screenBars.map((b) => {
        const isChamp = b.kind === 'champion';
        const isTowerOrNexus = b.kind === 'turret' || b.kind === 'nexus';
        const width = isChamp ? 104 : isTowerOrNexus ? 96 : b.kind === 'dummy' ? 84 : 52;
        const hpPct = Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100));
        const shieldPct = Math.max(0, Math.min(100 - hpPct, (b.shield / Math.max(1, b.maxHp)) * 100));
        const barColor =
          b.team === 'blue'
            ? b.id === hud.screenBars[0]?.id && isChamp
              ? '#22c55e'
              : '#38bdf8'
            : '#ef4444';

        return (
          <div
            key={b.id}
            style={{
              transform: `translate(${Math.round(b.screenX - width / 2)}px, ${Math.round(b.screenY)}px)`,
              width,
            }}
            className="absolute top-0 left-0 will-change-transform z-10"
          >
            {isChamp && (
              <div className="flex items-center justify-between text-[10px] font-semibold text-[#f0e6d2] mb-0.5 px-0.5 drop-shadow">
                <span className="truncate max-w-[78px]">{b.name}</span>
                <span className="font-mono-num text-[#fbbf24]">Nv.{b.level}</span>
              </div>
            )}

            {b.inShell ? (
              <div className="bg-[#090e14]/90 border border-[#10b981] rounded p-0.5">
                <div className="h-2 bg-[#1e293b] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#10b981]"
                    style={{
                      width: `${Math.max(0, Math.min(100, ((b.shellHp ?? 0) / Math.max(1, b.shellMaxHp ?? 1)) * 100))}%`,
                    }}
                  />
                </div>
                <div className="text-[9px] text-center font-mono-num text-[#34d399] mt-0.5">
                  CASCO {(b.shellTimer ?? 0).toFixed(1)}s
                </div>
              </div>
            ) : (
              <div className="bg-[#090e14]/90 border border-black rounded-sm p-[1px]">
                <div className={`relative ${isChamp ? 'h-2.5' : 'h-1.5'} bg-[#1a222d] overflow-hidden flex`}>
                  <div className="h-full" style={{ width: `${hpPct}%`, backgroundColor: barColor }} />
                  {shieldPct > 0 && (
                    <div className="h-full bg-[#e2e8f0]" style={{ width: `${shieldPct}%` }} />
                  )}
                </div>
                {isChamp && b.maxResource && b.maxResource > 0 && (
                  <div className="h-1 bg-[#111827] mt-[1px] overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.max(0, Math.min(100, ((b.resource ?? 0) / b.maxResource) * 100))}%`,
                        backgroundColor: b.resourceColor ?? '#38bdf8',
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {(b.airborne ||
              b.stunned ||
              b.suppressed ||
              b.sleeping ||
              b.drowsy ||
              b.markedCommand ||
              b.huntMarked ||
              (b.bleedStacks ?? 0) > 0 ||
              b.ccImmune) && (
              <div className="flex flex-wrap items-center justify-center gap-1 mt-0.5 text-[9px] font-mono-num font-bold">
                {b.suppressed && <span className="bg-[#090e14]/90 text-[#ef4444] px-1 rounded">SUPRIMIDO</span>}
                {b.sleeping && <span className="bg-[#090e14]/90 text-[#e879f9] px-1 rounded">ADORMECIDO</span>}
                {b.drowsy && !b.sleeping && (
                  <span className="bg-[#090e14]/90 text-[#c084fc] px-1 rounded">SONOLENTO</span>
                )}
                {b.stunned && !b.suppressed && (
                  <span className="bg-[#090e14]/90 text-[#fde047] px-1 rounded">ATORDOADO</span>
                )}
                {b.airborne && <span className="bg-[#090e14]/90 text-[#fbbf24] px-1 rounded">NO AR</span>}
                {b.markedCommand && <span className="bg-[#090e14]/90 text-[#38bdf8] px-1 rounded">ALVO</span>}
                {b.huntMarked && <span className="bg-[#090e14]/90 text-[#fb7185] px-1 rounded">CAÇA</span>}
                {(b.bleedStacks ?? 0) > 0 && (
                  <span className="bg-[#090e14]/90 text-[#f43f5e] px-1 rounded">
                    DANO x{b.bleedStacks}
                  </span>
                )}
                {b.ccImmune && !b.airborne && (
                  <span className="bg-[#090e14]/90 text-[#94a3b8] px-1 rounded">LIMITE CC</span>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* 2. Floating Damage / Heal / Gold Numbers */}
      {hud.floatingTexts.map((f) => (
        <div
          key={f.id}
          style={{
            transform: `translate(${Math.round(f.screenX)}px, ${Math.round(f.screenY)}px) translate(-50%, -50%) scale(${f.scale})`,
            color: f.color,
            opacity: f.opacity,
          }}
          className="absolute top-0 left-0 z-10 font-mono-num text-xs font-bold drop-shadow-[0_2px_3px_rgba(0,0,0,0.95)] whitespace-nowrap"
        >
          {f.text}
        </div>
      ))}

      {/* 3. Center Announcement Banner */}
      {hud.announcement && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-6 py-2 rounded-lg bg-[#0a1017]/95 border border-[#c89b3c]/45 text-[#f0e6d2] font-display text-base font-bold tracking-wide shadow-lg">
          {hud.announcement}
        </div>
      )}

      {/* 3B. Top-Left Dev Studio Calibration Panel */}
      {hud.isTrainingMode && <DevStudioPanel hud={hud} actions={devActions} />}

      {/* 4. Top-Right Scoreboard & Utility Bar */}
      <div className="pointer-events-auto absolute top-3 right-3 z-20 flex items-center gap-2 bg-[#0a1017]/92 border border-[#c89b3c]/30 rounded-lg px-3.5 py-2 text-xs">
        <div className="flex items-center gap-3 font-mono-num pr-3 border-r border-white/10">
          <span className="text-[#38bdf8] font-bold">{hud.blueKills}</span>
          <span className="text-[#64748b]">vs</span>
          <span className="text-[#ef4444] font-bold">{hud.redKills}</span>
          <span className="text-[#64748b]" aria-hidden="true">·</span>
          <span className="text-[#cbd5e1]">{p.kills}/{p.deaths} K/D</span>
          <span className="text-[#64748b]" aria-hidden="true">·</span>
          <span className="text-[#cbd5e1]">{p.cs} CS</span>
          <span className="text-[#64748b]" aria-hidden="true">·</span>
          <span className="text-[#f0e6d2]">{formatTime(hud.matchTime)}</span>
        </div>

        <button
          type="button"
          onClick={onToggleCameraLock}
          title="Alternar trava de câmera (Y)"
          className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
            hud.cameraLocked ? 'bg-[#c89b3c]/25 text-[#f0e6d2]' : 'text-[#94a3b8] hover:text-white'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          <span>{hud.cameraLocked ? 'Travada (Y)' : 'Livre (Y)'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleQuickCast}
          title={
            hud.quickCast
              ? 'Conjuração Rápida c/ Indicador: segure Q/W/E/R para ver direção e alcance e solte para conjurar'
              : 'Indicador Normal: pressione Q/W/E/R para mirar e clique com o esquerdo para conjurar'
          }
          className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
            hud.quickCast ? 'bg-[#0ac8b9]/20 text-[#2dd4bf]' : 'text-[#94a3b8] hover:text-white'
          }`}
        >
          {hud.quickCast ? 'Conj. Rápida' : 'Indicador'}
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? 'Ativar som' : 'Silenciar'}
          className="p-1.5 rounded text-[#cbd5e1] hover:text-white cursor-pointer"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={onExitMatch}
          title="Sair para Seleção de Campeões"
          className="p-1.5 rounded text-[#94a3b8] hover:text-[#ef4444] cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 5. Channel / Death / Aim Status */}
      {(p.recallTimer > 0 || !p.alive || hud.aimingSlot) && (
        <div className="absolute bottom-40 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5">
          {!p.alive && (
            <div className="px-4 py-1.5 rounded bg-[#0a1017]/95 border border-[#ef4444]/50 text-xs font-mono-num text-[#fca5a5]">
              Renascendo em {p.respawnTimer.toFixed(1)}s
            </div>
          )}
          {p.recallTimer > 0 && (
            <div className="w-56 bg-[#0a1017]/95 border border-[#38bdf8]/50 rounded p-2">
              <div className="flex justify-between text-[11px] font-mono-num text-[#38bdf8] mb-1">
                <span>Retornando à Base</span>
                <span>{p.recallTimer.toFixed(1)}s</span>
              </div>
              <div className="h-1.5 bg-[#1e293b] rounded overflow-hidden">
                <div
                  className="h-full bg-[#38bdf8]"
                  style={{ width: `${((4.5 - p.recallTimer) / 4.5) * 100}%` }}
                />
              </div>
            </div>
          )}
          {hud.aimingSlot && (
            <div className="px-3.5 py-1 rounded bg-[#0a1017]/95 border border-[#38bdf8]/50 text-xs text-[#e2e8f0]">
              {hud.aimingSlot === 'ATTACK_MOVE'
                ? 'Ataque-Movimento: Clique esquerdo para avançar atacando (Direito cancela)'
                : hud.quickCast
                ? `Mirando ${hud.aimingSlot} (${formatRange(p.activeAbilities[hud.aimingSlot].range)}): Solte para conjurar (Direito cancela)`
                : `Mirando ${hud.aimingSlot} (${formatRange(p.activeAbilities[hud.aimingSlot].range)}): Clique esquerdo para conjurar (Direito cancela)`}
            </div>
          )}
        </div>
      )}

      {/* 6. Active Buffs & Champion Mechanic Badges */}
      {(p.buffs.length > 0 ||
        p.championId === 'raku_turtle' ||
        p.championId === 'taiga' ||
        p.championId === 'zombie_king' ||
        p.championId === 'desert_monk' ||
        p.championId === 'martins' ||
        p.assimilatedPassives.length > 0) && (
        <div className="absolute bottom-36 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2">
          {p.championId === 'raku_turtle' && (
            <div className="px-2.5 py-1 rounded bg-[#0a1017]/95 border border-[#2dd4bf]/40 text-[11px] font-mono-num text-[#2dd4bf]">
              Shurikens: {p.rakuQCharges}/3
            </div>
          )}
          {p.championId === 'taiga' && (
            <div className="px-2.5 py-1 rounded bg-[#0a1017]/95 border border-[#fb7185]/40 text-[11px] font-mono-num text-[#fb7185]">
              {p.taigaTigerForm ? 'Forma: Tigresa' : `Essência ${Math.round(p.taigaEssence)}%`}
            </div>
          )}
          {p.championId === 'zombie_king' && (
            <div className="px-2.5 py-1 rounded bg-[#0a1017]/95 border border-[#84cc16]/40 text-[11px] font-mono-num text-[#a3e635]">
              Arma: {p.zombieWeapon === 'sword' ? 'Espada' : p.zombieWeapon === 'trident' ? 'Tridente' : 'Lança'}
            </div>
          )}
          {p.championId === 'desert_monk' && (
            <div className="px-2.5 py-1 rounded bg-[#0a1017]/95 border border-[#fde047]/40 text-[11px] font-mono-num text-[#fde047]">
              Defesa Areia: {p.monkSandCharges}/2
            </div>
          )}
          {p.championId === 'martins' && (
            <div className="px-2.5 py-1 rounded bg-[#0a1017]/95 border border-[#facc15]/40 text-[11px] font-mono-num text-[#facc15]">
              Cadência: {p.martinsCadence}/5
            </div>
          )}
          {p.assimilatedPassives.length > 0 && (
            <button
              type="button"
              onClick={() => setPassivePanelOpen(true)}
              className="pointer-events-auto px-2.5 py-1 rounded bg-[#0a1017]/95 border border-[#c084fc]/40 hover:border-[#e879f9] text-[11px] font-mono-num text-[#e879f9] cursor-pointer"
              title="Clique para ver detalhes das passivas assimiladas"
            >
              Passivas ({p.assimilatedPassives.length}/5):{' '}
              {p.assimilatedPassives.map((id) => CHAMPIONS[id].passive.name).join(', ')}
            </button>
          )}
          {p.buffs.map((bf) => (
            <div
              key={bf.label}
              className="px-2.5 py-1 rounded bg-[#0a1017]/95 border border-white/15 text-[11px] font-mono-num flex items-center gap-1.5"
            >
              <span className="font-semibold" style={{ color: bf.color }}>
                {bf.label}
              </span>
              <span className="text-[#cbd5e1]">{bf.remaining.toFixed(1)}s</span>
            </div>
          ))}
        </div>
      )}

      {/* 7. Bottom-Center LoL Ability & Stats Dock */}
      <div className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-end gap-2 max-w-[96vw]">
        {passivePanelOpen && (
          <div className="pointer-events-auto absolute bottom-full mb-3 left-1/2 -translate-x-1/2 w-88 max-w-[92vw] p-3.5 rounded-lg bg-[#0a1017]/98 border border-[#c084fc]/55 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <div className="text-sm font-semibold text-[#f0e6d2]">
                    Passiva — {champDef.passive.name}
                  </div>
                  <span className="text-[10px] font-mono-num text-[#c89b3c]">
                    Alcance: {formatRange(p.passiveRange)}
                  </span>
                </div>
                <p className="text-xs text-[#cbd5e1] leading-relaxed mt-1">
                  {champDef.passive.fullDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPassivePanelOpen(false)}
                className="p-1 rounded text-[#94a3b8] hover:text-white cursor-pointer shrink-0"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {p.championId === 'mimic' && (
              <div className="mt-3 pt-2.5 border-t border-white/10">
                <div className="text-[11px] font-semibold text-[#e879f9] mb-1.5">
                  Passivas Assimiladas ({p.assimilatedPassives.length}/5)
                </div>
                {p.assimilatedPassives.length === 0 ? (
                  <div className="text-[11px] text-[#94a3b8]">
                    Nenhuma passiva assimilada ainda. Fique 3s perto de outro campeão.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {p.assimilatedPassives.map((cid) => {
                      const src = CHAMPIONS[cid];
                      const isExpanded = selectedAssimilatedId === cid;
                      return (
                        <div
                          key={cid}
                          className="rounded border border-white/10 bg-[#111924] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedAssimilatedId(isExpanded ? null : cid)
                            }
                            className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left text-xs hover:bg-white/5 cursor-pointer"
                          >
                            <span className="font-semibold text-[#f0e6d2] truncate">
                              {src.passive.name}
                            </span>
                            <span className="flex items-center gap-1 text-[10px] text-[#94a3b8] shrink-0">
                              <span>{src.name}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5 text-[#c084fc]" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-[#94a3b8]" />
                              )}
                            </span>
                          </button>
                          {isExpanded && (
                            <div className="px-2.5 pb-2 pt-1.5 border-t border-white/10 text-[11px] text-[#cbd5e1] leading-relaxed bg-[#0c131d]">
                              <div className="text-[10px] font-mono-num text-[#c89b3c] mb-1">
                                Alcance: {formatRange(src.passive.range)}
                              </div>
                              {src.passive.fullDesc}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!passivePanelOpen && hoveredTooltip && (
          <div className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 w-80 p-3.5 rounded-lg bg-[#0a1017]/98 border border-[#c89b3c]/40 shadow-2xl pointer-events-none">
            <div className="text-sm font-semibold text-[#f0e6d2]">{hoveredTooltip.title}</div>
            <p className="text-xs text-[#cbd5e1] leading-relaxed mt-1">{hoveredTooltip.desc}</p>
            {hoveredTooltip.extra && (
              <div className="text-[11px] font-mono-num text-[#c89b3c] mt-2 pt-1.5 border-t border-white/10">
                {hoveredTooltip.extra}
              </div>
            )}
          </div>
        )}

        {/* Champion Stats & Portrait Panel */}
        <div className="hidden md:flex items-center gap-3 bg-[#0a1017]/94 border border-[#c89b3c]/35 rounded-lg px-3.5 py-2.5">
          <div className="relative w-12 h-12 rounded-lg bg-[#111924] border border-[#c89b3c]/50 flex flex-col items-center justify-center shrink-0">
            <span className="font-display text-lg font-bold text-[#c89b3c]">
              {PORTRAIT_INITIALS[p.championId]}
            </span>
            <span className="absolute -bottom-1.5 -right-1.5 w-5 h-5 rounded bg-[#090e14] border border-[#c89b3c] text-[10px] font-mono-num font-bold flex items-center justify-center text-[#f0e6d2]">
              {p.level}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono-num text-[#94a3b8]">
            <div>AD <span className="text-[#f0e6d2]">{p.ad}</span></div>
            <div>ARM <span className="text-[#f0e6d2]">{p.armor}</span></div>
            <div>VEL <span className="text-[#f0e6d2]">{p.moveSpeed.toFixed(1)}</span></div>
            <div>VA <span className="text-[#f0e6d2]">{p.attackSpeed.toFixed(2)}</span></div>
          </div>
        </div>

        {/* Main Ability Bar + HP/Resource */}
        <div className="bg-[#0a1017]/94 border border-[#c89b3c]/40 rounded-lg px-3.5 py-2.5 flex flex-col gap-2">
          <div className="flex items-end gap-2">
            {/* Passive Icon (clickable to inspect assimilated passives) */}
            <button
              type="button"
              onClick={() => {
                setPassivePanelOpen((prev) => !prev);
                setHoveredTooltip(null);
              }}
              onMouseEnter={() => {
                onHoverAbility('P');
                if (passivePanelOpen) return;
                const rangeInfo = `Alcance: ${formatRange(p.passiveRange)}`;
                const assimilatedNames =
                  p.championId === 'mimic' && p.assimilatedPassives.length > 0
                    ? `${rangeInfo} · Assimiladas (${p.assimilatedPassives.length}/5): ${p.assimilatedPassives
                        .map((id) => CHAMPIONS[id].passive.name)
                        .join(', ')} · Clique em P para detalhes`
                    : p.championId === 'mimic'
                    ? `${rangeInfo} · Clique em P para ver passivas assimiladas (0/5)`
                    : rangeInfo;
                setHoveredTooltip({
                  title: `Passiva — ${champDef.passive.name}`,
                  desc: champDef.passive.fullDesc,
                  extra: assimilatedNames,
                });
              }}
              onMouseLeave={() => {
                onHoverAbility(null);
                setHoveredTooltip(null);
              }}
              className={`relative w-10 h-10 rounded border flex flex-col items-center justify-center shrink-0 cursor-pointer ${
                passivePanelOpen
                  ? 'border-[#c084fc] bg-[#1e1430]'
                  : 'border-white/20 bg-[#111924] hover:border-[#c89b3c]/70'
              }`}
            >
              <span className="text-[10px] font-mono-num font-bold" style={{ color: champDef.passive.color }}>
                P
              </span>
              {p.championId === 'mimic' && p.assimilatedPassives.length > 0 && (
                <span className="absolute -top-1 -right-1 px-1 min-w-[14px] h-3.5 rounded-full bg-[#9333ea] text-[9px] font-mono-num font-bold text-white flex items-center justify-center">
                  {p.assimilatedPassives.length}
                </span>
              )}
              {p.passiveCooldown > 0 && (
                <div className="absolute inset-0 bg-black/75 flex items-center justify-center text-[10px] font-mono-num text-white">
                  {Math.ceil(p.passiveCooldown)}
                </div>
              )}
            </button>

            {/* Q, W, E, R */}
            {slots.map((slot) => {
              const ab = p.activeAbilities[slot];
              const rank = p.abilityRanks[slot];
              const cd = p.cooldowns[slot];
              const cost = ab.cost;
              const canLevel =
                p.skillPoints > 0 &&
                rank < (slot === 'R' ? 3 : 5) &&
                (slot !== 'R' || p.level >= 6);
              const wDisabled =
                slot === 'W' && p.championId === 'raku_turtle' && !p.hasStuckShuriken;
              const recastReady = !!ab.recastLabel;
              const rangeText = formatRange(ab.range);

              return (
                <div key={slot} className="relative flex flex-col items-center">
                  {canLevel && (
                    <button
                      type="button"
                      onClick={() => onLevelUpAbility(slot)}
                      title={`Subir nível de ${slot} (Ctrl+${slot})`}
                      className="mb-1 w-7 h-5 rounded bg-[#c89b3c] hover:bg-[#e5b84b] text-[#090e14] flex items-center justify-center cursor-pointer shadow"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[3]" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onTriggerAbility(slot)}
                    onMouseEnter={() => {
                      onHoverAbility(slot);
                      setHoveredTooltip({
                        title: `${slot} — ${ab.name} (Nível ${rank})`,
                        desc: ab.desc,
                        extra: ab.isPassiveOnly
                          ? `Passiva Permanente · Alcance: ${rangeText}${ab.aoeRadius ? ` · Olfato: ${formatRange(ab.aoeRadius)}` : ''}`
                          : `Recarga: ${ab.maxCooldown.toFixed(1)}s · Custo: ${cost} ${champDef.resourceName} · Alcance: ${rangeText}`,
                      });
                    }}
                    onMouseLeave={() => {
                      onHoverAbility(null);
                      setHoveredTooltip(null);
                    }}
                    className={`relative w-12 h-12 rounded border transition-transform active:scale-95 flex flex-col items-center justify-center overflow-hidden cursor-pointer ${
                      rank === 0 || wDisabled
                        ? 'border-white/10 bg-[#0d131c] opacity-55'
                        : recastReady
                        ? 'border-[#f43f5e] bg-[#2a0f18]'
                        : 'border-[#c89b3c]/50 bg-[#131d2b] hover:border-[#f0e6d2]'
                    }`}
                  >
                    <span className="font-mono-num text-xs font-bold" style={{ color: ab.color }}>
                      {ab.recastLabel ?? slot}
                    </span>
                    <span className="text-[9px] text-[#94a3b8] truncate max-w-[42px]">
                      {ab.isPassiveOnly ? 'PASS' : cost > 0 ? cost : ''}
                    </span>

                    {ab.charges !== undefined && ab.maxCharges !== undefined && (
                      <span className="absolute top-0.5 right-1 text-[9px] font-mono-num font-bold text-[#2dd4bf]">
                        {ab.charges}
                      </span>
                    )}

                    {cd > 0 && !recastReady && (
                      <div className="absolute inset-0 bg-black/78 flex items-center justify-center font-mono-num text-xs font-bold text-[#f0e6d2]">
                        {cd >= 10 ? Math.ceil(cd) : cd.toFixed(1)}
                      </div>
                    )}
                  </button>

                  {/* Rank pips */}
                  <div className="flex gap-0.5 mt-1">
                    {Array.from({ length: slot === 'R' ? 3 : 5 }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`w-1.5 h-1 rounded-xs ${
                          idx < rank ? 'bg-[#c89b3c]' : 'bg-white/15'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Summoner Spells D (Curar), F (Flash), B (Recall) */}
            <div className="flex items-center gap-1.5 pl-2 border-l border-white/10 self-center">
              <button
                type="button"
                onClick={() => onTriggerSummoner('D')}
                onMouseEnter={() =>
                  setHoveredTooltip({
                    title: 'D — Curar',
                    desc: 'Restaura Vida instantaneamente ao campeão.',
                    extra: 'Recarga: 55s',
                  })
                }
                onMouseLeave={() => setHoveredTooltip(null)}
                className="relative w-9 h-9 rounded border border-[#22c55e]/45 bg-[#10241b] flex flex-col items-center justify-center cursor-pointer"
              >
                <Heart className="w-3.5 h-3.5 text-[#22c55e]" />
                <span className="text-[9px] font-mono-num text-[#cbd5e1]">D</span>
                {p.summonerCooldowns.D > 0 && (
                  <div className="absolute inset-0 bg-black/75 flex items-center justify-center text-[10px] font-mono-num text-white">
                    {Math.ceil(p.summonerCooldowns.D)}
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => onTriggerSummoner('F')}
                onMouseEnter={() =>
                  setHoveredTooltip({
                    title: 'F — Flash',
                    desc: 'Teleporta uma curta distância na direção do cursor.',
                    extra: 'Recarga: 85s',
                  })
                }
                onMouseLeave={() => setHoveredTooltip(null)}
                className="relative w-9 h-9 rounded border border-[#fbbf24]/45 bg-[#241d0f] flex flex-col items-center justify-center cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-[#fbbf24]" />
                <span className="text-[9px] font-mono-num text-[#cbd5e1]">F</span>
                {p.summonerCooldowns.F > 0 && (
                  <div className="absolute inset-0 bg-black/75 flex items-center justify-center text-[10px] font-mono-num text-white">
                    {Math.ceil(p.summonerCooldowns.F)}
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={onTriggerRecall}
                title="Retornar à Base (B)"
                className="w-9 h-9 rounded border border-[#38bdf8]/40 bg-[#0f1d2b] flex flex-col items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span className="text-[9px] font-mono-num text-[#cbd5e1]">B</span>
              </button>
            </div>
          </div>

          {/* HP + Shield + Resource Bars */}
          <div className="flex flex-col gap-1">
            <div className="relative h-4 bg-[#141c24] rounded-sm overflow-hidden border border-white/10 flex">
              <div
                className="h-full bg-[#16a34a]"
                style={{ width: `${Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100))}%` }}
              />
              {p.shield > 0 && (
                <div
                  className="h-full bg-[#e2e8f0]"
                  style={{
                    width: `${Math.max(0, Math.min(100 - (p.hp / p.maxHp) * 100, (p.shield / p.maxHp) * 100))}%`,
                  }}
                />
              )}
              <span className="absolute inset-0 flex items-center justify-center text-[11px] font-mono-num font-bold text-white drop-shadow">
                {Math.ceil(p.hp)} / {p.maxHp}
                {p.shield > 0 ? ` (+${Math.round(p.shield)})` : ''}
              </span>
            </div>

            <div className="relative h-3 bg-[#141c24] rounded-sm overflow-hidden border border-white/10">
              <div
                className="h-full"
                style={{
                  width: `${Math.max(0, Math.min(100, (p.resource / Math.max(1, p.maxResource)) * 100))}%`,
                  backgroundColor: p.resourceColor,
                }}
              />
              <span className="absolute inset-0 flex items-center justify-center text-[10px] font-mono-num font-semibold text-white drop-shadow">
                {Math.floor(p.resource)} / {p.maxResource} {p.resourceName}
              </span>
            </div>
          </div>
        </div>

        {/* Inventory & Gold / Shop Panel */}
        <div className="hidden sm:flex flex-col justify-between bg-[#0a1017]/94 border border-[#c89b3c]/35 rounded-lg p-2.5 gap-2">
          <div className="grid grid-cols-3 gap-1">
            {Array.from({ length: 6 }).map((_, idx) => {
              const item = p.items[idx];
              return (
                <div
                  key={idx}
                  onMouseEnter={() =>
                    item &&
                    setHoveredTooltip({
                      title: item.name,
                      desc: item.description,
                    })
                  }
                  onMouseLeave={() => setHoveredTooltip(null)}
                  className="w-8 h-8 rounded bg-[#111924] border border-white/15 flex items-center justify-center text-[10px] font-bold"
                  style={{ color: item ? item.color : '#475569' }}
                >
                  {item ? item.name.slice(0, 2).toUpperCase() : ''}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShopOpen((prev) => !prev)}
            className="w-full px-2.5 py-1.5 rounded bg-[#c89b3c]/20 hover:bg-[#c89b3c]/35 border border-[#c89b3c]/50 text-[#fbbf24] font-mono-num text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{p.gold}g (P)</span>
          </button>
        </div>
      </div>

      {/* 8. Interactive Bottom-Right Minimap */}
      <div
        ref={minimapRef}
        onMouseDown={(e) => {
          if (e.button === 0) {
            minimapDragging.current = true;
            handleMinimapPointer(e.clientX, e.clientY);
          }
        }}
        onMouseMove={(e) => {
          if (minimapDragging.current) handleMinimapPointer(e.clientX, e.clientY);
        }}
        onMouseUp={() => {
          minimapDragging.current = false;
        }}
        onMouseLeave={() => {
          minimapDragging.current = false;
        }}
        title="Clique ou arraste no minimapa para mover a câmera"
        className="pointer-events-auto hidden md:block absolute bottom-3 right-3 z-20 w-40 h-40 rounded-lg bg-[#0d161f]/95 border border-[#c89b3c]/45 overflow-hidden cursor-crosshair shadow-xl"
      >
        <svg viewBox="0 0 100 100" className="w-full h-full">
          <rect width="100" height="100" fill={hud.moleBlindMode ? '#05070a' : '#13221a'} />
          <line x1="0" y1="0" x2="100" y2="100" stroke="#184359" strokeWidth="11" opacity={hud.moleBlindMode ? 0.35 : 1} />
          <line x1="12" y1="88" x2="88" y2="12" stroke="#334155" strokeWidth="10" opacity={hud.moleBlindMode ? 0.4 : 1} />
          {hud.minimapEntities.map((e) => {
            if (!Number.isFinite(e.x) || !Number.isFinite(e.z)) return null;
            const mx = ((e.x / 92) + 0.5) * 100;
            const mz = ((e.z / 92) + 0.5) * 100;
            const fill =
              e.kind === 'shuriken'
                ? '#2dd4bf'
                : e.team === 'blue'
                ? '#38bdf8'
                : '#ef4444';
            const r = e.kind === 'champion' ? 3.8 : e.kind === 'nexus' ? 4.2 : e.kind === 'turret' ? 2.6 : 1.4;
            return (
              <circle
                key={e.id}
                cx={mx}
                cy={mz}
                r={r}
                fill={fill}
                stroke={e.isPlayer ? '#fbbf24' : 'none'}
                strokeWidth={e.isPlayer ? 1.4 : 0}
              />
            );
          })}
          {Number.isFinite(hud.cameraTarget.x) && Number.isFinite(hud.cameraTarget.z) && (
            <rect
              x={((hud.cameraTarget.x / 92) + 0.5) * 100 - 14}
              y={((hud.cameraTarget.z / 92) + 0.5) * 100 - 11}
              width="28"
              height="22"
              fill="none"
              stroke="#f0e6d2"
              strokeWidth="1"
              opacity="0.75"
            />
          )}
        </svg>
      </div>

      {/* 9. Item Shop Modal (P) */}
      {shopOpen && (
        <div className="pointer-events-auto fixed inset-0 bg-black/65 flex items-center justify-center p-4 z-30">
          <div className="w-full max-w-2xl bg-[#0c131d] border border-[#c89b3c]/50 rounded-xl p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div>
                <h3 className="font-display text-lg font-bold text-[#f0e6d2]">Loja de Itens</h3>
                <div className="text-xs text-[#94a3b8]">
                  Ouro disponível: <span className="font-mono-num text-[#fbbf24] font-bold">{p.gold}g</span> · Espaços: {p.items.length}/6
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShopOpen(false)}
                className="p-1.5 rounded text-[#94a3b8] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 max-h-[60vh] overflow-y-auto pr-1">
              {SHOP_ITEMS.map((item) => {
                const canAfford = p.gold >= item.cost && p.items.length < 6;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onBuyItem(item)}
                    className={`text-left p-3.5 rounded-lg border transition-colors flex items-start justify-between gap-3 ${
                      canAfford
                        ? 'bg-[#121c29] border-white/15 hover:border-[#c89b3c] cursor-pointer'
                        : 'bg-[#0e151f] border-white/5 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#f0e6d2]">{item.name}</div>
                      <div className="text-xs text-[#94a3b8] mt-1">{item.description}</div>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-[#fbbf24] shrink-0">
                      {item.cost}g
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 10. Tab Scoreboard Overlay */}
      {tabOpen && (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-20">
          <div className="w-full max-w-xl bg-[#0a1017]/95 border border-[#c89b3c]/45 rounded-xl p-5 shadow-2xl">
            <h3 className="font-display text-base font-bold text-[#c89b3c] mb-3">
              Placar da Partida
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="p-3 rounded-lg bg-[#102030] border border-[#38bdf8]/30 flex items-center justify-between">
                <div>
                  <span className="font-semibold text-[#38bdf8]">Equipe Azul (Você)</span>
                  <span className="text-[#94a3b8] ml-2">{p.name} · Nv.{p.level}</span>
                </div>
                <div className="font-mono-num text-[#f0e6d2]">
                  {p.kills} / {p.deaths} · {p.cs} CS · {p.items.length} Itens
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#241317] border border-[#ef4444]/30 flex items-center justify-between">
                {hud.enemy ? (
                  <>
                    <div>
                      <span className="font-semibold text-[#ef4444]">Equipe Vermelha (IA)</span>
                      <span className="text-[#94a3b8] ml-2">{hud.enemy.name} · Nv.{hud.enemy.level}</span>
                    </div>
                    <div className="font-mono-num text-[#f0e6d2]">
                      {hud.enemy.kills} / {hud.enemy.deaths} · {hud.enemy.cs} CS · {hud.enemy.items.length} Itens
                    </div>
                  </>
                ) : (
                  <div className="text-[#94a3b8]">
                    Modo Treino: Nenhum oponente em combate ativo (todos os campeões parados fora da lane).
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 11. Victory / Defeat Overlay */}
      {hud.gameOver && (
        <div className="pointer-events-auto fixed inset-0 bg-black/75 flex items-center justify-center p-6 z-40">
          <div className="w-full max-w-md bg-[#0c131d] border border-[#c89b3c] rounded-xl p-7 text-center shadow-2xl">
            <div
              className={`font-display text-4xl font-bold tracking-wider ${
                hud.winner === 'blue' ? 'text-[#38bdf8]' : 'text-[#ef4444]'
              }`}
            >
              {hud.winner === 'blue' ? 'VITÓRIA!' : 'DERROTA'}
            </div>
            <p className="text-sm text-[#cbd5e1] mt-2">
              {hud.winner === 'blue'
                ? 'O Nexus inimigo foi destruído.'
                : 'Seu Nexus foi destruído.'}
            </p>
            <div className="mt-5 p-4 rounded-lg bg-[#121c29] border border-white/10 grid grid-cols-3 gap-2 text-xs font-mono-num">
              <div>
                <div className="text-[#94a3b8]">K / D</div>
                <div className="text-base font-bold text-[#f0e6d2] mt-0.5">
                  {p.kills} / {p.deaths}
                </div>
              </div>
              <div>
                <div className="text-[#94a3b8]">Tropas</div>
                <div className="text-base font-bold text-[#f0e6d2] mt-0.5">{p.cs}</div>
              </div>
              <div>
                <div className="text-[#94a3b8]">Tempo</div>
                <div className="text-base font-bold text-[#f0e6d2] mt-0.5">
                  {formatTime(hud.matchTime)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onExitMatch}
              className="mt-6 w-full py-3 rounded-lg bg-[#c89b3c] hover:bg-[#dfb34e] text-[#090e14] font-semibold text-sm cursor-pointer transition-colors"
            >
              Voltar à Seleção de Campeões
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
