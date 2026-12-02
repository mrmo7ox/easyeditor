import { random01 } from './noise.js';
import { projectPoint } from './layer3d.js';

export const PARTICLE_MODES = ['drift', 'burst', 'rain'];
export const PARTICLE_SHAPES = ['dot', 'square', 'streak', 'file'];

const SPRITE_SIZE = 96;
const MAX_BLUR_LEVEL = 6;
const LAYER_SPRITE_SIZE = 512;
const BOUNDS_PROBE_SIZE = 256;
const MAX_SPRITES = 96;
const MAX_PARTICLES = 2000;
const BURST_DRAG = 1.6;
const FIELD_FOV = 39.6;
const NEAR_PLANE_FRACTION = 0.05;
const LOOP_NEAR_FRACTION = 0.9;
const LOOP_FADE_FRACTION = 0.15;
const MAX_VIEW_ANGLE = (75 * Math.PI) / 180;
const spriteCache = new Map();

function drawShape(ctx, shape, size, color) {
  ctx.fillStyle = color;
  if (shape === 'square') {
    ctx.fillRect(-size / 2, -size / 2, size, size);
  } else if (shape === 'streak') {
    ctx.fillRect(-size / 2, -size / 10, size, size / 5);
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function makeBlurredCanvas(width, height, blurPx, draw) {
  const padding = Math.ceil(blurPx * 2.5) + 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width) + padding * 2;
  canvas.height = Math.ceil(height) + padding * 2;
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
  draw(ctx);
  return canvas;
}

function findOpaqueBounds(source) {
  const probeScale = Math.min(1, BOUNDS_PROBE_SIZE / Math.max(source.width, source.height));
  const probeW = Math.max(1, Math.round(source.width * probeScale));
  const probeH = Math.max(1, Math.round(source.height * probeScale));
  const probe = document.createElement('canvas');
  probe.width = probeW;
  probe.height = probeH;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  probeCtx.drawImage(source, 0, 0, probeW, probeH);
  const { data } = probeCtx.getImageData(0, 0, probeW, probeH);
  let minX = probeW, minY = probeH, maxX = -1, maxY = -1;
  for (let y = 0; y < probeH; y++) {
    for (let x = 0; x < probeW; x++) {
      if (data[(y * probeW + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const x = Math.max(0, Math.floor((minX - 1) / probeScale));
  const y = Math.max(0, Math.floor((minY - 1) / probeScale));
  return {
    x,
    y,
    width: Math.min(source.width, Math.ceil((maxX + 2) / probeScale)) - x,
    height: Math.min(source.height, Math.ceil((maxY + 2) / probeScale)) - y,
  };
}

export function createLayerSprites(source) {
  if (!source?.width || !source?.height) return null;
  const crop = findOpaqueBounds(source);
  if (!crop || crop.width <= 0 || crop.height <= 0) return null;
  const scale = Math.min(1, LAYER_SPRITE_SIZE / Math.max(crop.width, crop.height));
  const width = crop.width * scale;
  const height = crop.height * scale;
  const unit = Math.max(width, height);
  const base = makeBlurredCanvas(width, height, 0, (ctx) => ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, -width / 2, -height / 2, width, height));
  const sprites = new Map([[0, { canvas: base, unit }]]);
  return (blurLevel) => {
    if (!sprites.has(blurLevel)) {
      const blurPx = blurLevel * 6 * (unit / SPRITE_SIZE);
      const canvas = makeBlurredCanvas(base.width, base.height, blurPx, (ctx) => ctx.drawImage(base, -base.width / 2, -base.height / 2));
      sprites.set(blurLevel, { canvas, unit });
    }
    return sprites.get(blurLevel);
  };
}

function getSprite(shape, color, blurLevel) {
  const key = `${shape}|${color}|${blurLevel}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;
  if (spriteCache.size >= MAX_SPRITES) spriteCache.clear();
  const sprite = {
    canvas: makeBlurredCanvas(SPRITE_SIZE, SPRITE_SIZE, blurLevel * 6, (ctx) => drawShape(ctx, shape, SPRITE_SIZE, color)),
    unit: SPRITE_SIZE,
  };
  spriteCache.set(key, sprite);
  return sprite;
}

function wrap(value, min, span) {
  return ((((value - min) % span) + span) % span) + min;
}

function toRadians(value) {
  return ((Number(value) || 0) * Math.PI) / 180;
}

function fieldSpan(params, bounds) {
  const margin = params.size * 2;
  return {
    minX: -bounds.width / 2 - margin,
    minY: -bounds.height / 2 - margin,
    spanX: bounds.width + margin * 2,
    spanY: bounds.height + margin * 2,
  };
}

function particleMotion(params, index, time, span, depthT) {
  const r = (salt) => random01(params.seed, index, salt);
  const { minX, minY, spanX, spanY } = span;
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
      wraps: false,
    };
  }

  if (params.mode === 'rain') {
    const speed = params.speed * (0.5 + 0.5 * r(10)) * parallax;
    const sway = Math.sin(time * (0.5 + r(13)) * 2 + r(14) * 6.28) * params.size;
    return {
      x: wrap(minX + r(8) * spanX + sway, minX, spanX),
      y: wrap(minY + r(11) * spanY + speed * time + 0.5 * params.gravity * time * time, minY, spanY),
      age: time,
      wraps: true,
    };
  }

  const angle = r(9) * Math.PI * 2;
  const speed = params.speed * (0.3 + 0.7 * r(10)) * parallax;
  return {
    x: wrap(minX + r(8) * spanX + Math.cos(angle) * speed * time, minX, spanX),
    y: wrap(minY + r(11) * spanY + Math.sin(angle) * speed * time + 0.5 * params.gravity * time * time, minY, spanY),
    age: time,
    wraps: true,
  };
}

function viewSpan(span, camera) {
  if (!camera) return span;
  const roll = camera.rotation[2];
  const cos = Math.abs(Math.cos(roll));
  const sin = Math.abs(Math.sin(roll));
  const spanX = span.spanX * cos + span.spanY * sin;
  const spanY = span.spanX * sin + span.spanY * cos;
  return { minX: -spanX / 2, minY: -spanY / 2, spanX, spanY };
}

export function createParticleField(params, bounds) {
  const camera = params.camera || null;
  const focal = camera && params.cameraFocal > 0 ? params.cameraFocal : (bounds.width || 1) / 2 / Math.tan((FIELD_FOV * Math.PI) / 360);
  const [cameraX, cameraY, cameraZ] = camera ? camera.offset : [0, 0, 0];
  const depth = Math.max(0, Number(params.fieldDepth) || 0);
  const loop = !!params.loopDepth && depth > 0;
  const offsetX = Number(params.positionX) || 0;
  const offsetY = Number(params.positionY) || 0;
  const offsetZ = Number(params.positionZ) || 0;
  const centerZ = loop ? 0 : offsetZ;
  const ax = toRadians(params.rotationX);
  const ay = toRadians(params.rotationY);
  const cax = Math.cos(ax), sax = Math.sin(ax);
  const cay = Math.cos(ay), say = Math.sin(ay);
  const nearZ = -focal * LOOP_NEAR_FRACTION;
  const baseSpan = fieldSpan(params, bounds);
  const span = viewSpan(baseSpan, camera);
  const stretchX = (value) => span.minX + ((value - baseSpan.minX) / baseSpan.spanX) * span.spanX;
  const stretchY = (value) => span.minY + ((value - baseSpan.minY) / baseSpan.spanY) * span.spanY;
  const [pitch, yaw] = camera ? camera.rotation.slice(0, 2).map((angle) => Math.max(-MAX_VIEW_ANGLE, Math.min(MAX_VIEW_ANGLE, angle))) : [0, 0];
  const slant = 1 / (Math.cos(pitch) * Math.cos(yaw));

  return (motion, depthRandom) => {
    const localZ = loop ? wrap(depthRandom * depth + offsetZ - cameraZ, nearZ, depth) + cameraZ : depthRandom * depth - depth / 2;
    const eyeDistance = focal + localZ + centerZ - cameraZ;
    const spread = Math.max(NEAR_PLANE_FRACTION, eyeDistance / focal) * slant;
    const viewX = cameraX + eyeDistance * Math.tan(yaw);
    const viewY = cameraY - eyeDistance * Math.tan(pitch);
    let x;
    let y;
    if (motion.wraps) {
      x = wrap(stretchX(motion.x) * spread + offsetX - viewX, span.minX * spread, span.spanX * spread) + viewX;
      y = wrap(stretchY(motion.y) * spread + offsetY - viewY, span.minY * spread, span.spanY * spread) + viewY;
    } else {
      x = motion.x + offsetX;
      y = motion.y + offsetY;
    }
    const y1 = y * cax - localZ * sax;
    const z1 = y * sax + localZ * cax;
    const x2 = x * cay + z1 * say;
    const z2 = -x * say + z1 * cay;
    const projected = projectPoint([x2, y1, z2 + centerZ], camera, focal);
    if (!projected) return null;
    const fade = loop ? Math.min(1, (nearZ + depth - (localZ - cameraZ)) / (depth * LOOP_FADE_FRACTION)) : 1;
    return { x: projected.x, y: projected.y, scale: projected.scale, distance: projected.depth, fade };
  };
}

export function drawParticles(ctx, params, bounds, time) {
  const count = Math.max(0, Math.min(MAX_PARTICLES, Math.round(params.count)));
  const depth = Math.max(0, Math.min(1, params.depth / 100));
  const sizeVariation = Math.max(0, Math.min(1, params.sizeVariation / 100));
  const color2Share = Math.max(0, Math.min(1, params.color2Mix / 100));
  const layerSprites = params.shape === 'file' ? (params.layerSprites || []) : null;
  if (layerSprites && layerSprites.length === 0) return;
  const span = fieldSpan(params, bounds);
  const project = createParticleField(params, bounds);
  const particles = [];

  for (let i = 0; i < count; i++) {
    const r = (salt) => random01(params.seed, i, salt);
    const depthT = depth > 0 ? r(1) : 0.5;
    const motion = particleMotion(params, i, time, span, depthT);
    if (!motion) continue;
    const point = project(motion, r(15));
    if (!point || !(point.fade > 0)) continue;
    const depthScale = 1 - 0.6 * depth + 1.4 * depth * depthT;
    const growth = params.mode === 'burst' ? 1 + depth * depthT * motion.age * 0.6 : 1;
    const size = params.size * (1 - sizeVariation * r(2)) * depthScale * growth * point.scale;
    if (!(size > 0.2)) continue;
    particles.push({ r, motion, point, depthT, size });
  }

  particles.sort((a, b) => b.point.distance - a.point.distance);

  ctx.save();
  const baseAlpha = ctx.globalAlpha * Math.max(0, Math.min(1, params.opacity / 100));
  particles.forEach(({ r, motion, point, depthT, size }) => {
    const fieldBlurLevel = Math.min(3, Math.round(depth * 3 * Math.abs(depthT - 0.5) * 2));
    const focusBlurLevel = params.depthOfField ? Math.round((params.depthOfField.blurAt(point.distance) * SPRITE_SIZE) / (6 * size)) : 0;
    const blurLevel = Math.min(MAX_BLUR_LEVEL, Math.max(fieldBlurLevel, focusBlurLevel));
    const color = r(3) < color2Share ? params.color2 : params.color;
    const rotation = (r(4) * 360 + params.spin * (r(5) * 2 - 1) * motion.age) * (Math.PI / 180);
    const flip = params.tumble ? Math.cos((params.spin * (0.5 + r(6)) * motion.age * Math.PI) / 180 + r(7) * Math.PI * 2) : 1;
    const { canvas: sprite, unit } = layerSprites
      ? layerSprites[Math.floor(r(16) * layerSprites.length) % layerSprites.length](blurLevel)
      : getSprite(params.shape, color, blurLevel);
    const drawWidth = (sprite.width / unit) * size;
    const drawHeight = (sprite.height / unit) * size;

    ctx.save();
    ctx.globalAlpha = baseAlpha * point.fade;
    ctx.translate(point.x, point.y);
    ctx.rotate(rotation);
    ctx.scale(Math.abs(flip) < 0.06 ? 0.06 * Math.sign(flip || 1) : flip, 1);
    ctx.drawImage(sprite, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    ctx.restore();
  });
  ctx.restore();
}
