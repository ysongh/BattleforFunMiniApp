import { IconAlertTriangleFilled, IconRadar, IconX } from '@tabler/icons-react';
import { type EnemyRange, canActAfterMoving } from '../lib/grid';

interface Props {
  range: EnemyRange;
  cooldown: number;
  hovering: boolean;
  onShowAll: () => void;
  onClose: () => void;
}

export default function EnemyRangePanel({ range, cooldown, hovering, onShowAll, onClose }: Props) {
  const { source, attackers, exposed } = range;
  const mobileSource = source && attackers > 0 && canActAfterMoving(source);
  const button = 'focus-ring pointer-events-auto grid size-8 place-items-center rounded-lg bg-slate-700/80 hover:bg-slate-600';
  return (
    <section
      aria-label="Enemy attack range"
      className="pointer-events-none rounded-xl border border-orange-300/40 bg-slate-950/90 px-2.5 py-2 text-white shadow-xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-3">
        <div aria-live="polite">
          <h3 className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.14em] text-orange-300">
            <IconRadar size={14} aria-hidden="true" /> Enemy range
          </h3>
          <p className="mt-0.5 text-xs font-bold tabular-nums">
            {source ? (
              <>{source.type} · {mobileSource
                ? `Move ${source.moveRange} + range ${source.attackRange}`
                : source.attackRange ? `${source.attackRange} tiles` : 'Unarmed'}</>
            ) : `${attackers} ${attackers === 1 ? 'attacker' : 'attackers'}`}
          </p>
        </div>
        {hovering ? (
          <span className="text-[10px] font-semibold text-slate-300">Click to pin</span>
        ) : (
          <div className="flex gap-1">
            {source && (
              <button type="button" className={button} onClick={onShowAll} aria-label="Show all enemy ranges">
                <span className="text-[11px] font-bold">All</span>
              </button>
            )}
            <button type="button" className={button} onClick={onClose} aria-label="Hide enemy range">
              <IconX size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {mobileSource && (
        <div className="mt-1.5 flex gap-3 text-[10px] font-bold text-slate-200">
          <span className="flex items-center gap-1"><i className="range-swatch direct" />In place</span>
          <span className="flex items-center gap-1"><i className="range-swatch" />After moving</span>
        </div>
      )}
      {!source && attackers > 0 && (
        <div className="mt-1.5 flex gap-3 text-[10px] font-bold text-slate-200">
          <span className="flex items-center gap-1"><i className="range-swatch" />1 enemy</span>
          <span className="flex items-center gap-1"><i className="range-swatch overlap" />2+ enemies</span>
        </div>
      )}
      {source && cooldown > 0 && (
        <p className="mt-1 text-[11px] font-bold text-slate-300">Recharging · {cooldown}s</p>
      )}
      {exposed > 0 && (
        <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-amber-300">
          <IconAlertTriangleFilled size={13} aria-hidden="true" />
          {exposed} {exposed === 1 ? 'unit' : 'units'} exposed
        </p>
      )}
    </section>
  );
}
