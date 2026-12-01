/**
 * 心象绘制器
 *
 * 设计原则：**每种情绪拥有独立的构图语言**，而不是同一套骨架换参数。
 * 五种情绪在「构图重心 / 基础图元 / 运动方式 / 对比度」四个维度上都不同：
 *
 *   平静 — 水平构图。地平线 + 水面波纹 + 倒影，大量留白，几乎不动
 *   快乐 — 放射构图。光束旋转 + 气泡上升 + 大光斑，画面填满，暖色
 *   悲伤 — 垂直构图。雨丝下坠 + 窗光 + 底部涟漪，重心压在下半部
 *   焦虑 — 碎片构图。畸变网格 + 旋转螺线 + 色差重影 + 故障横带，高频抖动
 *   愤怒 — 爆裂构图。锯齿多边形 + 放射尖刺 + 飞散碎片，硬边高对比
 *
 * 所有随机量都由 seed 派生的 PRNG 生成，因此同一 seed 的静态结构逐帧稳定，
 * 只有时间项在变，不会出现「每帧重新洗牌」的闪烁。
 *
 * 保留的导出：renderArtwork / captureArtwork / downloadArtwork / downloadImage
 */

import { PROFILES, type Emotion } from "./emotion";

const TAU = Math.PI * 2;

interface Brush {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** 秒 */
  t: number;
  cx: number;
  cy: number;
  base: number;
  c0: string;
  c1: string;
  c2: string;
  palette: [string, string, string];
  bg: [string, string];
  rand: () => number;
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

function glow(b: Brush, x: number, y: number, radius: number, hex: string, alpha: number) {
  if (radius <= 0 || alpha <= 0) return;
  const g = b.ctx.createRadialGradient(x, y, radius * 0.02, x, y, radius);
  g.addColorStop(0, rgba(hex, alpha));
  g.addColorStop(0.45, rgba(hex, alpha * 0.32));
  g.addColorStop(1, rgba(hex, 0));
  b.ctx.fillStyle = g;
  b.ctx.beginPath();
  b.ctx.arc(x, y, radius, 0, TAU);
  b.ctx.fill();
}

function vignette(b: Brush, hex: string, alpha: number) {
  const g = b.ctx.createRadialGradient(
    b.cx,
    b.cy,
    Math.min(b.w, b.h) * 0.3,
    b.cx,
    b.cy,
    Math.max(b.w, b.h) * 0.72,
  );
  g.addColorStop(0, rgba(hex, 0));
  g.addColorStop(1, rgba(hex, alpha));
  b.ctx.fillStyle = g;
  b.ctx.fillRect(0, 0, b.w, b.h);
}

function verticalGradient(b: Brush, from: string, to: string) {
  const g = b.ctx.createLinearGradient(0, 0, 0, b.h);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  b.ctx.fillStyle = g;
  b.ctx.fillRect(0, 0, b.w, b.h);
}

/* ────────────────────────── 平静：水平 / 水面 ────────────────────────── */

function paintCalm(b: Brush) {
  const { ctx, w, h, t } = b;
  const horizon = h * 0.64;

  // 单块竖直渐变：顶部深 → 地平线微亮 → 底部再沉，避免出现生硬的高光边
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, b.bg[0]);
  sky.addColorStop(Math.max(0.05, (horizon * 0.8) / h), b.bg[1]);
  sky.addColorStop(Math.min(0.95, (horizon * 1.06) / h), b.bg[1]);
  sky.addColorStop(1, b.bg[0]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 地平线柔光：压扁成横向光带
  ctx.save();
  ctx.translate(b.cx, horizon);
  ctx.scale(1, 0.14);
  glow(b, 0, 0, b.base * 0.9, b.c1, 0.2);
  ctx.restore();

  // 极缓慢横移的月
  const moonX = b.cx + Math.sin(t * 0.05) * w * 0.04;
  const moonY = horizon - h * 0.2;
  glow(b, moonX, moonY, b.base * 0.34, b.c2, 0.13);
  ctx.beginPath();
  ctx.arc(moonX, moonY, b.base * 0.038, 0, TAU);
  ctx.fillStyle = rgba(b.c2, 0.82);
  ctx.fill();

  // 水面波纹
  const lines = 11;
  for (let i = 0; i < lines; i += 1) {
    const depth = Math.pow(i / lines, 1.5);
    const y0 = horizon + depth * (h - horizon);
    const amp = 1.2 + depth * 8;
    const alpha = 0.07 + (1 - depth) * 0.13;

    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y =
        y0 +
        Math.sin(x * (0.007 + depth * 0.0045) + t * (0.4 - i * 0.022) + i * 0.8) *
          amp *
          (0.6 + 0.4 * Math.sin(t * 0.2 + i * 0.55));
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(i % 2 === 0 ? b.c2 : b.c1, alpha);
    ctx.lineWidth = 0.6 + depth * 1.6;
    ctx.stroke();
  }

  // 月光在湖面的倒影：一串竖直碎光
  for (let i = 0; i < 18; i += 1) {
    const depth = i / 18;
    const y = horizon + depth * (h - horizon) * 0.9;
    const jitter = Math.sin(t * 0.8 + i * 1.4) * 6 + (b.rand() - 0.5) * 14;
    const len = 1.5 + depth * 9;
    ctx.beginPath();
    ctx.moveTo(moonX + jitter, y);
    ctx.lineTo(moonX + jitter, y + len);
    ctx.strokeStyle = rgba(b.c2, 0.34 * (1 - depth * 0.65));
    ctx.lineWidth = 0.8 + depth * 1.6;
    ctx.stroke();
  }

  // 零星浮光
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 22; i += 1) {
    const px = b.rand() * w;
    const py = horizon + b.rand() * (h - horizon);
    ctx.beginPath();
    ctx.arc(px, py, 0.7 + b.rand() * 1.3, 0, TAU);
    ctx.fillStyle = rgba(b.c2, 0.1 + 0.2 * Math.abs(Math.sin(t * 0.55 + i)));
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";

  vignette(b, "#040912", 0.46);
}

/* ────────────────────────── 快乐：放射 / 上升 ────────────────────────── */

function paintJoy(b: Brush) {
  const { ctx, w, h, t } = b;

  verticalGradient(b, b.bg[0], b.bg[1]);

  // 中心暖光
  glow(b, b.cx, h * 0.56, b.base * 0.95, b.c0, 0.2);
  glow(b, b.cx, h * 0.56, b.base * 0.5, b.c2, 0.16);

  // 旋转光束
  ctx.globalCompositeOperation = "lighter";
  const beams = 15;
  for (let i = 0; i < beams; i += 1) {
    const angle = (i / beams) * TAU + t * 0.14;
    const spread = 0.035 + 0.028 * Math.sin(i * 2.3 + t * 0.5);
    const length = b.base * (0.8 + 0.3 * Math.sin(i * 1.7 + t * 0.3));
    ctx.beginPath();
    ctx.moveTo(b.cx, h * 0.56);
    ctx.lineTo(b.cx + Math.cos(angle - spread) * length, h * 0.56 + Math.sin(angle - spread) * length);
    ctx.lineTo(b.cx + Math.cos(angle + spread) * length, h * 0.56 + Math.sin(angle + spread) * length);
    ctx.closePath();
    ctx.fillStyle = rgba(b.palette[i % 3], 0.045 + 0.028 * Math.sin(t * 0.9 + i));
    ctx.fill();
  }

  // 大光斑
  for (let i = 0; i < 10; i += 1) {
    const bx = b.rand() * w;
    const by = b.rand() * h;
    const r = b.base * (0.045 + b.rand() * 0.085);
    glow(
      b,
      bx + Math.sin(t * 0.28 + i) * 26,
      by + Math.cos(t * 0.22 + i * 1.7) * 20,
      r,
      b.palette[i % 3],
      0.075,
    );
  }

  // 上升气泡
  const bubbles = 46;
  for (let i = 0; i < bubbles; i += 1) {
    const speed = 26 + b.rand() * 40;
    const y = h + 40 - ((b.rand() * (h + 90) + t * speed) % (h + 90));
    const x = b.rand() * w + Math.sin(t * 0.8 + i * 1.9) * 20;
    const r = 1.6 + b.rand() * 4.6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = rgba(b.palette[i % 3], 0.42);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.32, r * 0.3, 0, TAU);
    ctx.fillStyle = rgba("#ffffff", 0.4);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";

  vignette(b, b.bg[0], 0.42);
}

/* ────────────────────────── 悲伤：垂直 / 下坠 ────────────────────────── */

function paintSorrow(b: Brush) {
  const { ctx, w, h, t } = b;

  verticalGradient(b, b.bg[0], b.bg[1]);

  // 底部积水的一层微光，避免整幅死黑
  ctx.save();
  ctx.translate(b.cx, h);
  ctx.scale(1, 0.3);
  glow(b, 0, 0, b.base * 1.15, b.c1, 0.17);
  ctx.restore();

  // 远处一束窗光，缓慢偏移
  const gx = b.cx + Math.sin(t * 0.09) * w * 0.03;
  const shaft = ctx.createLinearGradient(gx - w * 0.26, 0, gx + w * 0.26, 0);
  shaft.addColorStop(0, rgba(b.c1, 0));
  shaft.addColorStop(0.5, rgba(b.c1, 0.2));
  shaft.addColorStop(1, rgba(b.c1, 0));
  ctx.fillStyle = shaft;
  ctx.fillRect(gx - w * 0.26, 0, w * 0.52, h);

  // 雨丝：加粗提亮，让它成为画面主角
  const drops = 130;
  for (let i = 0; i < drops; i += 1) {
    const speed = 120 + b.rand() * 210;
    const len = 12 + b.rand() * 42;
    const drift = (t * 10) % w;
    const x = (b.rand() * w + drift) % w;
    const y = ((b.rand() * (h + len) + t * speed) % (h + len + 80)) - len;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.07, y + len);
    ctx.strokeStyle = rgba(i % 5 === 0 ? b.c2 : b.c1, 0.17 + b.rand() * 0.38);
    ctx.lineWidth = 0.6 + b.rand() * 1.2;
    ctx.stroke();
  }

  // 缓慢坠落的一滴水
  const dropT = (t * 0.1) % 1;
  const dropY = dropT * h * 0.9;
  glow(b, b.cx, dropY, b.base * 0.13, b.c2, 0.26);
  ctx.beginPath();
  ctx.ellipse(b.cx, dropY, b.base * 0.012, b.base * 0.024, 0, 0, TAU);
  ctx.fillStyle = rgba(b.c2, 0.72);
  ctx.fill();

  // 底部积水涟漪
  for (let i = 0; i < 3; i += 1) {
    const progress = (t * 0.28 + i / 3) % 1;
    const rx = b.base * (0.08 + progress * 0.62);
    ctx.beginPath();
    ctx.ellipse(b.cx, h * 0.93, rx, rx * 0.14, 0, 0, TAU);
    ctx.strokeStyle = rgba(b.c2, (1 - progress) * 0.26);
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  vignette(b, "#03060d", 0.46);
}

/* ────────────────────────── 焦虑：碎片 / 抖动 ────────────────────────── */

function paintAnxiety(b: Brush) {
  const { ctx, w, h, t } = b;

  verticalGradient(b, b.bg[0], b.bg[1]);

  // 畸变网格：每条线独立抖动，像被拉扯的坐标纸
  ctx.lineWidth = 0.6;
  for (let i = 0; i <= 22; i += 1) {
    const x = (i / 22) * w;
    ctx.beginPath();
    for (let y = 0; y <= h; y += 10) {
      const dx = Math.sin(y * 0.021 + t * 2.8 + i) * 10 + Math.sin(t * 6.5 + i * 0.7) * 3;
      if (y === 0) ctx.moveTo(x + dx, y);
      else ctx.lineTo(x + dx, y);
    }
    ctx.strokeStyle = rgba(b.c0, 0.16);
    ctx.stroke();
  }
  for (let j = 0; j <= 9; j += 1) {
    const y = (j / 9) * h;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 10) {
      const dy = Math.sin(x * 0.017 - t * 2.3 + j) * 8 + Math.cos(t * 5.4 + j) * 2.5;
      if (x === 0) ctx.moveTo(x, y + dy);
      else ctx.lineTo(x, y + dy);
    }
    ctx.strokeStyle = rgba(b.c1, 0.12);
    ctx.stroke();
  }

  // 三条纠缠的螺线 —— 打转的念头，带三色偏移重影
  ctx.globalCompositeOperation = "lighter";
  const coils = [
    { turns: 3.6, scale: 1, speed: 2.4, alpha: 0.34, wobble: 11 },
    { turns: 2.6, scale: 0.66, speed: -3.6, alpha: 0.27, wobble: 16 },
    { turns: 5.2, scale: 0.36, speed: 5.2, alpha: 0.22, wobble: 8 },
  ];
  const offsets: Array<[number, number, string]> = [
    [-2.6, 0, b.c1],
    [2.6, 0, b.c2],
    [0, 1.6, b.c0],
  ];
  for (let c = 0; c < coils.length; c += 1) {
    const coil = coils[c];
    // 每圈螺线错开一点中心，否则三条叠起来会变成同心圆靶心
    const ox = Math.cos(c * 2.1) * b.base * 0.05;
    const oy = Math.sin(c * 2.1) * b.base * 0.04;
    for (const [dx, dy, color] of offsets) {
      ctx.beginPath();
      for (let s = 0; s <= 160; s += 1) {
        const prog = s / 160;
        const angle = prog * TAU * coil.turns + t * coil.speed + c;
        const r =
          b.base * 0.04 * coil.scale +
          prog * b.base * 0.44 * coil.scale +
          Math.sin(t * 5 + prog * 9 + c) * coil.wobble;
        const x = b.cx + ox + Math.cos(angle) * r + dx;
        const y = b.cy + oy + Math.sin(angle) * r * 0.8 + dy;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(color, coil.alpha);
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 笔尖：标示螺线正在转动
    const headAngle = TAU * coil.turns + t * coil.speed + c;
    const headR = b.base * 0.04 * coil.scale + b.base * 0.44 * coil.scale;
    const hx = b.cx + ox + Math.cos(headAngle) * headR;
    const hy = b.cy + oy + Math.sin(headAngle) * headR * 0.8;
    glow(b, hx, hy, b.base * 0.022, b.c2, 0.3);
    ctx.beginPath();
    ctx.arc(hx, hy, 1.3, 0, TAU);
    ctx.fillStyle = rgba(b.c2, 0.9);
    ctx.fill();
  }

  // 从中心向外的短促放射线
  for (let i = 0; i < 34; i += 1) {
    const angle = b.rand() * TAU;
    const r0 = b.base * (0.05 + b.rand() * 0.3);
    const r1 = r0 + b.base * (0.02 + b.rand() * 0.08);
    ctx.beginPath();
    ctx.moveTo(b.cx + Math.cos(angle) * r0, b.cy + Math.sin(angle) * r0);
    ctx.lineTo(b.cx + Math.cos(angle) * r1, b.cy + Math.sin(angle) * r1);
    ctx.strokeStyle = rgba(b.palette[i % 3], 0.3);
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // 碎线
  for (let i = 0; i < 50; i += 1) {
    const px = b.rand() * w + Math.sin(t * 9 + i) * 7;
    const py = b.rand() * h + Math.cos(t * 11 + i * 0.6) * 6;
    const angle = b.rand() * TAU;
    const len = 3 + b.rand() * 18;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(angle) * len, py + Math.sin(angle) * len);
    ctx.strokeStyle = rgba(b.palette[i % 3], 0.3);
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";

  // 故障横带
  const step = Math.floor(t * 4);
  const rnd = mulberry32((step * 104729 + 12345) >>> 0);
  for (let i = 0; i < 9; i += 1) {
    const y = rnd() * h;
    const thickness = 1.5 + rnd() * 6;
    const shift = (rnd() - 0.5) * 50;
    ctx.fillStyle = rgba(rnd() > 0.5 ? b.c2 : b.c1, 0.08 + rnd() * 0.16);
    ctx.fillRect(shift, y, w * (0.45 + rnd() * 0.55), thickness);
    ctx.fillStyle = rgba(b.c0, 0.06 + rnd() * 0.1);
    ctx.fillRect(-shift, y + thickness + rnd() * 8, w, thickness * 0.6);
  }

  vignette(b, b.palette[0], 0.4);
}

/* ────────────────────────── 愤怒：爆裂 / 硬边 ────────────────────────── */

function paintAnger(b: Brush) {
  const { ctx, w, h, t } = b;

  verticalGradient(b, b.bg[0], b.bg[1]);
  glow(b, b.cx, b.cy, b.base * 0.85, b.c0, 0.26);

  const beat = 0.5 + 0.5 * Math.sin(t * 3.4);

  // 放射尖刺：做成细长三角形，比线段更锋利
  const spikes = 30;
  for (let i = 0; i < spikes; i += 1) {
    const angle = (i / spikes) * TAU + Math.sin(t * 0.6 + i) * 0.03;
    const wave = 0.5 + 0.5 * Math.sin(t * 3 + i * 1.9);
    const inner = b.base * (0.14 + beat * 0.02);
    const outer = b.base * (0.26 + wave * 0.3);
    const halfWidth = 0.012 + wave * 0.014;
    ctx.beginPath();
    ctx.moveTo(b.cx + Math.cos(angle - halfWidth) * inner, b.cy + Math.sin(angle - halfWidth) * inner);
    ctx.lineTo(b.cx + Math.cos(angle) * outer, b.cy + Math.sin(angle) * outer);
    ctx.lineTo(b.cx + Math.cos(angle + halfWidth) * inner, b.cy + Math.sin(angle + halfWidth) * inner);
    ctx.closePath();
    ctx.fillStyle = rgba(i % 3 === 0 ? b.c2 : b.c1, 0.16 + wave * 0.34);
    ctx.fill();
  }

  // 锯齿核心：内外半径交替，形成硬边星形
  const points = 14;
  const outerR: number[] = [];
  const innerR: number[] = [];
  for (let i = 0; i < points; i += 1) {
    outerR.push(0.82 + b.rand() * 0.38);
    innerR.push(0.34 + b.rand() * 0.2);
  }

  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const isOuter = i % 2 === 0;
    const angle = (i / (points * 2)) * TAU + t * 0.18;
    const factor = isOuter ? outerR[i / 2] : innerR[(i - 1) / 2];
    const r = b.base * 0.2 * factor * (1 + beat * 0.12);
    const x = b.cx + Math.cos(angle) * r;
    const y = b.cy + Math.sin(angle) * r * 0.94;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = rgba(b.c0, 0.34 + beat * 0.14);
  ctx.fill();
  ctx.strokeStyle = rgba(b.c2, 0.85);
  ctx.lineWidth = 2;
  ctx.stroke();

  // 内部暗核，拉开对比
  ctx.beginPath();
  ctx.arc(b.cx, b.cy, b.base * 0.055 * (1 + beat * 0.2), 0, TAU);
  ctx.fillStyle = rgba(b.bg[0], 0.55);
  ctx.fill();

  // 飞散碎片
  for (let i = 0; i < 14; i += 1) {
    const phase = (t * 0.4 + i / 14) % 1;
    const angle = (i / 14) * TAU + b.rand() * 0.6;
    const dist = b.base * (0.12 + phase * 0.66);
    const size = b.base * 0.026 * (1 - phase) * (0.5 + b.rand());
    const x = b.cx + Math.cos(angle) * dist;
    const y = b.cy + Math.sin(angle) * dist;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle + 0.5) * size, y + Math.sin(angle + 0.5) * size);
    ctx.lineTo(x + Math.cos(angle - 0.5) * size, y + Math.sin(angle - 0.5) * size);
    ctx.closePath();
    ctx.fillStyle = rgba(b.palette[i % 3], (1 - phase) * 0.6);
    ctx.fill();
  }

  // 热气流横带
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 4; i += 1) {
    const y = h * (0.2 + i * 0.2) + Math.sin(t * 2.2 + i) * 6;
    ctx.fillStyle = rgba(b.c1, 0.06 + 0.04 * Math.sin(t * 2 + i));
    ctx.fillRect(0, y, w, 1.5);
  }
  ctx.globalCompositeOperation = "source-over";

  vignette(b, "#12050a", 0.6);
}

const PAINTERS: Record<Emotion, (b: Brush) => void> = {
  平静: paintCalm,
  快乐: paintJoy,
  悲伤: paintSorrow,
  焦虑: paintAnxiety,
  愤怒: paintAnger,
};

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
  const brush: Brush = {
    ctx,
    w: width,
    h: height,
    t: elapsed / 1000,
    cx: width / 2,
    cy: height / 2,
    base: Math.min(width, height),
    c0: profile.palette[0],
    c1: profile.palette[1],
    c2: profile.palette[2],
    palette: profile.palette,
    bg: profile.background,
    rand: mulberry32((seed * 2654435761 + emotion.length * 7919) >>> 0),
  };

  ctx.clearRect(0, 0, width, height);
  PAINTERS[emotion](brush);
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
