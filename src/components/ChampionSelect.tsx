import React, { useState } from 'react';
import { CHAMPIONS, TAIGA_TIGER_ABILITIES, ZOMBIE_KING_W_BY_WEAPON } from '../game/champions';
import { AbilitySlot, ChampionId, GameMode } from '../game/types';
import { Shield, Sword, Zap, Crosshair, Play } from 'lucide-react';

interface ChampionSelectProps {
  onStartMatch: (championId: ChampionId, mode: GameMode) => void;
}

const ALL_CHAMPION_IDS: ChampionId[] = [
  'iron_golem',
  'raku_turtle',
  'engineer',
  'mole',
  'mimic',
  'taiga',
  'zombie_king',
  'desert_monk',
  'berserk',
  'martins',
  'ariana',
];

function ChampionEmblem({ id, size = 'md' }: { id: ChampionId; size?: 'sm' | 'md' }) {
  const cls = size === 'sm' ? 'w-11 h-11 shrink-0' : 'w-14 h-14 shrink-0';
  const def = CHAMPIONS[id];
  const initials: Record<ChampionId, string> = {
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

  if (id === 'iron_golem') {
    return (
      <svg viewBox="0 0 80 80" className={cls} aria-hidden="true">
        <polygon points="40,6 68,22 64,58 40,74 16,58 12,22" fill="#334155" stroke="#d97706" strokeWidth="3" />
        <rect x="24" y="28" width="32" height="9" rx="2" fill="#0f172a" />
        <rect x="28" y="30" width="24" height="5" rx="1" fill="#f59e0b" />
        <circle cx="40" cy="52" r="8" fill="#0f172a" stroke="#d97706" strokeWidth="2" />
        <circle cx="40" cy="52" r="4" fill="#fb923c" />
      </svg>
    );
  }
  if (id === 'raku_turtle') {
    return (
      <svg viewBox="0 0 80 80" className={cls} aria-hidden="true">
        <circle cx="40" cy="40" r="32" fill="#064e3b" stroke="#2dd4bf" strokeWidth="3" />
        <path d="M40 14 L46 34 L66 40 L46 46 L40 66 L34 46 L14 40 L34 34 Z" fill="#e2e8f0" stroke="#0f172a" strokeWidth="2" />
        <circle cx="40" cy="40" r="5" fill="#0f172a" stroke="#2dd4bf" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 80 80" className={cls} aria-hidden="true">
      <polygon
        points="40,7 70,24 70,56 40,73 10,56 10,24"
        fill="#131d2b"
        stroke={def.accentColor}
        strokeWidth="3"
      />
      <circle cx="40" cy="40" r="21" fill="none" stroke={def.resourceColor} strokeWidth="1.5" opacity="0.65" />
      <text
        x="40"
        y="46"
        textAnchor="middle"
        fill="#f0e6d2"
        fontSize="20"
        fontWeight="700"
        fontFamily="Cinzel, serif"
      >
        {initials[id]}
      </text>
    </svg>
  );
}

function formatRange(range: number): string {
  if (range <= 0) return 'Pessoal';
  return `${Number.isInteger(range) ? range : range.toFixed(1).replace('.', ',')}m`;
}

export const ChampionSelect: React.FC<ChampionSelectProps> = ({ onStartMatch }) => {
  const [selectedChamp, setSelectedChamp] = useState<ChampionId>('iron_golem');
  const [selectedMode, setSelectedMode] = useState<GameMode>('lane_1v1');
  const [taigaPreviewForm, setTaigaPreviewForm] = useState<'human' | 'tiger'>('human');

  const champ = CHAMPIONS[selectedChamp];
  const slots: AbilitySlot[] = ['Q', 'W', 'E', 'R'];

  return (
    <div className="w-full h-full bg-[#090e14] text-[#f0e6d2] flex flex-col justify-between overflow-y-auto px-5 py-5 md:px-8 md:py-6">
      {/* Top Bar */}
      <header className="max-w-7xl w-full mx-auto flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#c89b3c]/20">
        <div className="flex items-baseline gap-4">
          <h1 className="font-display text-2xl md:text-3xl font-bold tracking-wide text-[#f0e6d2] whitespace-nowrap">
            Arena MOBA 3D
          </h1>
          <span className="text-xs text-[#94a3b8] hidden sm:inline">
            {ALL_CHAMPION_IDS.length} Campeões · Combate tático estilo League of Legends
          </span>
        </div>

        {/* Mode Segmented Control */}
        <div className="flex items-center gap-1 p-1 bg-[#111924] border border-white/10 rounded-lg">
          <button
            type="button"
            onClick={() => setSelectedMode('lane_1v1')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedMode === 'lane_1v1'
                ? 'bg-[#c89b3c] text-[#090e14]'
                : 'text-[#94a3b8] hover:text-[#f0e6d2]'
            }`}
          >
            Duelo na Rota 1v1
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedMode('training');
              onStartMatch(selectedChamp, 'training');
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedMode === 'training'
                ? 'bg-[#c89b3c] text-[#090e14]'
                : 'text-[#94a3b8] hover:text-[#f0e6d2]'
            }`}
          >
            Espaço de Dev
          </button>
        </div>
      </header>

      {/* Main Champion Grid + Detailed Kit */}
      <main className="max-w-7xl w-full mx-auto my-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch flex-1 min-h-0">
        {/* Left Column: 10 Champion Roster */}
        <section className="lg:col-span-5 flex flex-col gap-3 min-h-0">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#c89b3c] tracking-wide">
              Escolha seu Campeão ({ALL_CHAMPION_IDS.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5 overflow-y-auto pr-1 max-h-[54vh] lg:max-h-[58vh]">
            {ALL_CHAMPION_IDS.map((id) => {
              const c = CHAMPIONS[id];
              const active = selectedChamp === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSelectedChamp(id);
                    setTaigaPreviewForm('human');
                  }}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex items-center gap-3.5 ${
                    active
                      ? 'bg-[#121c29] border-[#c89b3c] shadow-lg shadow-black/40'
                      : 'bg-[#0e151f] border-white/10 hover:border-white/25'
                  }`}
                >
                  <ChampionEmblem id={id} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-display text-base font-bold text-[#f0e6d2] truncate">
                        {c.name}
                      </div>
                      <span className="text-[10px] font-mono-num text-[#94a3b8] shrink-0">
                        HP {c.baseStats.hp}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#94a3b8] truncate">
                      {c.role} · {c.title}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Controls Summary */}
          <div className="p-3.5 rounded-xl bg-[#0e151f] border border-white/10 mt-auto">
            <div className="text-xs font-semibold text-[#c89b3c] mb-1.5">
              Controles Idênticos ao League of Legends
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[#cbd5e1]">
              <div><span className="font-mono-num text-[#f0e6d2]">Botão Direito</span> · Mover / Atacar</div>
              <div><span className="font-mono-num text-[#f0e6d2]">Q / W / E / R</span> · Habilidades</div>
              <div><span className="font-mono-num text-[#f0e6d2]">A + Clique</span> · Ataque-Movimento</div>
              <div><span className="font-mono-num text-[#f0e6d2]">Ctrl + Q/W/E/R</span> · Subir Nível</div>
              <div><span className="font-mono-num text-[#f0e6d2]">D / F</span> · Curar / Flash</div>
              <div><span className="font-mono-num text-[#f0e6d2]">B / P / Y</span> · Retorno / Loja / Câmera</div>
            </div>
          </div>
        </section>

        {/* Right Column: Selected Champion Abilities */}
        <section className="lg:col-span-7 bg-[#0e151f] border border-white/10 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3.5 border-b border-white/10">
              <div className="flex items-center gap-3.5">
                <ChampionEmblem id={selectedChamp} />
                <div>
                  <div className="text-xs text-[#94a3b8]">{champ.role} · {champ.title}</div>
                  <h2 className="font-display text-2xl font-bold text-[#f0e6d2] mt-0.5">
                    {champ.name}
                  </h2>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono-num text-[#cbd5e1]">
                <span className="inline-flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#38bdf8]" /> {champ.baseStats.armor} Arm.
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Sword className="w-3.5 h-3.5 text-[#f59e0b]" /> {champ.baseStats.ad} AD
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#22c55e]" /> {champ.baseStats.moveSpeed.toFixed(1)} Vel.
                </span>
              </div>
            </div>

            {selectedChamp === 'taiga' && (
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTaigaPreviewForm('human')}
                  className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                    taigaPreviewForm === 'human'
                      ? 'bg-[#e11d48] text-white'
                      : 'bg-[#131d2b] text-[#94a3b8] border border-white/10'
                  }`}
                >
                  Forma Paladina
                </button>
                <button
                  type="button"
                  onClick={() => setTaigaPreviewForm('tiger')}
                  className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                    taigaPreviewForm === 'tiger'
                      ? 'bg-[#f97316] text-white'
                      : 'bg-[#131d2b] text-[#94a3b8] border border-white/10'
                  }`}
                >
                  Forma Tigresa (100% Essência)
                </button>
              </div>
            )}

            {/* Passive */}
            <div className="mt-3.5 p-3 rounded-lg bg-[#131d2b] border border-white/10">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#c89b3c]">
                  <span className="font-mono-num">PASSIVA</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#f0e6d2] text-sm">{champ.passive.name}</span>
                </div>
                <span className="text-[11px] font-mono-num text-[#94a3b8] shrink-0">
                  Alcance: {formatRange(champ.passive.range)}
                </span>
              </div>
              <p className="text-xs text-[#cbd5e1] leading-relaxed mt-1">
                {champ.passive.fullDesc}
              </p>
            </div>

            {/* Q W E R */}
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {slots.map((slot) => {
                const isTiger = selectedChamp === 'taiga' && taigaPreviewForm === 'tiger';
                const ab = champ.abilities[slot];
                const tigerAb = TAIGA_TIGER_ABILITIES[slot];
                const title = isTiger ? tigerAb.name : ab.name;
                const desc = isTiger ? tigerAb.desc : ab.fullDesc;
                const color = isTiger ? tigerAb.color : ab.color;
                const cd = isTiger ? tigerAb.cooldowns[0] : ab.cooldowns[0];
                const cost = isTiger ? tigerAb.costs[0] : ab.costs[0];
                const rangeValue = isTiger ? tigerAb.range : ab.range;
                const rangeLabel =
                  selectedChamp === 'zombie_king' && slot === 'W'
                    ? '3,8m / 9,5m / 7,5m'
                    : selectedChamp === 'mole' && slot === 'W'
                    ? '13,7m–22,5m'
                    : formatRange(rangeValue);

                return (
                  <div
                    key={slot}
                    className="p-3 rounded-lg bg-[#131d2b] border border-white/10 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="w-6 h-6 rounded flex items-center justify-center font-mono-num text-xs font-bold text-[#090e14] shrink-0"
                          style={{ backgroundColor: color }}
                        >
                          {slot}
                        </span>
                        <span className="text-sm font-semibold text-[#f0e6d2] truncate">
                          {title}
                        </span>
                      </div>
                      <p className="text-xs text-[#cbd5e1] leading-relaxed mt-1.5">
                        {desc}
                      </p>
                      {selectedChamp === 'zombie_king' && slot === 'W' && (
                        <div className="mt-1.5 text-[10px] text-[#a3e635]">
                          {Object.values(ZOMBIE_KING_W_BY_WEAPON).map((w) => w.name.replace('Técnica: ', '')).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="mt-2 pt-1.5 border-t border-white/5 flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#94a3b8]">
                      <span>Recarga: {cd}s</span>
                      <span>Alcance: {rangeLabel}</span>
                      <span>Custo: {cost}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-[#94a3b8] flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-[#c89b3c] shrink-0" />
              <span>
                {selectedMode === 'lane_1v1'
                  ? 'Rota completa com tropas, 4 torres, Nexus e rival controlado por IA.'
                  : 'Espaço de Dev: visualizador 3D, animações, laboratório de VFX, velocidade de projéteis, ajuste de habilidades, offsets XYZ e telemetria.'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onStartMatch(selectedChamp, selectedMode)}
              className="px-6 py-3 rounded-lg bg-[#c89b3c] hover:bg-[#dfb34e] text-[#090e14] font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              Entrar na Batalha
            </button>
          </div>
        </section>
      </main>
    </div>
  );
};
