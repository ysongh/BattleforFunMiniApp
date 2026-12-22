import { useEffect, useMemo } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import { type EnemyRange, canActAfterMoving, inAttackRange } from '../lib/grid';

interface Props {
  range: EnemyRange;
  movement: [number, number][];
}

// A single transparent ground plane follows the board through camera rotation
// and zoom. Hatching leaves the blue of legal moves visible underneath.
function rangeTexture({ counts, source }: EnemyRange, movement: Props['movement']) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = counts.length * size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const moves = new Set(movement.map(([x, y]) => y * counts.length + x));
  const mobileSource = source && canActAfterMoving(source) ? source : null;

  for (const [y, row] of counts.entries()) {
    for (const [x, count] of row.entries()) {
      if (!count) continue;
      const overlap = count > 1;
      const movable = moves.has(y * counts.length + x);
      const direct = mobileSource && inAttackRange(mobileSource, x, y);
      ctx.save();
      ctx.translate(x * size, y * size);
      // Keep the actual weapon range distinct inside the larger move-and-fire area.
      if (direct) {
        ctx.fillStyle = movable ? '#ff8c0038' : '#ff8c008c';
        ctx.fillRect(0, 0, size, size);
        ctx.lineWidth = 5;
        ctx.strokeStyle = movable ? '#ffbb40' : '#ef6700';
        ctx.strokeRect(2.5, 2.5, size - 5, size - 5);
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      ctx.rect(0, 0, size, size);
      ctx.clip();
      if (!movable) {
        ctx.fillStyle = overlap ? '#ff452f50' : '#ff9a163d';
        ctx.fillRect(0, 0, size, size);
      }
      ctx.strokeStyle = movable ? (overlap ? '#ff654b' : '#ffb641') : (overlap ? '#ce2f23a6' : '#e8700e99');
      ctx.lineWidth = movable ? 4 : 3;
      ctx.beginPath();
      for (let i = -size; i < size; i += size / 3) {
        ctx.moveTo(i, size);
        ctx.lineTo(i + size, 0);
        if (overlap) {
          ctx.moveTo(i, 0);
          ctx.lineTo(i + size, size);
        }
      }
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = movable ? '#93c5fd' : '#78350980';
      ctx.strokeRect(0, 0, size, size);

      // Outline the outside of the whole area, leaving shared edges thin.
      ctx.beginPath();
      if (!counts[y - 1]?.[x]) ctx.rect(0, 0, size, 4);
      if (!counts[y + 1]?.[x]) ctx.rect(0, size - 4, size, 4);
      if (!row[x - 1]) ctx.rect(0, 0, 4, size);
      if (!row[x + 1]) ctx.rect(size - 4, 0, 4, size);
      ctx.fillStyle = overlap ? '#e33220' : '#ff7600';
      ctx.fill();
      ctx.restore();
    }
  }
  if (source) {
    const [x, y] = source.position;
    ctx.beginPath();
    ctx.arc((x + 0.5) * size, (y + 0.5) * size, size * 0.44, 0, 2 * Math.PI);
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = '#ffcb56';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export default function EnemyRangeOverlay({ range, movement }: Props) {
  const texture = useMemo(() => rangeTexture(range, movement), [range, movement]);
  useEffect(() => () => texture?.dispose(), [texture]);
  const n = range.counts.length;
  const center = (n - 1) / 2;
  if (!texture) return null;
  return (
    <mesh position={[center, 0.082, center]} rotation-x={-Math.PI / 2} renderOrder={1}>
      <planeGeometry args={[n, n]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
