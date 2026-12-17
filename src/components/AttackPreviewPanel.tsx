import { IconArrowBackUp, IconArrowRight, IconChevronLeft, IconChevronRight, IconShieldCheck, IconSkull, IconTarget } from '@tabler/icons-react';
import type { AttackPreview, Unit } from '../types/game';

interface Props {
  previews: AttackPreview[];
  active: AttackPreview;
  onPreview: (unitId: string) => void;
}

function DamageRow({ unit, remaining, damage, counter = false }: {
  unit: Unit;
  remaining: number;
  damage: number;
  counter?: boolean;
}) {
  const lethal = remaining === 0;
  const label = counter ? 'Counter' : unit.type;
  return (
    <div>
      <div className="flex items-center gap-2 text-xs font-bold">
        <span className="flex flex-1 items-center gap-1 whitespace-nowrap">
          {counter && <IconArrowBackUp size={14} className="text-amber-300" aria-hidden="true" />}
          {label}
          {counter && <span className="sr-only">against your {unit.type}</span>}
        </span>
        {lethal ? (
          <span className="flex items-center gap-1 text-rose-300">
            <IconSkull size={14} aria-hidden="true" />
            {counter ? `${unit.type} lost` : 'Destroyed'}
          </span>
        ) : (
          <span className="flex items-center gap-1">
            <span className="text-slate-400">{unit.health}</span>
            <IconArrowRight size={12} className="text-slate-400" aria-hidden="true" />
            <span className="sr-only">to</span>
            {remaining} HP
          </span>
        )}
        <span className={`min-w-10 rounded px-1 py-0.5 text-center font-black ${counter
          ? 'bg-amber-400/15 text-amber-200' : 'bg-rose-400/20 text-rose-200'}`}>
          −{damage}
        </span>
      </div>
      <div className="mt-1 flex h-1 overflow-hidden rounded-full bg-slate-700" aria-hidden="true">
        <div className="bg-emerald-300" style={{ width: `${remaining}%` }} />
        <div
          className={counter ? 'bg-amber-400' : 'bg-rose-500'}
          style={{ width: `${damage}%`, backgroundImage: 'repeating-linear-gradient(115deg, transparent 0 3px, #02061766 3px 5px)' }}
        />
      </div>
    </div>
  );
}

export default function AttackPreviewPanel({ previews, active, onPreview }: Props) {
  const { defender, attacker, damage, counterDamage, defenderHP, attackerHP } = active;
  const index = previews.indexOf(active);
  const cycle = (step: number) => onPreview(previews[(index + step + previews.length) % previews.length].defender.id);
  const button = 'focus-ring pointer-events-auto grid size-8 place-items-center rounded-lg bg-slate-700/75 text-white hover:bg-slate-600';
  return (
    <section
      aria-label="Attack preview"
      className="pointer-events-none absolute left-3 top-3 z-20 w-[264px] max-w-[calc(100%-1.5rem)] rounded-xl border border-white/15 bg-slate-950/90 px-3 pb-2.5 pt-1.5 tabular-nums text-white shadow-xl backdrop-blur-md"
    >
      <div className="mb-1 flex min-h-6 items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.12em] text-cyan-300">
          <IconTarget size={15} aria-hidden="true" /> Attack preview
        </h3>
        {previews.length > 1 && (
          <div className="flex items-center gap-1 text-[11px] font-bold">
            <button type="button" className={button} aria-label="Preview previous target" onClick={() => cycle(-1)}>
              <IconChevronLeft size={16} aria-hidden="true" />
            </button>
            {index + 1}/{previews.length}
            <button type="button" className={button} aria-label="Preview next target" onClick={() => cycle(1)}>
              <IconChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div className="space-y-1.5" aria-live="polite" aria-atomic="true">
        <span className="sr-only">Target at {defender.position[0] + 1}, {defender.position[1] + 1}</span>
        <DamageRow unit={defender} remaining={defenderHP} damage={damage} />
        {counterDamage > 0 ? (
          <DamageRow unit={attacker} remaining={attackerHP} damage={counterDamage} counter />
        ) : (
          <p className="flex h-7 items-center gap-1.5 text-xs font-bold text-emerald-300">
            <IconShieldCheck size={15} aria-hidden="true" /> No counterattack
            <span className="ml-auto text-slate-300">Your HP <strong className="text-white">{attackerHP}</strong></span>
          </p>
        )}
        {defender.passenger && defenderHP === 0 && (
          <p className="text-xs font-bold text-rose-200">Infantry aboard will also be lost</p>
        )}
      </div>
    </section>
  );
}
