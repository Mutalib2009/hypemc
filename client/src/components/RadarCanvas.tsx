import React, { useEffect, useRef } from 'react';
import type { RadarEntitySnapshot } from '@shared/types';

interface RadarCanvasProps {
  entities: RadarEntitySnapshot[];
  yaw: number;
  range?: number;
  size?: number;
}

export const RadarCanvas: React.FC<RadarCanvasProps> = ({ entities, yaw, range = 48, size = 300 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const maxR = size / 2 - 14;

    // Clear obsidian radar disc
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.92)';
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 6, 0, Math.PI * 2);
    ctx.fill();

    // Concentric range rings
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75, 1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshair
    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy);
    ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR);
    ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    // Cardinal labels
    ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, cy - maxR - 2);
    ctx.fillText('S', cx, cy + maxR + 10);
    ctx.fillText('W', cx - maxR - 8, cy + 3);
    ctx.fillText('E', cx + maxR + 8, cy + 3);

    // Bot facing cone
    const heading = -yaw - Math.PI / 2;
    ctx.fillStyle = 'rgba(6, 182, 212, 0.14)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, maxR * 0.55, heading - 0.35, heading + 0.35);
    ctx.closePath();
    ctx.fill();

    // Entities
    for (const ent of entities) {
      if (ent.distance > range) continue;
      const sx = cx + (ent.x / range) * maxR;
      const sy = cy + (ent.z / range) * maxR;
      const color =
        ent.kind === 'player' ? '#06B6D4' : ent.kind === 'hostile' ? '#EF4444' : '#10B981';

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, ent.kind === 'player' ? 4.5 : 3.5, 0, Math.PI * 2);
      ctx.fill();

      if (ent.kind === 'player' || ent.distance < 18) {
        ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(ent.name, sx + 6, sy + 3);
      }
    }

    // Center bot marker
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#06B6D4';
    ctx.lineWidth = 2;
    ctx.stroke();
  }, [entities, yaw, range, size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className="mx-auto block select-none"
      aria-label="2D Canlı Radar"
    />
  );
};
