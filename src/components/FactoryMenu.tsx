import { IconBolt, IconCash, IconChevronRight, IconClock, IconLock, IconX } from '@tabler/icons-react';
import { useLayoutEffect, useRef } from 'react';
import { COOLDOWN_DURATION, UNIT_COSTS, UNIT_TYPES } from '../lib/constants';
import type { UnitType } from '../types/game';
import './FactoryMenu.css';

// Frames in factory-models.webp are renders of the Red team's board pieces.
const units: Record<UnitType, { frame: number; role: string }> = {
  Infantry: { frame: 0, role: 'Captures cities' },
  Tank: { frame: 1, role: 'Heavy armor' },
  Artillery: { frame: 2, role: `Fires up to ${UNIT_TYPES.Artillery.attackRange} tiles` },
  Chopper: { frame: 3, role: 'Flies over terrain' },
  'Support Truck': { frame: 4, role: 'Heals and carries Infantry' },
};

interface FactoryMenuProps {
  screenX: number;
  screenY: number;
  funds: number;
  ap: number;
  onBuy: (type: UnitType) => void;
  onDismiss: () => void;
}

export default function FactoryMenu({ screenX, screenY, funds, ap, onBuy, onDismiss }: FactoryMenuProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const noFunds = funds < Math.min(...Object.values(UNIT_COSTS));

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector('h2')?.focus({ preventScroll: true });
    // Keep the factory visible when there's space above or below the click.
    // The mobile sheet ignores these coordinates.
    const position = () => {
      const { offsetWidth: width, offsetHeight: height } = dialog;
      const edge = 12;
      const maxTop = window.innerHeight - height - edge;
      const maxLeft = window.innerWidth - width - edge;
      let left = screenX - width / 2;
      let top = screenY + 24;
      if (top > maxTop) {
        top = screenY - height - 24;
        if (top < edge) {
          left = screenX + 40 <= maxLeft ? screenX + 40 : screenX - width - 40;
          top = screenY - height / 2;
        }
      }
      dialog.style.setProperty('--left', `${Math.max(edge, Math.min(maxLeft, left))}px`);
      dialog.style.setProperty('--top', `${Math.max(edge, Math.min(maxTop, top))}px`);
    };
    position();
    window.addEventListener('resize', position);
    return () => {
      window.removeEventListener('resize', position);
      dialog.close();
    };
  }, [screenX, screenY]);

  return (
    <dialog
      ref={ref}
      className="factory-menu"
      aria-labelledby="factory-menu-heading"
      aria-describedby="factory-cost"
      onCancel={onDismiss}
      onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}
      onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.factory-unit:enabled'));
        if (!options.length) return;
        event.preventDefault();
        const index = options.findIndex(button => button === document.activeElement);
        const next = event.key === 'ArrowDown' ? index + 1 : index <= 0 ? options.length - 1 : index - 1;
        options[next % options.length].focus();
      }}
    >
      <header className="factory-header relative flex shrink-0 items-center overflow-hidden">
        <div className="relative z-10">
          <h2 id="factory-menu-heading" tabIndex={-1} className="text-xl font-black tracking-tight text-white outline-none">
            Factory orders
          </h2>
          <div className="mt-1.5 flex items-center gap-4 text-sm font-extrabold tabular-nums">
            <span className="flex items-center gap-1.5 text-emerald-300">
              <IconCash size={17} aria-hidden="true" />
              <span className="sr-only">Available funds</span>${funds.toLocaleString('en-US')}
            </span>
            <span className="flex items-center gap-1 text-amber-300">
              <IconBolt size={16} fill="currentColor" aria-hidden="true" />{ap} AP
            </span>
          </div>
        </div>
        <span className="factory-art factory-building" aria-hidden="true" />
        <button type="button" className="factory-close focus-ring" aria-label="Cancel" title="Close factory orders" onClick={onDismiss}>
          <IconX size={18} stroke={2.5} aria-hidden="true" />
        </button>
      </header>

      <div className="factory-list thin-scrollbar flex min-h-0 flex-col gap-1.5 overflow-y-auto overscroll-contain p-3">
        {(Object.keys(units) as UnitType[]).map(type => {
          const { frame, role } = units[type];
          const cost = UNIT_COSTS[type];
          const shortfall = cost - funds;
          const disabled = ap < 1 || shortfall > 0;
          return (
            <button
              key={type}
              type="button"
              disabled={disabled}
              aria-label={`Produce ${type} for $${cost}`}
              aria-describedby={`factory-role-${frame}`}
              className="factory-unit focus-ring"
              onClick={() => onBuy(type)}
            >
              <span className="factory-art" style={{ backgroundPositionX: `${frame * 20}%` }} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold leading-5">{type}</span>
                <span id={`factory-role-${frame}`} className="block text-[11px] font-medium leading-4 text-slate-300">
                  {shortfall > 0 ? `Need $${shortfall} more` : role}
                </span>
              </span>
              <span className="factory-price">
                ${cost}
                {disabled ? <IconLock size={14} aria-hidden="true" /> : <IconChevronRight size={15} stroke={2.5} aria-hidden="true" />}
              </span>
            </button>
          );
        })}
      </div>

      <footer id="factory-cost" className="factory-cost" aria-live="polite">
        {ap < 1 ? (
          <span className="text-amber-200"><IconBolt size={15} aria-hidden="true" />Waiting for 1 AP to produce a unit</span>
        ) : noFunds ? (
          <span className="text-amber-200"><IconCash size={16} aria-hidden="true" />Capture a city to earn funds</span>
        ) : (
          <>
            <span><IconBolt size={15} className="text-amber-300" aria-hidden="true" />1 AP per unit</span>
            <span><IconClock size={15} className="text-cyan-300" aria-hidden="true" />{COOLDOWN_DURATION / 1000}s cooldown</span>
          </>
        )}
      </footer>
    </dialog>
  );
}
