import { useEffect, useRef } from 'react';

const SIZE = 270;
const CENTER = SIZE / 2;
const JOIN_AT = .275;
const SETTLE_AT = .395;
const FADE_AT = .47;

function drawCore(ctx: CanvasRenderingContext2D, progress: number, opacity: number) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.translate(CENTER, CENTER);
  ctx.globalAlpha = opacity;

  // The two lobes share one outline. The waist opens as the sides pull in.
  const lobe = 47 * (1 - progress);
  const waist = 6 + 44 * progress;
  const inner = 21 * (1 - progress);
  const edge = lobe + 50;
  ctx.beginPath();
  ctx.moveTo(0, -waist);
  ctx.bezierCurveTo(inner, -waist, lobe * .38, -50, lobe, -50);
  ctx.bezierCurveTo(lobe + 27.6, -50, edge, -27.6, edge, 0);
  ctx.bezierCurveTo(edge, 27.6, lobe + 27.6, 50, lobe, 50);
  ctx.bezierCurveTo(lobe * .38, 50, inner, waist, 0, waist);
  ctx.bezierCurveTo(-inner, waist, -lobe * .38, 50, -lobe, 50);
  ctx.bezierCurveTo(-lobe - 27.6, 50, -edge, 27.6, -edge, 0);
  ctx.bezierCurveTo(-edge, -27.6, -lobe - 27.6, -50, -lobe, -50);
  ctx.bezierCurveTo(-lobe * .38, -50, -inner, -waist, 0, -waist);
  ctx.closePath();

  const material = ctx.createLinearGradient(-edge, 0, edge, 0);
  material.addColorStop(0, '#bd6c42');
  material.addColorStop(.23, '#ffc278');
  material.addColorStop(.5, '#fff0cd');
  material.addColorStop(.77, '#91d9ff');
  material.addColorStop(1, '#3973a7');
  ctx.fillStyle = material;
  ctx.shadowColor = '#ffd397';
  ctx.shadowBlur = 12 + progress * 14;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.clip();
  const core = ctx.createRadialGradient(0, -12, 2, 0, 0, 65);
  core.addColorStop(0, 'rgba(255, 252, 236, .98)');
  core.addColorStop(.32, 'rgba(255, 239, 194, .72)');
  core.addColorStop(1, 'rgba(255, 234, 184, 0)');
  ctx.globalAlpha *= .28 + progress * .72;
  ctx.fillStyle = core;
  ctx.fillRect(-edge, -50, edge * 2, 100);
  ctx.restore();
}

export default function FusionCore({ duration }: { duration: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const start = performance.now();
    let frame = 0;
    function animate(now: number) {
      if (!ctx) return;
      const phase = (now - start) / duration;
      if (phase >= FADE_AT) {
        ctx.clearRect(0, 0, SIZE, SIZE);
        return;
      }
      if (phase >= JOIN_AT) {
        const t = Math.min(1, (phase - JOIN_AT) / (SETTLE_AT - JOIN_AT));
        const progress = t * t * (3 - 2 * t);
        const opacity = Math.min(1, (phase - JOIN_AT) / .012, (FADE_AT - phase) / .055);
        drawCore(ctx, progress, opacity);
      }
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [duration]);

  return <canvas ref={canvas} className="launch-intro__fusion" width={SIZE} height={SIZE}/>;
}
