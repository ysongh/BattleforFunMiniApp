import {
  IconArrowRight,
  IconBolt,
  IconCheck,
  IconClock,
  IconMap2,
  IconRobot,
  IconShield,
  IconSparkles,
  IconTarget,
  IconWorld,
} from '@tabler/icons-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import LocationPicker, { PRESETS } from '../components/LocationPicker';
import { AP_REGEN_INTERVAL, COOLDOWN_DURATION } from '../lib/constants';

type AIDifficulty = 'easy' | 'medium' | 'hard';
type MapSize = 10 | 15 | 20;

const DIFFICULTIES: { id: AIDifficulty; label: string; detail: string }[] = [
  { id: 'easy', label: 'Easy', detail: 'Cadet' },
  { id: 'medium', label: 'Medium', detail: 'Tactical' },
  { id: 'hard', label: 'Hard', detail: 'Veteran' },
];

const MAP_SIZES: { size: MapSize; label: string; area: string }[] = [
  { size: 10, label: '10×10', area: '150 m' },
  { size: 15, label: '15×15', area: '225 m' },
  { size: 20, label: '20×20', area: '300 m' },
];

const Lobby = () => {
  const navigate = useNavigate();
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('medium');
  const [mapSize, setMapSize] = useState<MapSize>(10);
  const [battleLocation, setBattleLocation] = useState<[number, number]>([-73.9712, 40.7831]);

  const selectedPreset = PRESETS.find(
    preset => Math.abs(preset.lng - battleLocation[0]) < 0.00001 && Math.abs(preset.lat - battleLocation[1]) < 0.00001,
  );
  const locationLabel = selectedPreset?.name ?? 'Custom location';

  const handleStartGame = () => {
    navigate('/game', {
      state: {
        isAIEnabled: true,
        aiDifficulty,
        battleLocation,
        mapSize,
      },
    });
  };

  return (
    <div className="tactical-grid min-h-screen overflow-x-hidden text-slate-100">
      <header className="border-b border-slate-800/80 bg-[#070b12]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="relative grid h-10 w-10 place-items-center overflow-hidden rounded-xl border border-cyan-400/25 bg-cyan-400/10 text-sm font-black tracking-tight text-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.1)]">
              BF
              <span className="absolute inset-x-1 bottom-1 h-px bg-gradient-to-r from-transparent via-cyan-300/80 to-transparent" />
            </div>
            <div>
              <p className="text-sm font-extrabold tracking-tight text-white sm:text-base">Battle for Fun</p>
              <p className="hud-label mt-1">Tactical command</p>
            </div>
          </div>

          <div className="hidden items-center gap-2 rounded-full border border-emerald-400/15 bg-emerald-400/5 px-3 py-1.5 sm:flex">
            <span className="radar-pulse h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300">Systems online</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-10 pt-8 sm:px-6 sm:pt-10 lg:px-8 lg:pb-14">
        <div className="mb-7 max-w-3xl">
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-cyan-300">
            <IconSparkles size={15} aria-hidden="true" />
            New skirmish
          </div>
          <h1 className="text-balance text-3xl font-black tracking-[-0.035em] text-white sm:text-4xl lg:text-5xl">
            Choose your ground. <span className="text-slate-500">Command the outcome.</span>
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">
            Drop into any real-world location, configure the battlefield, and lead Red against a live AI commander.
          </p>
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.75fr)] lg:gap-6">
          <section className="hud-panel min-w-0 overflow-hidden rounded-2xl" aria-labelledby="location-heading">
            <div className="flex flex-col gap-3 border-b border-slate-700/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-400/10 text-xs font-black text-cyan-300">
                  01
                </span>
                <div className="min-w-0">
                  <h2 id="location-heading" className="font-bold text-white">Select the battle zone</h2>
                  <p className="mt-0.5 text-xs text-slate-400">Click the map, drag the marker, or use a quick deployment point.</p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-start rounded-full border border-slate-700/70 bg-slate-950/45 px-3 py-1.5 text-xs text-slate-300 sm:self-auto">
                <IconWorld size={14} className="text-cyan-300" aria-hidden="true" />
                Real-world terrain
              </div>
            </div>
            <div className="p-3 sm:p-4">
              <LocationPicker value={battleLocation} onChange={setBattleLocation} />
            </div>
          </section>

          <div className="space-y-5">
            <section className="hud-panel rounded-2xl p-4 sm:p-5" aria-labelledby="forces-heading">
              <div className="mb-5 flex items-start gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-400/10 text-xs font-black text-cyan-300">
                  02
                </span>
                <div>
                  <h2 id="forces-heading" className="font-bold text-white">Configure the conflict</h2>
                  <p className="mt-0.5 text-xs leading-5 text-slate-400">You command Red. Blue is controlled by the AI.</p>
                </div>
              </div>

              <fieldset>
                <legend className="hud-label mb-2.5 flex items-center gap-2">
                  <IconRobot size={14} aria-hidden="true" /> AI difficulty
                </legend>
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="AI difficulty">
                  {DIFFICULTIES.map(option => {
                    const active = aiDifficulty === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setAiDifficulty(option.id)}
                        className={`focus-ring relative min-h-20 rounded-xl border px-2 py-3 text-center transition duration-200 ${
                          active
                            ? 'border-blue-400/70 bg-blue-500/15 shadow-[inset_0_0_18px_rgba(59,130,246,0.08)]'
                            : 'border-slate-700/70 bg-slate-950/35 hover:border-slate-600 hover:bg-slate-800/60'
                        }`}
                      >
                        {active && (
                          <span className="absolute right-1.5 top-1.5 grid h-4 w-4 place-items-center rounded-full bg-blue-400 text-slate-950">
                            <IconCheck size={11} stroke={3} aria-hidden="true" />
                          </span>
                        )}
                        <span className={`block text-sm font-bold ${active ? 'text-blue-200' : 'text-slate-200'}`}>
                          {option.label}
                        </span>
                        <span className="mt-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          {option.detail}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="mt-5">
                <legend className="hud-label mb-2.5 flex items-center gap-2">
                  <IconMap2 size={14} aria-hidden="true" /> Battlefield size
                </legend>
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Battlefield size">
                  {MAP_SIZES.map(option => {
                    const active = mapSize === option.size;
                    return (
                      <button
                        key={option.size}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setMapSize(option.size)}
                        className={`focus-ring min-h-16 rounded-xl border px-2 py-2.5 transition duration-200 ${
                          active
                            ? 'border-cyan-400/65 bg-cyan-400/10 text-cyan-200'
                            : 'border-slate-700/70 bg-slate-950/35 text-slate-300 hover:border-slate-600 hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="block text-sm font-extrabold tabular-nums">{option.label}</span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-slate-500">{option.area} wide</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </section>

            <section className="hud-panel rounded-2xl p-4 sm:p-5" aria-labelledby="briefing-heading">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <p className="hud-label mb-1.5">Mission briefing</p>
                  <h2 id="briefing-heading" className="font-bold text-white">Standard engagement</h2>
                </div>
                <IconShield size={23} className="text-emerald-300" aria-hidden="true" />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-slate-700/60 bg-slate-950/35 p-2.5">
                  <IconTarget size={14} className="mb-2 text-rose-400" aria-hidden="true" />
                  <p className="text-sm font-extrabold tabular-nums text-white">$1,000</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">Starting funds</p>
                </div>
                <div className="rounded-xl border border-slate-700/60 bg-slate-950/35 p-2.5">
                  <IconClock size={14} className="mb-2 text-amber-300" aria-hidden="true" />
                  <p className="text-sm font-extrabold tabular-nums text-white">{COOLDOWN_DURATION / 1000}s</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">Unit cooldown</p>
                </div>
                <div className="rounded-xl border border-slate-700/60 bg-slate-950/35 p-2.5">
                  <IconBolt size={14} className="mb-2 text-cyan-300" aria-hidden="true" />
                  <p className="text-sm font-extrabold tabular-nums text-white">+1 / {AP_REGEN_INTERVAL / 1000}s</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">AP recovery</p>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-slate-700/60 bg-slate-950/45 p-3">
                <div className="flex items-start gap-3">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-100">{locationLabel}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {aiDifficulty[0].toUpperCase() + aiDifficulty.slice(1)} AI · {mapSize}×{mapSize} grid · Red command
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleStartGame}
                className="focus-ring group mt-4 flex min-h-12 w-full items-center justify-between rounded-xl bg-emerald-400 px-4 py-3 text-sm font-black text-emerald-950 shadow-[0_12px_30px_rgba(52,211,153,0.16)] transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-300 active:translate-y-0"
              >
                <span>Deploy forces</span>
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-950/10 transition-transform group-hover:translate-x-0.5">
                  <IconArrowRight size={17} stroke={2.5} aria-hidden="true" />
                </span>
              </button>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Lobby;
