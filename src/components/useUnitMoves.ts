import { useCallback, useEffect, useState } from 'react';
import { type ActiveMoves, createMove, type UnitMove } from '../lib/movement';
import type { Unit } from '../types/game';

// Logical moves commit immediately. Only the presentation is time-dependent.
export function useUnitMoves() {
  const [moves, setMoves] = useState<ActiveMoves>({});

  const animateMove = useCallback((unit: Unit, path: UnitMove['path']) => {
    if (path.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const move = createMove(unit, path, performance.now());
    setMoves(current => ({ ...current, [unit.id]: move }));
  }, []);

  const finishMove = useCallback((id: string) => {
    setMoves(current => {
      if (!current[id]) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  useEffect(() => {
    const timers = Object.entries(moves).map(([id, move]) =>
      window.setTimeout(() => finishMove(id), move.start + move.duration - performance.now()),
    );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [moves, finishMove]);

  return { moves, animateMove, finishMove };
}
