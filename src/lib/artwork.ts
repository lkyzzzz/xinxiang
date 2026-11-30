/**
 * 心象绘制器
 *
 * 同一套骨架（背景 → 光晕 → 流动曲线 → 粒子 → 中心环），
 * 每种情绪通过 PROFILES 里的 motion 参数改变速度、振幅、粒子运动方式，
 * 再叠加各自的专属图形（脉冲尖刺 / 故障横纹 / 扩散光环）。
 */

import { PROFILES, type Emotion } from "./emotion";

interface Particle {
  x: number;
  y: number;
  size: number;
  speed: number;
  phase: number;
  tint: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rgba(hex: string, alpha: number) {
  const value = parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const particleCache = new Map<string, Particle[]>();

function particlesFor(emotion: Emotion, seed: number, count: number) {
  const key = `${emotion}:${seed}:${count}`;
  const cached = particleCache.get(key);
  if (cached) return cached;

  const random = mulberry32((seed * 2654435761 + count * 97) >>> 0);
  const list: Particle[] = Array.from({ length: count }, () => ({
    x: random(),
    y: random(),
    size: 0.6 + random() * 2.6,
    speed: 0.35 + random() * 0.9,
    phase: random() * Math.PI * 2,
    tint: Math.floor(random() * 3),
  }));

  particleCache.set(key, list);
  if (particleCache.size > 24) {
    const oldest = particleCache.keys().next().value;
    if (oldest) particleCache.delete(oldest);
  }
  return list;
}

export function renderArtwork(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  /** 毫秒 */
  elapsed: number,
  emotion: Emotion,
  seed: number,
) {
  if (width <= 0 || height <= 0) return;

  const profile = PROFILES[emotion];
  const { motion, palette } = profile;
  const [c0, c1, c2] = palette;
  const t = (elapsed / 1000) * motion.speed;

  const cx = width / 2;
  const cy = height / 2;
  const base = Math.min(width, height);
  const radius = base * 0.22;

  ctx.clearRect(0, 0, width, height);

  // 背景
  const bg = ctx.createLinearGradient(0, 0, width * 0.75, height);
  bg.addColorStop(0, profile.background[0]);
  bg.addColorStop(1, profile.background[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // 中央光晕
  const glowRadius = radius * (2.1 + motion.glow * 0.5);
  const glow = ctx.createRadialGradient(cx, cy, base * 0.005, cx, cy, glowRadius);
  glow.addColorStop(0, rgba(c0, Math.min(0.92, 0.62 * motion.glow)));
  glow.addColorStop(0.34, rgba(c1, 0.3 * motion.glow));
  glow.addColorStop(1, rgba(c2, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
  ctx.fill();

  // 专属图形
  if (motion.mode === "pulse") {
    const spikes = 38;
    for (let i = 0; i < spikes; i += 1) {
      const angle = (i / spikes) * Math.PI * 2 + t * 0.22;
      const wave = 0.5 + 0.5 * Math.sin(t * 2.6 + i * 1.7);
      const inner = radius * 1.06;
      const outer = radius * (1.55 + wave * 1.15);

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      ctx.strokeStyle = rgba(i % 2 === 0 ? c1 : c2, 0.18 + wave * 0.4);
      ctx.lineWidth = 1 + wave * 1.6;
      ctx.stroke();
    }
  }

  if (motion.mode === "jitter") {
    const step = Math.floor(t * 5);
    const random = mulberry32((seed * 7919 + step * 104729) >>> 0);
    ctx.save();
    for (let i = 0; i < 8; i += 1) {
      const y = random() * height;
      const thickness = 1 + random() * 3.5;
      const shift = (random() - 0.5) * 34;
      ctx.fillStyle = rgba(random() > 0.5 ? c0 : c1, 0.05 + random() * 0.09);
      ctx.fillRect(shift, y, width, thickness);
      ctx.fillRect(0, y + thickness + random() * 8, width * 0.55, thickness * 0.7);
    }
    ctx.restore();
  }

  if (motion.mode === "rise") {
    for (let i = 0; i < 3; i += 1) {
      const progress = (t * 0.3 + i / 3) % 1;
      ctx.beginPath();
      ctx.arc(cx, cy, base * (0.06 + progress * 0.62), 0, Math.PI * 2);
      ctx.strokeStyle = rgba(i === 1 ? c1 : c2, (1 - progress) * 0.26);
      ctx.lineWidth = 1 + (1 - progress) * 2.2;
      ctx.stroke();
    }
  }

  if (motion.mode === "drift" || motion.mode === "fall") {
    for (let i = 0; i < 4; i += 1) {
      const progress = (t * 0.14 + i / 4) % 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * (0.9 + progress * 1.5), 0, Math.PI * 2);
      ctx.strokeStyle = rgba(i % 2 === 0 ? c2 : c1, (1 - progress) * 0.16);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // 流动曲线
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let layer = 0; layer < motion.layers; layer += 1) {
    const offset = t * (0.5 + layer * 0.13);
    const amplitude = motion.amplitude * (0.7 + layer * 0.16);
    const freq = 0.007 + layer * 0.0021;

    ctx.beginPath();
    for (let x = 0; x <= width; x += 4) {
      const y =
        cy +
        Math.sin(x * freq + offset + layer) * amplitude +
        Math.cos(x * freq * 0.62 - offset * 0.8) * amplitude * 0.6;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.strokeStyle = rgba(palette[layer % 3], 0.26 + (layer % 3) * 0.07);
    ctx.lineWidth = 1.1 + layer * 0.35;
    ctx.stroke();
  }
  ctx.restore();

  // 粒子
  const particles = particlesFor(emotion, seed, motion.particles);
  for (let i = 0; i < particles.length; i += 1) {
    const p = particles[i];
    let x = p.x * width;
    let y = p.y * height;

    if (motion.mode === "rise") {
      y = height + 40 - ((p.y * (height + 80) + t * 30 * p.speed) % (height + 80));
      x += Math.sin(t * 0.7 + p.phase) * 24;
    } else if (motion.mode === "fall") {
      y = ((p.y * (height + 80) + t * 52 * p.speed) % (height + 80)) - 40;
      x += Math.sin(t * 0.5 + p.phase) * 10;
      // 拉成雨丝
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 6 + p.size * 4);
      ctx.strokeStyle = rgba(palette[p.tint], 0.4);
      ctx.lineWidth = Math.max(0.6, p.size * 0.5);
      ctx.stroke();
      continue;
    } else if (motion.mode === "jitter") {
      x += Math.sin(t * 9 + p.phase * 3) * 7;
      y += Math.cos(t * 11 + p.phase * 2) * 5;
    } else {
      x += Math.sin(t * 0.55 + p.phase) * 20;
      y += Math.cos(t * 0.4 + p.phase) * 14;
    }

    const pulse = 0.55 + 0.45 * Math.sin(t * 1.6 + p.phase);
    ctx.beginPath();
    ctx.arc(x, y, p.size, 0, Math.PI * 2);
    ctx.fillStyle = rgba(palette[p.tint], 0.35 + pulse * 0.45);
    ctx.fill();
  }

  // 中心轮廓
  const breath = 1 + Math.sin(t * 1.1) * 0.045;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * breath, 0, Math.PI * 2);
  ctx.strokeStyle = rgba(c0, 0.62);
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * breath * 0.82, 0, Math.PI * 2);
  ctx.strokeStyle = rgba(c1, 0.2);
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** 把实时画布压缩成缩略图 dataURL，用于画廊存储 */
export function captureArtwork(canvas: HTMLCanvasElement, maxWidth = 560, quality = 0.8) {
  if (!canvas.width || !canvas.height) return null;

  const scale = Math.min(1, maxWidth / canvas.width);
  const target = document.createElement("canvas");
  target.width = Math.max(1, Math.round(canvas.width * scale));
  target.height = Math.max(1, Math.round(canvas.height * scale));

  const ctx = target.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(canvas, 0, 0, target.width, target.height);

  try {
    return target.toDataURL("image/jpeg", quality);
  } catch {
    return null;
  }
}

function triggerDownload(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** 导出实时画布的高清 PNG */
export function downloadArtwork(canvas: HTMLCanvasElement, filename: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    triggerDownload(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, "image/png");
}

/** 导出已保存的缩略图 */
export function downloadImage(src: string, filename: string) {
  triggerDownload(src, filename);
}
