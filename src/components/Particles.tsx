import { useEffect, useRef } from 'react';
import { element, spectralColor } from '../data/elements';
import { particleScale } from '../game/visuals';
interface Particle { x: number; y: number; vx: number; vy: number; z: number; }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string; }
interface Ring { x: number; y: number; life: number; radius: number; color: string; }
interface ParticleProps { count: number; mix: number[]; speed: number; reduced: boolean; active: boolean; flash: number; flashElement: number; }
const MAX_SPARKS = 48;
const EFFECT_LIFE = .24;

export default function Particles(props: ParticleProps) {
  const { mix } = props;
  const canvas = useRef<HTMLCanvasElement>(null), current = useRef(props);
  current.current = props;
  useEffect(() => {
    const el = canvas.current!, context = el.getContext('2d'); if (!context) return;
    const ctx: CanvasRenderingContext2D = context;
    let width = 320, frame = 0, last = 0, lastFlash = current.current.flash, lastSpark = -Infinity;
    const particles: Particle[] = [];
    const sparks: Spark[] = [];
    const rings: Ring[] = [];
    function burst(x: number, y: number, z: number, radius: number) {
      const color = spectralColor(z);
      if (rings.length >= 10) rings.shift();
      rings.push({ x, y, life: EFFECT_LIFE, radius, color });
      const count = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) {
        if (sparks.length >= MAX_SPARKS) sparks.shift();
        const angle = (i + Math.random()) * 2 * Math.PI / count;
        const speed = 32 + Math.random() * 50;
        sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: EFFECT_LIFE, color });
      }
    }
    const resize = new ResizeObserver(entries => { width = entries[0].contentRect.width; particles.length = 0; const dpr = Math.min(2, window.devicePixelRatio || 1); el.width = width * dpr; el.height = width * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }); resize.observe(el);
    function draw(time: number) {
      const s = current.current, dt = Math.min(.035, (time - last) / 1000 || 0); last = time;
      const radius = width * .45, mid = width / 2, baseRadius = Math.max(7.5, Math.min(10, width / 26));
      const size = (z: number) => baseRadius * particleScale(z);
      const largest = Math.max(...s.mix.map(size));
      // Keep representative particles legible in small viewports; economic samples are independent.
      const visibleLimit = Math.min(60, Math.max(2, Math.floor(radius * radius / (largest * largest) * .32)));
      const n = Math.min(visibleLimit, Math.max(2, s.count));
      while (particles.length < n) {
        const z = s.mix[particles.length % s.mix.length] || 1, r = size(z);
        let x = 0, y = 0;
        for (let attempt = 0; attempt < 40; attempt++) {
          const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * Math.max(0, radius - r - 2);
          x = Math.cos(a) * d; y = Math.sin(a) * d;
          if (particles.every(p => Math.hypot(p.x - x, p.y - y) >= (r + size(p.z)) * 1.1)) break;
        }
        particles.push({ x, y, vx: (Math.random() - .5) * 45, vy: (Math.random() - .5) * 45, z });
      }
      particles.length = n;
      ctx.clearRect(0, 0, width, width);
      const glow = ctx.createRadialGradient(mid, mid, 0, mid, mid, radius); glow.addColorStop(0, 'rgba(99,143,163,.10)'); glow.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, width, width);
      if (s.reduced) sparks.length = rings.length = 0;
      if (s.flash !== lastFlash) {
        lastFlash = s.flash;
        if (!s.reduced) burst(mid, mid, s.flashElement, Math.max(baseRadius, radius * .26));
      }
      for (let i = 0; i < n; i++) {
        const p = particles[i]; p.z = s.mix[i % s.mix.length] || 1;
        const r = size(p.z);
        if (s.active && !s.reduced) { const v = Math.min(3, 1 + s.speed * .08); p.x += p.vx * dt * v; p.y += p.vy * dt * v;
          const dist = Math.hypot(p.x, p.y); if (dist > radius - r) { const nx = p.x / dist, ny = p.y / dist, dot = p.vx * nx + p.vy * ny; p.vx -= 2 * dot * nx; p.vy -= 2 * dot * ny; p.x = nx * (radius - r - 1); p.y = ny * (radius - r - 1); }
        }
        if (s.active && !s.reduced) for (let j = 0; j < i; j++) {
          const other = particles[j], dx = p.x - other.x, dy = p.y - other.y, distance = Math.hypot(dx, dy), contact = r + size(other.z);
          if (distance > 0 && distance < contact) {
            const nx = dx / distance, ny = dy / distance, approach = (p.vx - other.vx) * nx + (p.vy - other.vy) * ny;
            if (approach < 0) { p.vx -= approach * nx; p.vy -= approach * ny; other.vx += approach * nx; other.vy += approach * ny; }
            p.x += nx * (contact - distance) * .5; p.y += ny * (contact - distance) * .5;
            other.x -= nx * (contact - distance) * .5; other.y -= ny * (contact - distance) * .5;
            if (approach < 0 && time - lastSpark >= 42) {
              lastSpark = time;
              burst(mid + (p.x + other.x) / 2, mid + (p.y + other.y) / 2, Math.max(p.z, other.z), r);
            }
          }
        }
        const x = mid + p.x, y = mid + p.y;
        const color = element(p.z).color;
        ctx.shadowColor = color; ctx.shadowBlur = 10;
        const sphere = ctx.createRadialGradient(x - r * .3, y - r * .35, 0, x, y, r); sphere.addColorStop(0, '#f5f7f5'); sphere.addColorStop(.28, color); sphere.addColorStop(1, '#18272d');
        ctx.fillStyle = sphere; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
        const symbol = element(p.z).symbol;
        ctx.font = `600 ${r * (symbol.length > 1 ? 1.02 : 1.3)}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(5,15,20,.95)'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
        ctx.strokeText(symbol, x, y, r * 1.65);
        ctx.fillStyle = '#f3f0e6'; ctx.fillText(symbol, x, y, r * 1.65);
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.life -= dt;
        if (ring.life <= 0) { rings.splice(i, 1); continue; }
        const alpha = ring.life / EFFECT_LIFE;
        ctx.globalAlpha = alpha * .55;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.radius * (2.7 - 2 * alpha), 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const spark = sparks[i];
        spark.life -= dt;
        if (spark.life <= 0) { sparks.splice(i, 1); continue; }
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        ctx.globalAlpha = spark.life / EFFECT_LIFE;
        ctx.fillStyle = spark.color;
        ctx.beginPath();
        ctx.arc(spark.x, spark.y, .7 + ctx.globalAlpha * 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); };
  }, []);
  return <canvas ref={canvas} className="particle-canvas" aria-label={`代表性粒子示意；展示元素：${mix.map(z => element(z).symbol).join('、')}。粒子大小用于辨认，不表示真实原子半径。`} />;
}
