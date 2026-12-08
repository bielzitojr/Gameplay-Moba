import React, { useEffect, useMemo, useState } from 'react';
import { CHAMPIONS } from '../game/champions';
import {
  AbilitySlot,
  ChampionId,
  DevAbilityTune,
  DevAnimPreviewState,
  DevModelViewerState,
  DevTransformOffset,
  HUDState,
  ProjectileKind,
} from '../game/types';
import {
  Activity,
  Box,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FastForward,
  Move3d,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  StepForward,
  Swords,
  Wrench,
} from 'lucide-react';

export interface DevStudioCallbacks {
  setPlayerChampion: (championId: ChampionId) => void;
  setCombatChampion: (championId: ChampionId | null) => void;
  setEnemyLevel: (level: number) => void;
  toggleZeroCooldowns: () => void;
  toggleMinions: () => void;
  quickAction: (action: 'heal' | 'reset_cd' | 'add_gold' | 'reset_positions') => void;
  setPaused: (paused: boolean) => void;
  setTimeScale: (scale: number) => void;
  stepFrame: () => void;
  setGodMode: (enabled: boolean) => void;
  setPlayerLevel: (level: number) => void;
  setProjectileSpeedMult: (mult: number) => void;
  setProjectileKindSpeed: (kind: ProjectileKind, speed: number) => void;
  setModelViewer: (patch: Partial<DevModelViewerState>) => void;
  setAnimPreview: (patch: Partial<DevAnimPreviewState>) => void;
  setAbilityOverride: (champId: ChampionId, slot: AbilitySlot, patch: Partial<DevAbilityTune>) => void;
  resetAbilityOverrides: (champId?: ChampionId) => void;
  selectAttachment: (key: string | null) => void;
  setAttachmentTransform: (
    key: string,
    patch: Partial<DevTransformOffset & { visible: boolean }>
  ) => void;
  resetAttachment: (key?: string) => void;
  setSocketProbe: (enabled: boolean) => void;
  exportCalibrationJson: () => string;
  triggerVfx: (vfxKey: string) => void;
  applyStatusToTarget: (
    kind:
      | 'stun'
      | 'root'
      | 'airborne'
      | 'slow'
      | 'drowsy'
      | 'sleep'
      | 'shred'
      | 'bleed'
      | 'shield'
      | 'clear'
  ) => void;
  spawnDummy: () => void;
  clearExtraDummies: () => void;
  resetTelemetry: () => void;
}

type DevTab = 'geral' | 'modelo' | 'vfx' | 'habilidades' | 'objetos' | 'telemetria';
type ModeloSubTab = 'camera' | 'animacoes' | 'formas';

interface ChampAnimOption {
  id: string;
  label: string;
  tag: string;
  form?: 'human' | 'tiger';
}

const CHAMPION_ANIMATIONS: Record<ChampionId, ChampAnimOption[]> = {
  iron_golem: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'run', label: 'Corrida', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Ataque Dir.', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Ataque Esq.', tag: 'AA2' },
    { id: 'golem_q_flex', label: 'Impacto Suspensor', tag: 'Q' },
    { id: 'golem_w_spin', label: 'Ciclone de Ferro', tag: 'W' },
    { id: 'golem_e_stomp', label: 'Sobrecarga Metálica', tag: 'E' },
    { id: 'golem_r_slam', label: 'Impacto Titânico', tag: 'R' },
    { id: 'golem_hit_react', label: 'Receber Dano', tag: 'Hit' },
  ],
  raku_turtle: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Corte Rápido 1', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Corte Rápido 2', tag: 'AA2' },
    { id: 'throw_cast', label: 'Arremesso Shuriken', tag: 'Q' },
    { id: 'raku_backflip', label: 'Mortal Teleporte', tag: 'W' },
    { id: 'raku_e_spin', label: 'Dança das Lâminas', tag: 'E' },
    { id: 'thrust_lunge', label: 'Investida de Casco', tag: 'R' },
  ],
  engineer: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_ranged', label: 'Disparo Mecânico', tag: 'AA' },
    { id: 'throw_cast', label: 'Implantar Estrutura', tag: 'Q/W' },
    { id: 'spell_summon', label: 'Sobrecarga & Fusão', tag: 'E/R' },
  ],
  mole: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Garra Direita', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Garra Esquerda', tag: 'AA2' },
    { id: 'thrust_lunge', label: 'Túnel de Espinhos', tag: 'Q' },
    { id: 'overhead_slam', label: 'Terremoto', tag: 'E' },
    { id: 'spell_summon', label: 'Emboscada Subterrânea', tag: 'R' },
  ],
  mimic: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Ataque Corpo 1', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Ataque Corpo 2', tag: 'AA2' },
    { id: 'attack_ranged', label: 'Ataque à Distância', tag: 'Ranged' },
    { id: 'slash_heavy', label: 'Corte Pesado', tag: 'Copiado' },
    { id: 'overhead_slam', label: 'Golpe Esmagador', tag: 'Copiado' },
    { id: 'throw_cast', label: 'Arremesso / Conjuração', tag: 'Copiado' },
    { id: 'thrust_lunge', label: 'Estocada / Avanço', tag: 'Copiado' },
    { id: 'spell_summon', label: 'Invocação', tag: 'Copiado' },
    { id: 'guard_brace', label: 'Guarda', tag: 'Copiado' },
    { id: 'kick_combo', label: 'Chute Combo', tag: 'Copiado' },
  ],
  taiga: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada / Corrida', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Golpe / Garra 1', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Golpe / Garra 2', tag: 'AA2' },
    { id: 'slash_heavy', label: 'Corte Cruzado', tag: 'Q Hum', form: 'human' },
    { id: 'guard_brace', label: 'Égide Guardiã', tag: 'W Hum', form: 'human' },
    { id: 'thrust_lunge', label: 'Investida / Salto', tag: 'E' },
    { id: 'overhead_slam', label: 'Julgamento / Mordida', tag: 'Q/R Tig' },
  ],
  zombie_king: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Marcha / Galope', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Golpe Arma 1', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Golpe Arma 2', tag: 'AA2' },
    { id: 'throw_cast', label: 'Encanto / Tridente', tag: 'Q / W' },
    { id: 'slash_heavy', label: 'Corte Espada', tag: 'W Esp' },
    { id: 'zombie_w_dash', label: 'Avanço de Lança', tag: 'W Lan' },
    { id: 'spell_summon', label: 'Montaria & Legião', tag: 'P / R' },
  ],
  desert_monk: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Punho Direito', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Punho Esquerdo', tag: 'AA2' },
    { id: 'overhead_slam', label: 'Pilar de Areia', tag: 'Q' },
    { id: 'thrust_lunge', label: 'Empurrão Cinético', tag: 'W' },
    { id: 'spell_summon', label: 'Prisão / Terremoto', tag: 'E / R' },
  ],
  berserk: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Machado 1', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Machado 2', tag: 'AA2' },
    { id: 'berserk_q_leap', label: 'Salto Esmagador', tag: 'Q' },
    { id: 'guard_brace', label: 'Agarrão Brutal', tag: 'W1' },
    { id: 'throw_cast', label: 'Arremesso de Alvo', tag: 'W2' },
    { id: 'thrust_lunge', label: 'Investida Feroz', tag: 'E' },
    { id: 'berserk_r_slam', label: 'Fúria Implacável', tag: 'R' },
  ],
  martins: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_melee_1', label: 'Golpe 1', tag: 'AA1' },
    { id: 'attack_melee_2', label: 'Golpe 2', tag: 'AA2' },
    { id: 'thrust_lunge', label: 'Estocada / Avanço', tag: 'Q1 / E' },
    { id: 'kick_combo', label: 'Chute Giratório', tag: 'Q2' },
    { id: 'overhead_slam', label: 'Impacto Final', tag: 'Q3' },
    { id: 'guard_brace', label: 'Guarda de Ferro', tag: 'W1' },
    { id: 'slash_heavy', label: 'Contra-Ataque', tag: 'W2' },
    { id: 'martins_r_spin', label: 'Roda Final', tag: 'R' },
  ],
  ariana: [
    { id: 'idle', label: 'Repouso', tag: 'Base' },
    { id: 'walk', label: 'Caminhada', tag: 'Base' },
    { id: 'attack_ranged', label: 'Orbe Onírico', tag: 'AA' },
    { id: 'throw_cast', label: 'Eco Onírico / Borboleta', tag: 'W / E' },
    { id: 'spell_summon', label: 'Jardim / Dimensão', tag: 'Q / R' },
  ],
};

function hasSpecialForms(champId: ChampionId): boolean {
  return champId === 'taiga' || champId === 'raku_turtle' || champId === 'zombie_king';
}

const PROJECTILE_LABELS: Array<{ kind: ProjectileKind; label: string; min: number; max: number }> = [
  { kind: 'auto', label: 'Ataque Básico (Ranged)', min: 4, max: 50 },
  { kind: 'turret', label: 'Tiro de Torre', min: 4, max: 50 },
  { kind: 'raku_q', label: 'Raku Q (Shuriken)', min: 4, max: 55 },
  { kind: 'raku_r', label: 'Raku R (Míssil Casco)', min: 4, max: 55 },
  { kind: 'zombie_trident', label: 'Rei Zumbi W (Tridente)', min: 4, max: 55 },
  { kind: 'ariana_e', label: 'Ariana E (Borboleta)', min: 4, max: 45 },
];

const VFX_GROUPS: Array<{
  id: string;
  champId?: ChampionId;
  title: string;
  items: Array<{ key: string; label: string; color: string }>;
}> = [
  {
    id: 'general',
    title: 'Geral / Combate',
    items: [
      { key: 'blood_hit', label: 'Impacto Crítico', color: '#ef4444' },
      { key: 'blood_slash', label: 'Arco de Corte', color: '#f43f5e' },
    ],
  },
  {
    id: 'iron_golem',
    champId: 'iron_golem',
    title: 'Golem de Ferro',
    items: [
      { key: 'golem_q', label: 'Q — Golpe Sísmico', color: '#f59e0b' },
      { key: 'golem_w', label: 'W — Ciclone de Ferro', color: '#fbbf24' },
      { key: 'golem_e', label: 'E — Vapor & Escudo', color: '#fb923c' },
      { key: 'golem_r', label: 'R — Impacto Titânico', color: '#ea580c' },
    ],
  },
  {
    id: 'raku_turtle',
    champId: 'raku_turtle',
    title: 'Raku',
    items: [
      { key: 'raku_q', label: 'Q — Shuriken', color: '#2dd4bf' },
      { key: 'raku_w', label: 'W — Teleporte', color: '#14b8a6' },
      { key: 'raku_e', label: 'E — Cortes Casco', color: '#10b981' },
      { key: 'raku_r', label: 'R — Investida Casco', color: '#06b6d4' },
    ],
  },
  {
    id: 'engineer',
    champId: 'engineer',
    title: 'Engenheiro',
    items: [
      { key: 'eng_q', label: 'Q — Fábrica', color: '#38bdf8' },
      { key: 'eng_w', label: 'W — Ninho Torre', color: '#0ea5e9' },
      { key: 'eng_e', label: 'E — Sobrecarga', color: '#22d3ee' },
      { key: 'eng_r', label: 'R — Fusão Mecha', color: '#6366f1' },
    ],
  },
  {
    id: 'mole',
    champId: 'mole',
    title: 'Toupeira',
    items: [
      { key: 'mole_sonar', label: 'Passiva — Sonar', color: '#eab308' },
      { key: 'mole_q', label: 'Q — Túnel Espinhos', color: '#f59e0b' },
      { key: 'mole_e', label: 'E — Terremoto', color: '#d97706' },
      { key: 'mole_r', label: 'R — Emboscada', color: '#ca8a04' },
    ],
  },
  {
    id: 'taiga',
    champId: 'taiga',
    title: 'Taiga',
    items: [
      { key: 'taiga_transform', label: 'Transformação Tigresa', color: '#fb923c' },
      { key: 'taiga_q', label: 'Q — Corte / Garra', color: '#f43f5e' },
      { key: 'taiga_w', label: 'W — Escudo / Rugido', color: '#fb7185' },
      { key: 'taiga_e', label: 'E — Salto Ígneo', color: '#f97316' },
      { key: 'taiga_r', label: 'R — Julgamento / Caça', color: '#e11d48' },
    ],
  },
  {
    id: 'zombie_king',
    champId: 'zombie_king',
    title: 'Rei Zumbi',
    items: [
      { key: 'zombie_q', label: 'Q — Encantamento', color: '#a3e635' },
      { key: 'zombie_sword', label: 'W — Espada', color: '#84cc16' },
      { key: 'zombie_trident', label: 'W — Tridente', color: '#38bdf8' },
      { key: 'zombie_lance', label: 'W — Lança', color: '#f59e0b' },
      { key: 'zombie_r', label: 'R — Legião & Montaria', color: '#65a30d' },
    ],
  },
  {
    id: 'ariana',
    champId: 'ariana',
    title: 'Ariana',
    items: [
      { key: 'ariana_basic', label: 'Ataque Básico Onírico', color: '#e879f9' },
      { key: 'ariana_q', label: 'Q — Jardim Entressono', color: '#c084fc' },
      { key: 'ariana_w', label: 'W — Eco Onírico', color: '#f472b6' },
      { key: 'ariana_e', label: 'E — Borboleta Errante', color: '#a855f7' },
      { key: 'ariana_sleep', label: 'Efeito Sono', color: '#d946ef' },
      { key: 'ariana_r', label: 'R — Dimensão dos Sonhos', color: '#9333ea' },
    ],
  },
];

const DEFAULT_AOE_RADIUS: Partial<Record<ChampionId, Partial<Record<AbilitySlot, number>>>> = {
  iron_golem: { W: 3.1, E: 3.0, R: 3.6 },
  raku_turtle: { E: 2.9 },
  engineer: { Q: 4.5, W: 4.5, E: 3.8, R: 6.5 },
  mole: { W: 14.0, E: 3.8, R: 2.8 },
  taiga: { W: 4.0, R: 4.2 },
  zombie_king: { W: 3.8, R: 5.5 },
  desert_monk: { Q: 2.8, E: 3.3, R: 3.2 },
  berserk: { Q: 2.8, W: 3.2 },
  martins: { W: 2.8, R: 3.8 },
  ariana: { Q: 3.6, W: 5.2, R: 13.5 },
};

interface DevStudioPanelProps {
  hud: HUDState;
  actions: DevStudioCallbacks;
}

export const DevStudioPanel: React.FC<DevStudioPanelProps> = ({ hud, actions }) => {
  const [open, setOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<DevTab>('geral');
  const [modeloSubTab, setModeloSubTab] = useState<ModeloSubTab>('camera');
  const [abilityChampId, setAbilityChampId] = useState<ChampionId>(hud.player.championId);
  const [exportedJson, setExportedJson] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const dev = hud.devStudio;
  const p = hud.player;

  useEffect(() => {
    setAbilityChampId(p.championId);
  }, [p.championId]);

  const inspectedChampId: ChampionId =
    dev?.modelViewer.targetUnit === 'enemy'
      ? dev.modelViewer.inspectedEnemyChampId ??
        hud.trainingOptions.combatChampionId ??
        'iron_golem'
      : p.championId;

  useEffect(() => {
    if (modeloSubTab === 'formas' && !hasSpecialForms(inspectedChampId)) {
      setModeloSubTab('camera');
    }
  }, [inspectedChampId, modeloSubTab]);

  const selectedAttachment = useMemo(() => {
    if (!dev || dev.attachments.length === 0) return null;
    return (
      dev.attachments.find((a) => a.key === dev.selectedAttachmentKey) ?? dev.attachments[0]
    );
  }, [dev]);

  if (!dev) return null;

  const inspectedChampDef = CHAMPIONS[inspectedChampId];
  const champAnimOptions = CHAMPION_ANIMATIONS[inspectedChampId].filter((opt) => {
    if (inspectedChampId !== 'taiga' || !opt.form) return true;
    const activeForm =
      dev.modelViewer.forcedTaigaForm === 'auto'
        ? p.championId === 'taiga' && p.taigaTigerForm
          ? 'tiger'
          : 'human'
        : dev.modelViewer.forcedTaigaForm;
    return opt.form === activeForm;
  });

  const handleExportJson = () => {
    const json = actions.exportCalibrationJson();
    setExportedJson(json);
  };

  const handleCopyJson = async () => {
    const json = exportedJson ?? actions.exportCalibrationJson();
    if (!exportedJson) setExportedJson(json);
    try {
      await navigator.clipboard?.writeText(json);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 1800);
    } catch {
      setCopiedNotice(false);
    }
  };

  const tabs: Array<{ id: DevTab; label: string; icon: React.ReactNode }> = [
    { id: 'geral', label: 'Geral', icon: <Wrench className="w-3 h-3" /> },
    { id: 'modelo', label: 'Modelo', icon: <Box className="w-3 h-3" /> },
    { id: 'vfx', label: 'VFX', icon: <Sparkles className="w-3 h-3" /> },
    { id: 'habilidades', label: 'Skills', icon: <SlidersHorizontal className="w-3 h-3" /> },
    { id: 'objetos', label: 'Objetos', icon: <Move3d className="w-3 h-3" /> },
    { id: 'telemetria', label: 'Métricas', icon: <Activity className="w-3 h-3" /> },
  ];

  const abilityChampDef = CHAMPIONS[abilityChampId];
  const champOverrides = dev.abilityOverrides[abilityChampId] ?? {};

  return (
    <div className="pointer-events-auto absolute top-3 left-3 z-20 w-[340px] sm:w-[400px] bg-[#0a1017]/95 border border-[#c89b3c]/45 rounded-lg shadow-2xl overflow-hidden text-[#f0e6d2]">
      {/* Header */}
      <div className="px-3 py-2 flex items-center justify-between gap-2 bg-[#0f1723] border-b border-white/10">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex items-center gap-2 text-xs font-bold text-[#f0e6d2] hover:text-[#c89b3c] cursor-pointer"
        >
          <Wrench className="w-3.5 h-3.5 text-[#c89b3c]" />
          <span>Espaço de Dev</span>
          <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-[#162130] text-[#c89b3c] border border-[#c89b3c]/30">
            {dev.paused ? 'PAUSA' : `${dev.timeScale.toFixed(2).replace(/\.00$/, '')}x`}
          </span>
          {dev.godMode && (
            <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-[#052e16] text-[#4ade80] border border-[#22c55e]/40">
              GOD
            </span>
          )}
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => actions.setPaused(!dev.paused)}
            title={dev.paused ? 'Retomar simulação' : 'Pausar simulação'}
            className={`p-1 rounded border cursor-pointer ${
              dev.paused
                ? 'bg-[#22c55e]/20 border-[#22c55e] text-[#86efac]'
                : 'bg-[#121c29] border-white/10 text-[#cbd5e1] hover:text-white'
            }`}
          >
            {dev.paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={actions.stepFrame}
            title="Avançar 1 frame (1/60s)"
            className="p-1 rounded border bg-[#121c29] border-white/10 text-[#cbd5e1] hover:text-white cursor-pointer"
          >
            <StepForward className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            className="p-1 rounded text-[#94a3b8] hover:text-white cursor-pointer"
            title={open ? 'Minimizar painel' : 'Expandir painel'}
          >
            {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {open && (
        <>
          {/* Tab Strip */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1.5 bg-[#0c131d] border-b border-white/10">
            {tabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-1.5 py-1.5 rounded text-[10px] font-semibold flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#c89b3c] text-[#090e14]'
                      : 'bg-[#121c29] text-[#94a3b8] hover:text-white'
                  }`}
                >
                  {t.icon}
                  <span className="truncate max-w-full">{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Scrollable Tab Body */}
          <div className="p-3 space-y-3 text-xs max-h-[68vh] overflow-y-auto">
            {/* TAB 1: GERAL */}
            {activeTab === 'geral' && (
              <>
                {/* Simulation Time & God Mode */}
                <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#c89b3c]">
                    <span className="flex items-center gap-1.5">
                      <FastForward className="w-3.5 h-3.5" />
                      Controle de Tempo & Simulação
                    </span>
                    <span className="font-mono-num text-[#f0e6d2]">
                      {dev.paused ? 'Pausado' : `${dev.timeScale.toFixed(2)}x`}
                    </span>
                  </div>

                  <div className="grid grid-cols-6 gap-1 font-mono-num">
                    {[0.1, 0.25, 0.5, 1, 1.5, 2].map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => actions.setTimeScale(sc)}
                        className={`py-1 rounded border text-[10px] cursor-pointer ${
                          Math.abs(dev.timeScale - sc) < 0.02
                            ? 'bg-[#c89b3c]/25 border-[#c89b3c] text-[#f0e6d2] font-bold'
                            : 'bg-[#0c131d] border-white/10 text-[#94a3b8] hover:text-white'
                        }`}
                      >
                        {sc}x
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => actions.setGodMode(!dev.godMode)}
                      className={`px-2 py-1.5 rounded border text-[10px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                        dev.godMode
                          ? 'bg-[#22c55e]/20 border-[#22c55e] text-[#86efac]'
                          : 'bg-[#0c131d] border-white/10 text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      God: {dev.godMode ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={actions.toggleZeroCooldowns}
                      className={`px-2 py-1.5 rounded border text-[10px] font-semibold cursor-pointer ${
                        hud.trainingOptions.zeroCooldowns
                          ? 'bg-[#0ac8b9]/20 border-[#0ac8b9] text-[#2dd4bf]'
                          : 'bg-[#0c131d] border-white/10 text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      Sem CD: {hud.trainingOptions.zeroCooldowns ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={actions.toggleMinions}
                      className={`px-2 py-1.5 rounded border text-[10px] font-semibold cursor-pointer ${
                        hud.trainingOptions.spawnMinions
                          ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                          : 'bg-[#0c131d] border-white/10 text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      Tropas: {hud.trainingOptions.spawnMinions ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                {/* Levels & Dummies */}
                <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#38bdf8]">Nível do Meu Campeão</span>
                    <span className="font-mono-num font-bold text-[#f0e6d2]">Nv.{p.level}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={18}
                    step={1}
                    value={p.level}
                    onChange={(e) => actions.setPlayerLevel(Number(e.target.value))}
                    className="w-full accent-[#38bdf8] cursor-pointer"
                  />

                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/10">
                    <span className="text-[#94a3b8]">Nível dos Oponentes</span>
                    <div className="flex gap-1 font-mono-num">
                      {[1, 6, 12, 18].map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          onClick={() => actions.setEnemyLevel(lv)}
                          className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                            hud.trainingOptions.enemyLevel === lv
                              ? 'bg-[#c89b3c]/25 border-[#c89b3c] text-[#f0e6d2] font-bold'
                              : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                          }`}
                        >
                          {lv}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
                    <button
                      type="button"
                      onClick={actions.spawnDummy}
                      className="px-2 py-1.5 rounded bg-[#0c131d] border border-[#22c55e]/40 hover:border-[#22c55e] text-[11px] text-[#86efac] cursor-pointer"
                    >
                      + Boneco ({dev.dummyCount})
                    </button>
                    <button
                      type="button"
                      onClick={actions.clearExtraDummies}
                      className="px-2 py-1.5 rounded bg-[#0c131d] border border-white/10 hover:border-[#ef4444]/60 text-[11px] text-[#cbd5e1] cursor-pointer"
                    >
                      Limpar Extras
                    </button>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => actions.quickAction('heal')}
                    className="px-2 py-1.5 rounded bg-[#121c29] border border-white/10 hover:border-[#22c55e]/60 text-[11px] text-[#cbd5e1] cursor-pointer"
                  >
                    Restaurar Vida/Mana
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.quickAction('reset_cd')}
                    className="px-2 py-1.5 rounded bg-[#121c29] border border-white/10 hover:border-[#38bdf8]/60 text-[11px] text-[#cbd5e1] cursor-pointer"
                  >
                    Zerar Recargas
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.quickAction('add_gold')}
                    className="px-2 py-1.5 rounded bg-[#121c29] border border-white/10 hover:border-[#fbbf24]/60 text-[11px] text-[#fbbf24] cursor-pointer"
                  >
                    +3.000 Ouro
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.quickAction('reset_positions')}
                    className="px-2 py-1.5 rounded bg-[#121c29] border border-white/10 hover:border-[#c89b3c]/60 text-[11px] text-[#cbd5e1] cursor-pointer"
                  >
                    Resetar Posições
                  </button>
                </div>

                {/* Player Champion Switcher */}
                <div className="pt-2 border-t border-white/10">
                  <div className="text-[11px] font-semibold text-[#38bdf8] flex items-center gap-1.5 mb-1.5">
                    <RefreshCw className="w-3.5 h-3.5" />
                    Trocar Meu Campeão
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(CHAMPIONS) as ChampionId[]).map((cid) => {
                      const c = CHAMPIONS[cid];
                      const active = p.championId === cid;
                      return (
                        <button
                          key={`dev-p-${cid}`}
                          type="button"
                          onClick={() => actions.setPlayerChampion(cid)}
                          className={`px-2 py-1.5 rounded border text-left text-[11px] flex items-center gap-1.5 cursor-pointer ${
                            active
                              ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc] font-semibold'
                              : 'bg-[#121c29] border-white/10 text-[#cbd5e1] hover:border-[#38bdf8]/60'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: c.accentColor }}
                          />
                          <span className="truncate">{c.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Combat Opponent Picker */}
                <div className="pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold text-[#c89b3c] flex items-center gap-1.5">
                      <Swords className="w-3.5 h-3.5" />
                      Campeão para Combater / Inspecionar
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => actions.setCombatChampion(null)}
                    className={`w-full mb-1.5 px-2.5 py-1.5 rounded border text-left text-[11px] font-medium cursor-pointer ${
                      hud.trainingOptions.combatChampionId === null
                        ? 'bg-[#22c55e]/20 border-[#22c55e] text-[#86efac]'
                        : 'bg-[#121c29] border-white/10 text-[#cbd5e1]'
                    }`}
                  >
                    Nenhum (Todos parados fora da lane)
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(CHAMPIONS) as ChampionId[]).map((cid) => {
                      const c = CHAMPIONS[cid];
                      const active = hud.trainingOptions.combatChampionId === cid;
                      return (
                        <button
                          key={`dev-e-${cid}`}
                          type="button"
                          onClick={() => actions.setCombatChampion(cid)}
                          className={`px-2 py-1.5 rounded border text-left text-[11px] flex items-center gap-1.5 cursor-pointer ${
                            active
                              ? 'bg-[#ef4444]/20 border-[#ef4444] text-[#fca5a5] font-semibold'
                              : 'bg-[#121c29] border-white/10 text-[#cbd5e1] hover:border-[#c89b3c]/60'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: c.accentColor }}
                          />
                          <span className="truncate">{c.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: MODELO 3D & ANIMAÇÕES (ORGANIZADO E EXCLUSIVO POR CAMPEÃO) */}
            {activeTab === 'modelo' && (
              <>
                {/* 1. Campeão Selecionado para Inspeção */}
                <div className="p-2.5 rounded-lg bg-[#111924] border border-[#c89b3c]/35 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: inspectedChampDef.accentColor }}
                      />
                      <span className="text-[11px] font-bold text-[#f0e6d2] truncate">
                        {inspectedChampDef.name}
                      </span>
                      <span className="text-[10px] text-[#94a3b8] shrink-0">
                        · {inspectedChampDef.role}
                      </span>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => actions.setModelViewer({ targetUnit: 'player' })}
                        className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                          dev.modelViewer.targetUnit === 'player'
                            ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc] font-semibold'
                            : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                        }`}
                      >
                        Meu
                      </button>
                      <button
                        type="button"
                        onClick={() => actions.setModelViewer({ targetUnit: 'enemy' })}
                        className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                          dev.modelViewer.targetUnit === 'enemy'
                            ? 'bg-[#ef4444]/20 border-[#ef4444] text-[#fca5a5] font-semibold'
                            : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                        }`}
                      >
                        Oponente
                      </button>
                    </div>
                  </div>

                  <select
                    value={inspectedChampId}
                    onChange={(e) => {
                      const nextId = e.target.value as ChampionId;
                      if (dev.modelViewer.targetUnit === 'enemy') {
                        actions.setModelViewer({ inspectedEnemyChampId: nextId });
                      } else {
                        actions.setPlayerChampion(nextId);
                      }
                    }}
                    className="w-full px-2 py-1.5 rounded bg-[#0c131d] border border-white/15 text-[11px] text-[#f0e6d2]"
                  >
                    {(Object.keys(CHAMPIONS) as ChampionId[]).map((cid) => (
                      <option key={cid} value={cid}>
                        {CHAMPIONS[cid].name} — {CHAMPIONS[cid].title}
                      </option>
                    ))}
                  </select>

                  <div className="text-[10px] text-[#94a3b8]">
                    Alterações abaixo aplicam-se apenas a <span className="text-[#f0e6d2] font-semibold">{inspectedChampDef.name}</span>.
                  </div>
                </div>

                {/* 2. Sub-abas organizadas */}
                <div
                  className={`grid gap-1 p-1 rounded-lg bg-[#0c131d] border border-white/10 ${
                    hasSpecialForms(inspectedChampId) ? 'grid-cols-3' : 'grid-cols-2'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setModeloSubTab('camera')}
                    className={`py-1.5 rounded text-[11px] font-semibold cursor-pointer ${
                      modeloSubTab === 'camera'
                        ? 'bg-[#c89b3c]/25 text-[#f0e6d2] border border-[#c89b3c]/60'
                        : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    Câmera & Debug
                  </button>
                  <button
                    type="button"
                    onClick={() => setModeloSubTab('animacoes')}
                    className={`py-1.5 rounded text-[11px] font-semibold cursor-pointer ${
                      modeloSubTab === 'animacoes'
                        ? 'bg-[#38bdf8]/20 text-[#7dd3fc] border border-[#38bdf8]/60'
                        : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    Animações ({champAnimOptions.length})
                  </button>
                  {hasSpecialForms(inspectedChampId) && (
                    <button
                      type="button"
                      onClick={() => setModeloSubTab('formas')}
                      className={`py-1.5 rounded text-[11px] font-semibold cursor-pointer ${
                        modeloSubTab === 'formas'
                          ? 'bg-[#f97316]/20 text-[#fed7aa] border border-[#f97316]/60'
                          : 'text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      Formas
                    </button>
                  )}
                </div>

                {/* Sub-aba A: Câmera & Debug Visual */}
                {modeloSubTab === 'camera' && (
                  <div className="space-y-2.5">
                    <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#c89b3c]">
                          Câmera Estúdio
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              actions.setModelViewer({ turntable: !dev.modelViewer.turntable })
                            }
                            className={`px-2 py-1 rounded border text-[10px] cursor-pointer ${
                              dev.modelViewer.turntable
                                ? 'bg-[#c89b3c]/25 border-[#c89b3c] text-[#f0e6d2] font-semibold'
                                : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                            }`}
                          >
                            Girar Mesa
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              actions.setModelViewer({ studioCamera: !dev.modelViewer.studioCamera })
                            }
                            className={`px-2.5 py-1 rounded border text-[10px] font-bold cursor-pointer ${
                              dev.modelViewer.studioCamera
                                ? 'bg-[#c89b3c] border-[#c89b3c] text-[#090e14]'
                                : 'bg-[#0c131d] border-white/15 text-[#cbd5e1]'
                            }`}
                          >
                            {dev.modelViewer.studioCamera ? 'Estúdio: ON' : 'Ativar Estúdio'}
                          </button>
                        </div>
                      </div>

                      {dev.modelViewer.studioCamera && (
                        <div className="text-[10px] text-[#94a3b8]">
                          Arraste com o botão esquerdo para girar e use o scroll para zoom.
                        </div>
                      )}

                      <div className="grid grid-cols-5 gap-1 text-[10px]">
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({
                              studioCamera: true,
                              orbitYaw: 0,
                              orbitPitch: 0.25,
                              orbitDistance: 5.5,
                            })
                          }
                          className="py-1 rounded bg-[#0c131d] border border-white/10 hover:border-white/30 cursor-pointer"
                        >
                          Frente
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({
                              studioCamera: true,
                              orbitYaw: Math.PI / 2,
                              orbitPitch: 0.25,
                              orbitDistance: 5.5,
                            })
                          }
                          className="py-1 rounded bg-[#0c131d] border border-white/10 hover:border-white/30 cursor-pointer"
                        >
                          Lado
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({
                              studioCamera: true,
                              orbitYaw: Math.PI,
                              orbitPitch: 0.25,
                              orbitDistance: 5.5,
                            })
                          }
                          className="py-1 rounded bg-[#0c131d] border border-white/10 hover:border-white/30 cursor-pointer"
                        >
                          Costas
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({
                              studioCamera: true,
                              orbitYaw: 0.3,
                              orbitPitch: 1.2,
                              orbitDistance: 7,
                            })
                          }
                          className="py-1 rounded bg-[#0c131d] border border-white/10 hover:border-white/30 cursor-pointer"
                        >
                          Cima
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({
                              studioCamera: false,
                              turntable: false,
                              orbitYaw: 0.45,
                              orbitPitch: 0.35,
                              orbitDistance: 6.2,
                            })
                          }
                          className="py-1 rounded bg-[#0c131d] border border-[#ef4444]/30 text-[#fca5a5] cursor-pointer"
                        >
                          MOBA
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <div className="flex justify-between text-[10px] text-[#94a3b8]">
                            <span>Distância</span>
                            <span className="font-mono-num">
                              {dev.modelViewer.orbitDistance.toFixed(1)}m
                            </span>
                          </div>
                          <input
                            type="range"
                            min={2.4}
                            max={16}
                            step={0.2}
                            value={dev.modelViewer.orbitDistance}
                            onChange={(e) =>
                              actions.setModelViewer({ orbitDistance: Number(e.target.value) })
                            }
                            className="w-full accent-[#c89b3c] cursor-pointer"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-[10px] text-[#94a3b8]">
                            <span>Inclinação</span>
                            <span className="font-mono-num">
                              {((dev.modelViewer.orbitPitch * 180) / Math.PI).toFixed(0)}°
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-0.1}
                            max={1.35}
                            step={0.03}
                            value={dev.modelViewer.orbitPitch}
                            onChange={(e) =>
                              actions.setModelViewer({ orbitPitch: Number(e.target.value) })
                            }
                            className="w-full accent-[#c89b3c] cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2">
                      <div className="text-[11px] font-semibold text-[#94a3b8]">
                        Inspeção Visual ({inspectedChampDef.name})
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({ wireframe: !dev.modelViewer.wireframe })
                          }
                          className={`px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                            dev.modelViewer.wireframe
                              ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc]'
                              : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                          }`}
                        >
                          Wireframe: {dev.modelViewer.wireframe ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({ showBones: !dev.modelViewer.showBones })
                          }
                          className={`px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                            dev.modelViewer.showBones
                              ? 'bg-[#22c55e]/20 border-[#22c55e] text-[#86efac]'
                              : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                          }`}
                        >
                          Ossos (Rig): {dev.modelViewer.showBones ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({ showHitboxes: !dev.modelViewer.showHitboxes })
                          }
                          className={`px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                            dev.modelViewer.showHitboxes
                              ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#fcd34d]'
                              : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                          }`}
                        >
                          Hitboxes: {dev.modelViewer.showHitboxes ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setModelViewer({ showAxes: !dev.modelViewer.showAxes })
                          }
                          className={`px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                            dev.modelViewer.showAxes
                              ? 'bg-[#e879f9]/20 border-[#e879f9] text-[#f5d0fe]'
                              : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                          }`}
                        >
                          Eixos XYZ: {dev.modelViewer.showAxes ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Sub-aba B: Animações exclusivas do campeão selecionado */}
                {modeloSubTab === 'animacoes' && (
                  <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-semibold text-[#38bdf8] truncate">
                        Animações de {inspectedChampDef.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            actions.setAnimPreview({
                              active: true,
                              withVfx: !(dev.animPreview.withVfx ?? true),
                            })
                          }
                          title="Exibir efeitos VFX da habilidade junto com a animação"
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                            (dev.animPreview.withVfx ?? true)
                              ? 'bg-[#c89b3c]/25 border-[#c89b3c] text-[#f0e6d2]'
                              : 'bg-[#0c131d] border-white/15 text-[#94a3b8]'
                          }`}
                        >
                          <Sparkles className="w-2.5 h-2.5 text-[#fbbf24]" />
                          VFX: {(dev.animPreview.withVfx ?? true) ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            actions.setAnimPreview({ active: !dev.animPreview.active })
                          }
                          className={`px-2.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                            dev.animPreview.active
                              ? 'bg-[#38bdf8] border-[#38bdf8] text-[#090e14]'
                              : 'bg-[#0c131d] border-white/15 text-[#94a3b8]'
                          }`}
                        >
                          {dev.animPreview.active ? 'Preview: ON' : 'Ativar Preview'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      {champAnimOptions.map((a) => {
                        const selected = dev.animPreview.action === a.id && dev.animPreview.active;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() =>
                              actions.setAnimPreview({
                                active: true,
                                action: a.id,
                                paused: false,
                                progress: 0,
                              })
                            }
                            className={`px-2 py-1.5 rounded border text-left text-[10px] flex items-center justify-between gap-1 cursor-pointer ${
                              selected
                                ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#7dd3fc] font-semibold'
                                : 'bg-[#0c131d] border-white/10 text-[#cbd5e1] hover:border-white/30'
                            }`}
                          >
                            <span className="truncate">{a.label}</span>
                            <span className="px-1 py-0.5 rounded bg-white/5 text-[9px] font-mono-num text-[#c89b3c] shrink-0">
                              {a.tag}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          const restartFromEnd =
                            dev.animPreview.paused && dev.animPreview.progress >= 0.99;
                          actions.setAnimPreview({
                            active: true,
                            paused: !dev.animPreview.paused,
                            ...(restartFromEnd ? { progress: 0 } : {}),
                          });
                        }}
                        className="flex-1 py-1 rounded bg-[#0c131d] border border-white/15 hover:border-[#38bdf8] text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                      >
                        {dev.animPreview.paused ? (
                          <>
                            <Play className="w-3 h-3 text-[#22c55e]" /> Reproduzir
                          </>
                        ) : (
                          <>
                            <Pause className="w-3 h-3 text-[#fbbf24]" /> Pausar
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          actions.setAnimPreview({ loop: !dev.animPreview.loop })
                        }
                        className={`px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                          dev.animPreview.loop
                            ? 'bg-[#22c55e]/20 border-[#22c55e] text-[#86efac]'
                            : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                        }`}
                      >
                        Loop: {dev.animPreview.loop ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          actions.setAnimPreview({
                            active: true,
                            progress: 0,
                            paused: false,
                          })
                        }
                        title="Reiniciar animação"
                        className="p-1.5 rounded bg-[#0c131d] border border-white/10 hover:border-white/30 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <div className="flex justify-between text-[10px] text-[#94a3b8]">
                          <span>Velocidade</span>
                          <span className="font-mono-num">
                            {dev.animPreview.speed.toFixed(2)}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={2.0}
                          step={0.05}
                          value={dev.animPreview.speed}
                          onChange={(e) =>
                            actions.setAnimPreview({
                              active: true,
                              speed: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#38bdf8] cursor-pointer"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[10px] text-[#94a3b8]">
                          <span>Quadro</span>
                          <span className="font-mono-num">
                            {Math.round(dev.animPreview.progress * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={dev.animPreview.progress}
                          onChange={(e) =>
                            actions.setAnimPreview({
                              active: true,
                              paused: true,
                              progress: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#c89b3c] cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Sub-aba C: Formas & Equipamentos (apenas se o campeão selecionado tiver formas) */}
                {modeloSubTab === 'formas' && hasSpecialForms(inspectedChampId) && (
                  <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2.5">
                    <div className="text-[11px] font-semibold text-[#c89b3c]">
                      Formas & Equipamentos de {inspectedChampDef.name}
                    </div>

                    {inspectedChampId === 'taiga' && (
                      <div className="space-y-1.5 text-[11px]">
                        <div className="text-[10px] text-[#94a3b8]">Forma Forçada:</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['auto', 'human', 'tiger'] as const).map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => actions.setModelViewer({ forcedTaigaForm: f })}
                              className={`py-1.5 rounded border cursor-pointer ${
                                dev.modelViewer.forcedTaigaForm === f
                                  ? 'bg-[#f97316]/25 border-[#f97316] text-[#fed7aa] font-semibold'
                                  : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                              }`}
                            >
                              {f === 'auto' ? 'Auto' : f === 'human' ? 'Humana' : 'Tigresa'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {inspectedChampId === 'raku_turtle' && (
                      <div className="space-y-1.5 text-[11px]">
                        <div className="text-[10px] text-[#94a3b8]">Estado do Casco:</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['auto', 'normal', 'shell'] as const).map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => actions.setModelViewer({ forcedRakuShell: f })}
                              className={`py-1.5 rounded border cursor-pointer ${
                                dev.modelViewer.forcedRakuShell === f
                                  ? 'bg-[#10b981]/25 border-[#10b981] text-[#a7f3d0] font-semibold'
                                  : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                              }`}
                            >
                              {f === 'auto' ? 'Auto' : f === 'normal' ? 'Normal' : 'Casco'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {inspectedChampId === 'zombie_king' && (
                      <div className="space-y-2.5 text-[11px]">
                        <div className="space-y-1">
                          <div className="text-[10px] text-[#94a3b8]">Arma Equipada:</div>
                          <div className="grid grid-cols-4 gap-1">
                            {(['auto', 'sword', 'trident', 'lance'] as const).map((w) => (
                              <button
                                key={w}
                                type="button"
                                onClick={() => actions.setModelViewer({ forcedZombieWeapon: w })}
                                className={`py-1.5 rounded border cursor-pointer ${
                                  dev.modelViewer.forcedZombieWeapon === w
                                    ? 'bg-[#84cc16]/25 border-[#84cc16] text-[#d9f99d] font-semibold'
                                    : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                                }`}
                              >
                                {w === 'auto'
                                  ? 'Auto'
                                  : w === 'sword'
                                  ? 'Espada'
                                  : w === 'trident'
                                  ? 'Tridente'
                                  : 'Lança'}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="text-[10px] text-[#94a3b8]">Montaria Espectral:</div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(['auto', 'mounted', 'foot'] as const).map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => actions.setModelViewer({ forcedZombieMount: m })}
                                className={`py-1.5 rounded border cursor-pointer ${
                                  dev.modelViewer.forcedZombieMount === m
                                    ? 'bg-[#a855f7]/25 border-[#a855f7] text-[#e9d5ff] font-semibold'
                                    : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                                }`}
                              >
                                {m === 'auto' ? 'Auto' : m === 'mounted' ? 'Montado' : 'A Pé'}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* TAB 3: VFX & PROJÉTEIS */}
            {activeTab === 'vfx' && (
              <>
                {/* Projectile Speed Calibration */}
                <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#c89b3c]">
                    <span>Velocidade dos Projéteis</span>
                    <span className="font-mono-num text-[#f0e6d2]">
                      Mult: {dev.projectileSpeedMult.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={3.0}
                    step={0.05}
                    value={dev.projectileSpeedMult}
                    onChange={(e) => actions.setProjectileSpeedMult(Number(e.target.value))}
                    className="w-full accent-[#c89b3c] cursor-pointer"
                  />

                  <div className="space-y-1.5 pt-1 border-t border-white/10">
                    {PROJECTILE_LABELS.map((item) => {
                      const val = dev.projectileKindSpeeds[item.kind];
                      return (
                        <div key={item.kind} className="space-y-0.5">
                          <div className="flex justify-between text-[10px] text-[#cbd5e1]">
                            <span>{item.label}</span>
                            <span className="font-mono-num text-[#7dd3fc]">
                              {val.toFixed(1)} u/s
                            </span>
                          </div>
                          <input
                            type="range"
                            min={item.min}
                            max={item.max}
                            step={0.5}
                            value={val}
                            onChange={(e) =>
                              actions.setProjectileKindSpeed(item.kind, Number(e.target.value))
                            }
                            className="w-full accent-[#38bdf8] cursor-pointer"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* VFX Lab */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-[#e879f9]">
                    Laboratório de Efeitos VFX (Disparo Direto)
                  </div>
                  {[...VFX_GROUPS]
                    .sort((a, b) =>
                      a.champId === p.championId ? -1 : b.champId === p.championId ? 1 : 0
                    )
                    .map((group) => {
                      const isCurrent = group.champId === p.championId;
                      return (
                        <div
                          key={group.id}
                          className={`p-2 rounded-lg border ${
                            isCurrent
                              ? 'bg-[#171226] border-[#c084fc]/50'
                              : 'bg-[#111924] border-white/10'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11px] font-semibold text-[#f0e6d2]">
                              {group.title}
                            </span>
                            {isCurrent && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#9333ea]/30 text-[#e9d5ff] font-bold">
                                Campeão Atual
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            {group.items.map((fx) => (
                              <button
                                key={fx.key}
                                type="button"
                                onClick={() => actions.triggerVfx(fx.key)}
                                className="px-2 py-1.5 rounded bg-[#0c131d] border border-white/10 hover:border-[#c89b3c] text-left text-[10px] flex items-center gap-1.5 cursor-pointer"
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: fx.color }}
                                />
                                <span className="truncate text-[#e2e8f0]">{fx.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </>
            )}

            {/* TAB 4: HABILIDADES */}
            {activeTab === 'habilidades' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={abilityChampId}
                    onChange={(e) => setAbilityChampId(e.target.value as ChampionId)}
                    className="flex-1 px-2 py-1.5 rounded bg-[#111924] border border-white/15 text-[11px] text-[#f0e6d2]"
                  >
                    {(Object.keys(CHAMPIONS) as ChampionId[]).map((cid) => (
                      <option key={cid} value={cid}>
                        {CHAMPIONS[cid].name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => actions.resetAbilityOverrides(abilityChampId)}
                    className="px-2 py-1.5 rounded bg-[#121c29] border border-white/15 hover:border-[#ef4444]/60 text-[10px] text-[#fca5a5] cursor-pointer"
                  >
                    Resetar
                  </button>
                </div>

                {(['Q', 'W', 'E', 'R'] as AbilitySlot[]).map((slot) => {
                  const baseAb = abilityChampDef.abilities[slot];
                  const tune = champOverrides[slot] ?? {};
                  const isPlayerChamp = abilityChampId === p.championId;
                  const liveAb = isPlayerChamp ? p.activeAbilities[slot] : null;

                  const dmgMult = tune.damageMult ?? 1;
                  const baseCd = liveAb?.maxCooldown ?? baseAb.cooldowns[baseAb.cooldowns.length - 1] ?? 8;
                  const cdVal = tune.cooldown ?? baseCd;
                  const baseCost = liveAb?.cost ?? baseAb.costs[0] ?? 0;
                  const costVal = tune.cost ?? baseCost;
                  const baseRange = liveAb?.range ?? baseAb.range;
                  const rangeVal = tune.range ?? baseRange;
                  const defaultAoe =
                    liveAb?.aoeRadius ?? DEFAULT_AOE_RADIUS[abilityChampId]?.[slot] ?? 3.5;
                  const aoeVal = tune.aoeRadius ?? defaultAoe;

                  return (
                    <div
                      key={slot}
                      className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-5 h-5 rounded flex items-center justify-center font-mono-num text-[11px] font-bold text-[#090e14] shrink-0"
                            style={{ backgroundColor: baseAb.color }}
                          >
                            {slot}
                          </span>
                          <span className="text-[11px] font-semibold truncate">
                            {liveAb?.name ?? baseAb.name}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono-num text-[#c89b3c] shrink-0">
                          Dano {(dmgMult * 100).toFixed(0)}%
                        </span>
                      </div>

                      {/* Damage Mult */}
                      <div>
                        <div className="flex justify-between text-[10px] text-[#94a3b8]">
                          <span>Multiplicador de Dano</span>
                          <span className="font-mono-num text-[#f87171]">{dmgMult.toFixed(2)}x</span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={3.0}
                          step={0.05}
                          value={dmgMult}
                          onChange={(e) =>
                            actions.setAbilityOverride(abilityChampId, slot, {
                              damageMult: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#ef4444] cursor-pointer"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[10px] text-[#94a3b8] block">
                          Custo ({abilityChampDef.resourceName})
                          <input
                            type="number"
                            min={0}
                            max={400}
                            step={5}
                            value={Math.round(costVal)}
                            onChange={(e) =>
                              actions.setAbilityOverride(abilityChampId, slot, {
                                cost: Math.max(0, Number(e.target.value)),
                              })
                            }
                            className="mt-0.5 w-full px-1.5 py-1 rounded bg-[#0c131d] border border-white/15 font-mono-num text-[11px] text-[#f0e6d2]"
                          />
                        </label>
                        <label className="text-[10px] text-[#94a3b8] block">
                          Recarga (s)
                          <input
                            type="number"
                            min={0.2}
                            max={120}
                            step={0.5}
                            value={Number(cdVal.toFixed(1))}
                            onChange={(e) =>
                              actions.setAbilityOverride(abilityChampId, slot, {
                                cooldown: Math.max(0.2, Number(e.target.value)),
                              })
                            }
                            className="mt-0.5 w-full px-1.5 py-1 rounded bg-[#0c131d] border border-white/15 font-mono-num text-[11px] text-[#f0e6d2]"
                          />
                        </label>
                        <label className="text-[10px] text-[#94a3b8] block">
                          Alcance (m)
                          <input
                            type="number"
                            min={0}
                            max={40}
                            step={0.5}
                            value={Number(rangeVal.toFixed(1))}
                            onChange={(e) =>
                              actions.setAbilityOverride(abilityChampId, slot, {
                                range: Math.max(0, Number(e.target.value)),
                              })
                            }
                            className="mt-0.5 w-full px-1.5 py-1 rounded bg-[#0c131d] border border-white/15 font-mono-num text-[11px] text-[#f0e6d2]"
                          />
                        </label>
                        <label className="text-[10px] text-[#94a3b8] block">
                          Raio AoE (m)
                          <input
                            type="number"
                            min={0.5}
                            max={25}
                            step={0.2}
                            value={Number(aoeVal.toFixed(1))}
                            onChange={(e) =>
                              actions.setAbilityOverride(abilityChampId, slot, {
                                aoeRadius: Math.max(0.5, Number(e.target.value)),
                              })
                            }
                            className="mt-0.5 w-full px-1.5 py-1 rounded bg-[#0c131d] border border-white/15 font-mono-num text-[11px] text-[#f0e6d2]"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => actions.resetAbilityOverrides()}
                    className="flex-1 py-1.5 rounded bg-[#121c29] border border-white/15 hover:border-[#ef4444]/60 text-[11px] text-[#fca5a5] cursor-pointer"
                  >
                    Resetar Todos Campeões
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="flex-1 py-1.5 rounded bg-[#c89b3c]/20 border border-[#c89b3c] text-[11px] font-semibold text-[#f0e6d2] cursor-pointer"
                  >
                    Exportar JSON
                  </button>
                </div>
              </>
            )}

            {/* TAB 5: OBJETOS XYZ */}
            {activeTab === 'objetos' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => actions.setSocketProbe(!dev.showSocketProbe)}
                    className={`flex-1 py-1.5 rounded border text-[11px] font-semibold cursor-pointer ${
                      dev.showSocketProbe
                        ? 'bg-[#e879f9]/20 border-[#e879f9] text-[#f5d0fe]'
                        : 'bg-[#121c29] border-white/10 text-[#94a3b8]'
                    }`}
                  >
                    Probe XYZ no Socket: {dev.showSocketProbe ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.resetAttachment()}
                    className="px-2.5 py-1.5 rounded bg-[#121c29] border border-white/15 hover:border-[#ef4444]/60 text-[11px] text-[#fca5a5] cursor-pointer"
                  >
                    Resetar Todos
                  </button>
                </div>

                {/* Attachment Selector */}
                <div className="space-y-1">
                  <div className="text-[10px] text-[#94a3b8]">
                    Objetos vinculados ao {dev.modelViewer.targetUnit === 'enemy' ? 'Oponente' : 'Meu Campeão'}:
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {dev.attachments.map((att) => {
                      const selected = selectedAttachment?.key === att.key;
                      return (
                        <button
                          key={att.key}
                          type="button"
                          onClick={() => actions.selectAttachment(att.key)}
                          className={`px-2 py-1 rounded border text-[10px] cursor-pointer ${
                            selected
                              ? 'bg-[#c89b3c] border-[#c89b3c] text-[#090e14] font-bold'
                              : 'bg-[#111924] border-white/10 text-[#cbd5e1] hover:border-white/30'
                          }`}
                        >
                          {att.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedAttachment ? (
                  <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#c89b3c]">
                        {selectedAttachment.label}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            actions.setAttachmentTransform(selectedAttachment.key, {
                              visible: !selectedAttachment.visible,
                            })
                          }
                          className={`px-2 py-0.5 rounded border text-[10px] flex items-center gap-1 cursor-pointer ${
                            selectedAttachment.visible
                              ? 'bg-[#22c55e]/20 border-[#22c55e] text-[#86efac]'
                              : 'bg-[#0c131d] border-white/10 text-[#94a3b8]'
                          }`}
                        >
                          {selectedAttachment.visible ? (
                            <>
                              <Eye className="w-3 h-3" /> Visível
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-3 h-3" /> Oculto
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => actions.resetAttachment(selectedAttachment.key)}
                          className="px-2 py-0.5 rounded bg-[#0c131d] border border-white/15 text-[10px] text-[#fca5a5] cursor-pointer"
                        >
                          Resetar
                        </button>
                      </div>
                    </div>

                    {/* Position XYZ */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold text-[#38bdf8]">Posição Local (m)</div>
                      {(['x', 'y', 'z'] as const).map((axis) => (
                        <div key={axis} className="flex items-center gap-2">
                          <span className="w-4 font-mono-num text-[10px] uppercase text-[#94a3b8]">
                            {axis}
                          </span>
                          <input
                            type="range"
                            min={-3}
                            max={3}
                            step={0.02}
                            value={selectedAttachment.transform[axis]}
                            onChange={(e) =>
                              actions.setAttachmentTransform(selectedAttachment.key, {
                                [axis]: Number(e.target.value),
                              })
                            }
                            className="flex-1 accent-[#38bdf8] cursor-pointer"
                          />
                          <input
                            type="number"
                            step={0.02}
                            value={selectedAttachment.transform[axis]}
                            onChange={(e) =>
                              actions.setAttachmentTransform(selectedAttachment.key, {
                                [axis]: Number(e.target.value),
                              })
                            }
                            className="w-16 px-1 py-0.5 rounded bg-[#0c131d] border border-white/15 font-mono-num text-[10px] text-right"
                          />
                        </div>
                      ))}
                    </div>

                    {/* Rotation XYZ */}
                    <div className="space-y-1.5 pt-1.5 border-t border-white/10">
                      <div className="text-[10px] font-semibold text-[#fbbf24]">
                        Rotação Local (rad)
                      </div>
                      {(['rx', 'ry', 'rz'] as const).map((axis) => (
                        <div key={axis} className="flex items-center gap-2">
                          <span className="w-4 font-mono-num text-[10px] uppercase text-[#94a3b8]">
                            {axis}
                          </span>
                          <input
                            type="range"
                            min={-3.14}
                            max={3.14}
                            step={0.05}
                            value={selectedAttachment.transform[axis]}
                            onChange={(e) =>
                              actions.setAttachmentTransform(selectedAttachment.key, {
                                [axis]: Number(e.target.value),
                              })
                            }
                            className="flex-1 accent-[#fbbf24] cursor-pointer"
                          />
                          <input
                            type="number"
                            step={0.05}
                            value={selectedAttachment.transform[axis]}
                            onChange={(e) =>
                              actions.setAttachmentTransform(selectedAttachment.key, {
                                [axis]: Number(e.target.value),
                              })
                            }
                            className="w-16 px-1 py-0.5 rounded bg-[#0c131d] border border-white/15 font-mono-num text-[10px] text-right"
                          />
                        </div>
                      ))}
                    </div>

                    {/* Scale */}
                    <div className="pt-1.5 border-t border-white/10 flex items-center gap-2">
                      <span className="w-10 text-[10px] font-semibold text-[#e879f9]">Escala</span>
                      <input
                        type="range"
                        min={0.1}
                        max={3.0}
                        step={0.05}
                        value={selectedAttachment.transform.scale}
                        onChange={(e) =>
                          actions.setAttachmentTransform(selectedAttachment.key, {
                            scale: Number(e.target.value),
                          })
                        }
                        className="flex-1 accent-[#e879f9] cursor-pointer"
                      />
                      <input
                        type="number"
                        step={0.05}
                        min={0.05}
                        value={selectedAttachment.transform.scale}
                        onChange={(e) =>
                          actions.setAttachmentTransform(selectedAttachment.key, {
                            scale: Number(e.target.value),
                          })
                        }
                        className="w-16 px-1 py-0.5 rounded bg-[#0c131d] border border-white/15 font-mono-num text-[10px] text-right"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded bg-[#111924] text-[11px] text-[#94a3b8]">
                    Nenhum objeto acoplado encontrado no campeão selecionado.
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleExportJson}
                  className="w-full py-1.5 rounded bg-[#c89b3c]/20 border border-[#c89b3c] text-[11px] font-semibold text-[#f0e6d2] cursor-pointer"
                >
                  Gerar JSON de Calibração
                </button>
              </>
            )}

            {/* TAB 6: TELEMETRIA & ESTADOS */}
            {activeTab === 'telemetria' && (
              <>
                <div className="grid grid-cols-2 gap-1.5 font-mono-num">
                  <div className="p-2 rounded bg-[#111924] border border-white/10">
                    <div className="text-[10px] text-[#94a3b8]">DPS (5s)</div>
                    <div className="text-base font-bold text-[#38bdf8]">
                      {dev.telemetry.dps.toFixed(1)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#111924] border border-white/10">
                    <div className="text-[10px] text-[#94a3b8]">Maior Acerto</div>
                    <div className="text-base font-bold text-[#fbbf24]">
                      {Math.round(dev.telemetry.peakHit)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#111924] border border-white/10">
                    <div className="text-[10px] text-[#94a3b8]">Dano Total</div>
                    <div className="text-sm font-bold text-[#f0e6d2]">
                      {Math.round(dev.telemetry.totalDamage)}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#111924] border border-white/10">
                    <div className="text-[10px] text-[#94a3b8]">Acertos</div>
                    <div className="text-sm font-bold text-[#22c55e]">
                      {dev.telemetry.hitCount}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={actions.resetTelemetry}
                  className="w-full py-1.5 rounded bg-[#121c29] border border-white/15 hover:border-[#38bdf8] text-[11px] text-[#cbd5e1] cursor-pointer"
                >
                  Resetar Métricas de Dano
                </button>

                {/* Status / CC Injector */}
                <div className="p-2.5 rounded-lg bg-[#111924] border border-white/10 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#e879f9]">
                    Injetar Efeito no Alvo Mais Próximo
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['stun', 'Atordoar (2.2s)'],
                        ['root', 'Enraizar (2.2s)'],
                        ['airborne', 'No Ar (Knockup)'],
                        ['slow', 'Lentidão 50%'],
                        ['drowsy', 'Sonolência (Ariana)'],
                        ['sleep', 'Adormecer (2.4s)'],
                        ['shred', 'Quebra RM (-22)'],
                        ['bleed', 'Sangramento x3'],
                        ['shield', 'Escudo (+450)'],
                        ['clear', 'Limpar Estados'],
                      ] as const
                    ).map(([kind, label]) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => actions.applyStatusToTarget(kind)}
                        className={`px-2 py-1 rounded border text-[10px] cursor-pointer ${
                          kind === 'clear'
                            ? 'bg-[#241317] border-[#ef4444]/40 text-[#fca5a5]'
                            : 'bg-[#0c131d] border-white/10 hover:border-[#c89b3c] text-[#cbd5e1]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Hit Log */}
                <div className="p-2 rounded-lg bg-[#111924] border border-white/10">
                  <div className="text-[11px] font-semibold text-[#c89b3c] mb-1.5">
                    Log de Acertos Recentes
                  </div>
                  {dev.telemetry.recentHits.length === 0 ? (
                    <div className="text-[10px] text-[#94a3b8]">
                      Cause dano a um boneco ou campeão para registrar golpes.
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-40 overflow-y-auto font-mono-num text-[10px]">
                      {dev.telemetry.recentHits.map((hit) => (
                        <div
                          key={hit.id}
                          className="px-1.5 py-1 rounded bg-[#0c131d] border border-white/5 flex items-center justify-between gap-2"
                        >
                          <div className="truncate">
                            <span className="text-[#f0e6d2]">{hit.targetName}</span>
                            <span
                              className={`ml-1.5 ${
                                hit.damageType === 'Mágico' ? 'text-[#c084fc]' : 'text-[#fb923c]'
                              }`}
                            >
                              {hit.damageType}
                            </span>
                          </div>
                          <div className="shrink-0 flex items-center gap-1">
                            <span className="text-[#64748b]">
                              {Math.round(hit.raw)}→
                            </span>
                            <span className="font-bold text-[#f0e6d2]">
                              {Math.round(hit.final)}
                            </span>
                            <span
                              className={`px-1 rounded text-[9px] ${
                                hit.isCrit
                                  ? 'bg-[#ef4444]/25 text-[#fca5a5]'
                                  : hit.isAbility
                                  ? 'bg-[#38bdf8]/20 text-[#7dd3fc]'
                                  : 'bg-white/10 text-[#cbd5e1]'
                              }`}
                            >
                              {hit.isCrit ? 'CRIT' : hit.isAbility ? 'HAB' : 'AA'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Inline Copyable JSON Box */}
            {exportedJson !== null && (
              <div className="p-2.5 rounded-lg bg-[#090e14] border border-[#c89b3c]/50 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#c89b3c]">JSON de Calibração</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="px-2 py-0.5 rounded bg-[#c89b3c] text-[#090e14] font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedNotice ? 'Copiado!' : 'Copiar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportedJson(null)}
                      className="px-2 py-0.5 rounded bg-[#121c29] text-[#94a3b8] text-[10px] cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  value={exportedJson}
                  rows={6}
                  className="w-full p-1.5 rounded bg-[#0c131d] border border-white/10 font-mono-num text-[10px] text-[#cbd5e1]"
                />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
