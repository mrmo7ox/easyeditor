import { random01 } from './noise.js';

export const PARTICLE_MODES = ['drift', 'burst', 'rain'];
export const PARTICLE_SHAPES = ['dot', 'square', 'streak', 'file'];

const SPRITE_SIZE = 96;
const MAX_SPRITES = 96;
const MAX_PARTICLES = 2000;
const BURST_DRAG = 1.6;
const spriteCache = new Map();

function shadeHex(hex, factor) {
  const value = typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000';
  const channel = (offset) => Math.max(0, Math.min(255, Math.round(parseInt(value.slice(offset, offset + 2), 16) * factor)));
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

function drawFileIcon(ctx, size, color) {
  const w = size * 0.76;
  const h = size;
  const fold = size * 0.26;
  const left = -w / 2;
  const top = -h / 2;
  const body = ctx.createLinearGradient(left, top, left + w, top + h);
  body.addColorStop(0, shadeHex(color, 1.08));
  body.addColorStop(1, shadeHex(color, 0.82));
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(left + w - fold, top);
  ctx.lineTo(left + w, top + fold);
  ctx.lineTo(left + w, top + h);
  ctx.lineTo(left, top + h);
  ctx.closePath();
  ctx.fillStyle = body;
  ctx.fill();
  ctx.lineWidth = size * 0.035;
  ctx.strokeStyle = shadeHex(color, 0.45);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left + w - fold, top);
  ctx.lineTo(left + w - fold, top + fold);
  ctx.lineTo(left + w, top + fold);
  ctx.closePath();
  ctx.fillStyle = shadeHex(color, 0.65);
  ctx.fill();
  ctx.fillStyle = shadeHex(color, 0.4);
  const markSize = size * 0.22;
  ctx.beginPath();
  ctx.moveTo(0, -markSize * 0.2);
  ctx.lineTo(markSize * 0.6, markSize * 0.9);
  ctx.lineTo(-markSize * 0.6, markSize * 0.9);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(left + w * 0.18, top + h * 0.74, w * 0.64, size * 0.05);
}

function drawShape(ctx, shape, size, color) {
  ctx.fillStyle = color;
  if (shape === 'square') {
    ctx.fillRect(-size / 2, -size / 2, size, size);
  } else if (shape === 'streak') {
    ctx.fillRect(-size / 2, -size / 10, size, size / 5);
  } else if (shape === 'file') {
    drawFileIcon(ctx, size, color);
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function getSprite(shape, color, blurLevel) {
  const key = `${shape}|${color}|${blurLevel}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;
  if (spriteCache.size >= MAX_SPRITES) spriteCache.clear();
  const blurPx = blurLevel * 6;
  const padding = Math.ceil(blurPx * 2.5) + 2;
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE + padding * 2;
  canvas.height = SPRITE_SIZE + padding * 2;
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
  drawShape(ctx, shape, SPRITE_SIZE, color);
  spriteCache.set(key, canvas);
  return canvas;
}

function wrap(value, min, span) {
  return ((((value - min) % span) + span) % span) + min;
}

function particleMotion(params, index, time, bounds, depthT) {
  const r = (salt) => random01(params.seed, index, salt);
  const margin = params.size * 2;
  const spanX = bounds.width + margin * 2;
  const spanY = bounds.height + margin * 2;
  const minX = -bounds.width / 2 - margin;
  const minY = -bounds.height / 2 - margin;
  const parallax = 0.6 + 0.8 * depthT;

  if (params.mode === 'burst') {
    const age = time - params.burstTime;
    if (age < 0) return null;
    const angle = r(9) * Math.PI * 2;
    const speed = params.speed * (0.25 + r(10) * 1.25) * parallax;
    const distance = (speed * (1 - Math.exp(-BURST_DRAG * age))) / BURST_DRAG;
    const jitter = params.size * 2;
    return {
      x: Math.cos(angle) * distance + (r(11) - 0.5) * jitter,
      y: Math.sin(angle) * distance + (r(12) - 0.5) * jitter + 0.5 * params.gravity * age * age,
      age,
    };
  }

  if (params.mode === 'rain') {
    const speed = params.speed * (0.5 + 0.5 * r(10)) * parallax;
    const sway = Math.sin(time * (0.5 + r(13)) * 2 + r(14) * 6.28) * params.size;
    return {
      x: wrap(minX + r(8) * spanX + sway, minX, spanX),
      y: wrap(minY + r(11) * spanY + speed * time + 0.5 * params.gravity * time * time, minY, spanY),
      age: time,
    };
  }

  const angle = r(9) * Math.PI * 2;
  const speed = params.speed * (0.3 + 0.7 * r(10)) * parallax;
  return {
    x: wrap(minX + r(8) * spanX + Math.cos(angle) * speed * time, minX, spanX),
    y: wrap(minY + r(11) * spanY + Math.sin(angle) * speed * time + 0.5 * params.gravity * time * time, minY, spanY),
    age: time,
  };
}

export function drawParticles(ctx, params, bounds, time) {
  const count = Math.max(0, Math.min(MAX_PARTICLES, Math.round(params.count)));
  const depth = Math.max(0, Math.min(1, params.depth / 100));
  const sizeVariation = Math.max(0, Math.min(1, params.sizeVariation / 100));
  const color2Share = Math.max(0, Math.min(1, params.color2Mix / 100));

  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, params.opacity / 100));
  for (let i = 0; i < count; i++) {
    const r = (salt) => random01(params.seed, i, salt);
    const depthT = depth > 0 ? r(1) : 0.5;
    const motion = particleMotion(params, i, time, bounds, depthT);
    if (!motion) continue;
    const depthScale = 1 - 0.6 * depth + 1.4 * depth * depthT;
    const growth = params.mode === 'burst' ? 1 + depth * depthT * motion.age * 0.6 : 1;
    const size = params.size * (1 - sizeVariation * r(2)) * depthScale * growth;
    if (!(size > 0.2)) continue;
    const blurLevel = Math.min(3, Math.round(depth * 3 * Math.abs(depthT - 0.5) * 2));
    const color = r(3) < color2Share ? params.color2 : params.color;
    const rotation = (r(4) * 360 + params.spin * (r(5) * 2 - 1) * motion.age) * (Math.PI / 180);
    const flip = params.tumble ? Math.cos((params.spin * (0.5 + r(6)) * motion.age * Math.PI) / 180 + r(7) * Math.PI * 2) : 1;
    const sprite = getSprite(params.shape, color, blurLevel);
    const drawSize = (sprite.width / SPRITE_SIZE) * size;

    ctx.save();
    ctx.translate(motion.x, motion.y);
    ctx.rotate(rotation);
    ctx.scale(Math.abs(flip) < 0.06 ? 0.06 * Math.sign(flip || 1) : flip, 1);
    ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.restore();
  }
  ctx.restore();
}
