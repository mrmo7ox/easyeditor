import { fractalNoise3 } from './noise.js';
import { createLayerSprites, drawParticles } from './particles.js';
import { parseLayerIds } from './particleSources.js';
import { gpuChromaticAberration, gpuDisplace, gpuGlitch } from './gpuEffects.js';

const ISOLATED_EFFECT_IDS = new Set([
  'radial-blur',
  'turbulent-displace',
  'light-leak',
  'particles',
  'chroma-key',
  'vignette',
  'pixelate',
  'stroke-border',
  'color-overlay',
  'threshold',
  'posterize',
  'noise-grain',
  'denoise',
  'crt-scanlines',
  'glitch-rgb',
  'chromatic-aberration',
  'directional-blur',
  'sharpen',
  'color-tint',
  'gradient-map',
  'mirror-flip',
  'emboss',
  'outer-glow',
]);

const MAX_LAYER_PADDING = 1000;

const warnedEffectErrors = new Set();
export function warnEffectErrorOnce(message, error) {
  if (warnedEffectErrors.has(message)) return;
  warnedEffectErrors.add(message);
  console.warn(message, error);
}

function seededRandom(seed) {
  let t = (seed >>> 0) + 0x6D2B79F5;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function hashedRandom(seed, index) {
  return seededRandom(Math.imul(seed | 0, 0x9E3779B1) ^ Math.imul(index | 0, 0x85EBCA77));
}

function hexToRgb(hex) {
  const value = typeof hex === 'string' ? hex : '';
  return [
    parseInt(value.slice(1, 3), 16) || 0,
    parseInt(value.slice(3, 5), 16) || 0,
    parseInt(value.slice(5, 7), 16) || 0,
  ];
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s * 100, l * 100];
}

function hueToChannel(p, q, t) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h, s, l) {
  h /= 360; s /= 100; l /= 100;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hueToChannel(p, q, h + 1 / 3) * 255),
    Math.round(hueToChannel(p, q, h) * 255),
    Math.round(hueToChannel(p, q, h - 1 / 3) * 255),
  ];
}

function effectParam(transform, effect, id, fallback) {
  return transform[`effect_${effect.instanceId}_${id}`] ?? fallback;
}

function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getDevicePixelScale(ctx) {
  const m = ctx.getTransform();
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
}

export function layerNeedsIsolation(track, transform) {
  return (track.effects || []).some((effect) =>
    ISOLATED_EFFECT_IDS.has(effect.id) ||
    (effect.id === 'hue-saturation' && effectParam(transform, effect, 'lightness', 0) !== 0)
  );
}

export function getLayerPadding(track, transform) {
  let padding = 0;
  (track.effects || []).forEach((effect) => {
    const get = (id, def) => Number(effectParam(transform, effect, id, def)) || 0;
    if (effect.id === 'gaussian-blur') padding = Math.max(padding, get('radius', 15) * 3);
    else if (effect.id === 'box-blur') padding = Math.max(padding, Math.max(get('blurX', 10), get('blurY', 10)) * 3);
    else if (effect.id === 'outer-glow' && get('intensity', 80) > 0) padding = Math.max(padding, get('radius', 25) * 3);
    else if (effect.id === 'directional-blur') padding = Math.max(padding, get('length', 20) / 2 + 1);
    else if (effect.id === 'turbulent-displace') padding = Math.max(padding, Math.abs(get('amount', 20)) + 1);
  });
  return Math.min(MAX_LAYER_PADDING, Math.max(0, Math.ceil(padding)));
}

export function buildLayerFilter(track, transform, pxScale) {
  const filters = [];
  (track.effects || []).forEach((effect) => {
    const get = (id, def) => effectParam(transform, effect, id, def);
    switch (effect.id) {
      case 'gaussian-blur': {
        const radius = get('radius', 15);
        if (radius > 0) filters.push(`blur(${radius * pxScale}px)`);
        break;
      }
      case 'box-blur': {
        const avg = (get('blurX', 10) + get('blurY', 10)) / 2;
        if (avg > 0) filters.push(`blur(${avg * pxScale}px)`);
        break;
      }
      case 'brightness-contrast': {
        const b = get('brightness', 0);
        const c = get('contrast', 0);
        if (b !== 0) filters.push(`brightness(${100 + b}%)`);
        if (c !== 0) filters.push(`contrast(${100 + c}%)`);
        break;
      }
      case 'hue-saturation': {
        const h = get('hue', 0);
        const s = get('saturation', 0);
        if (h !== 0) filters.push(`hue-rotate(${h}deg)`);
        if (s !== 0) filters.push(`saturate(${100 + s}%)`);
        break;
      }
      case 'invert-colors': {
        const amt = get('amount', 100);
        if (amt > 0) filters.push(`invert(${amt}%)`);
        break;
      }
      case 'sepia': {
        const amt = get('amount', 80);
        if (amt > 0) filters.push(`sepia(${amt}%)`);
        break;
      }
      default:
        break;
    }
  });
  return filters.length > 0 ? filters.join(' ') : 'none';
}

export function applyDropShadow(ctx, track, transform, pxScale) {
  const effect = (track.effects || []).find((e) => e.id === 'drop-shadow');
  if (!effect) return;
  const get = (id, def) => effectParam(transform, effect, id, def);
  const [r, g, b] = hexToRgb(get('color', '#000000'));
  const opacity = get('opacity', 75) / 100;
  const angle = (get('angle', 135) * Math.PI) / 180;
  const dist = get('distance', 15) * pxScale;
  ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${opacity})`;
  ctx.shadowBlur = get('blur', 10) * pxScale;
  ctx.shadowOffsetX = Math.cos(angle) * dist;
  ctx.shadowOffsetY = Math.sin(angle) * dist;
}

export function applyMaskCutout(ctx, track, transform) {
  (track.effects || []).forEach((effect) => {
    if (effect.id !== 'mask-cutout') return;
    const get = (id, def) => effectParam(transform, effect, id, def);
    const exp = get('expansion', 100) / 100;
    const mx = get('x', 0);
    const my = get('y', 0);
    const mw = get('width', 400) * exp;
    const mh = get('height', 300) * exp;
    const invert = get('invert', 0) > 0;
    ctx.globalAlpha *= get('opacity', 100) / 100;
    ctx.beginPath();
    if (invert) ctx.rect(-10000, -10000, 20000, 20000);
    if (get('shape', 0) === 1) {
      ctx.ellipse(mx, my, Math.max(0.1, mw / 2), Math.max(0.1, mh / 2), 0, 0, Math.PI * 2);
    } else {
      ctx.rect(mx - mw / 2, my - mh / 2, mw, mh);
    }
    ctx.clip(invert ? 'evenodd' : 'nonzero');
  });
}

function getReadbackContext(ctx, env) {
  const readback = env.getReadbackCanvas(env.width, env.height);
  const readbackCtx = readback.getContext('2d', { willReadFrequently: true });
  readbackCtx.setTransform(1, 0, 0, 1, 0, 0);
  readbackCtx.globalAlpha = 1;
  readbackCtx.globalCompositeOperation = 'source-over';
  readbackCtx.filter = 'none';
  readbackCtx.clearRect(0, 0, env.width, env.height);
  readbackCtx.drawImage(ctx.canvas, 0, 0);
  return readbackCtx;
}

function withPixels(ctx, env, label, mutate) {
  try {
    const readbackCtx = getReadbackContext(ctx, env);
    const imgData = readbackCtx.getImageData(0, 0, env.width, env.height);
    mutate(imgData.data, env.width, env.height);
    readbackCtx.putImageData(imgData, 0, 0);
    withIdentity(ctx, () => {
      ctx.clearRect(0, 0, env.width, env.height);
      ctx.drawImage(readbackCtx.canvas, 0, 0);
    });
  } catch (e) {
    warnEffectErrorOnce(`RenderEngine ${label} effect error:`, e);
  }
}

function withIdentity(ctx, draw) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = 'none';
  ctx.shadowColor = 'transparent';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  draw();
  ctx.restore();
}

function collectParticleSprites(ctx, env, sourcesValue) {
  const sourceIds = parseLayerIds(sourcesValue).filter((id) => env.particleSources?.has(id));
  const canvases = sourceIds.length ? sourceIds.map((id) => env.particleSources.render(id)) : [ctx.canvas];
  return canvases.map((canvas) => createLayerSprites(canvas)).filter(Boolean);
}

function snapshotCanvas(ctx, env, slot) {
  const copy = env.getScratchCanvas(slot, env.width, env.height);
  const copyCtx = copy.getContext('2d');
  copyCtx.setTransform(1, 0, 0, 1, 0, 0);
  copyCtx.clearRect(0, 0, env.width, env.height);
  copyCtx.drawImage(ctx.canvas, 0, 0);
  return copy;
}

function applyLightness(data, amount) {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    const [r, g, b] = hslToRgb(h, s, Math.min(100, Math.max(0, l + amount)));
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
}

function morphAlpha(alpha, width, height, radius, erode) {
  const pick = erode ? Math.min : Math.max;
  const temp = new Uint8ClampedArray(alpha.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let v = alpha[row + x];
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let xx = x0; xx <= x1; xx++) v = pick(v, alpha[row + xx]);
      temp[row + x] = v;
    }
  }
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      let v = temp[y * width + x];
      for (let yy = y0; yy <= y1; yy++) v = pick(v, temp[yy * width + x]);
      alpha[y * width + x] = v;
    }
  }
}

function applyChromaKey(data, width, height, params) {
  const [kr, kg, kb] = hexToRgb(params.keyColor);
  const keyCb = -0.168736 * kr - 0.331264 * kg + 0.5 * kb;
  const keyCr = 0.5 * kr - 0.418688 * kg - 0.081312 * kb;
  const keyMagnitude = Math.hypot(keyCb, keyCr);
  const hasKeyHue = keyMagnitude > 1;
  const norm = hasKeyHue ? keyMagnitude : 128;
  const dirCb = hasKeyHue ? keyCb / keyMagnitude : 0;
  const dirCr = hasKeyHue ? keyCr / keyMagnitude : 0;
  const tolerance = Math.max(0, params.tolerance) / 100;
  const softness = Math.max(0, params.softness) / 100;
  const spill = Math.max(0, Math.min(100, params.spill)) / 100;
  const alpha = new Uint8ClampedArray(width * height);

  for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    let cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
    let cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
    const distance = Math.hypot(cb - keyCb, cr - keyCr) / norm;

    let keep;
    if (distance <= tolerance) keep = 0;
    else if (softness <= 0 || distance >= tolerance + softness) keep = 1;
    else keep = (distance - tolerance) / softness;
    alpha[p] = Math.round(data[i + 3] * keep);

    if (spill > 0 && hasKeyHue && alpha[p] > 0) {
      const towardKey = cb * dirCb + cr * dirCr;
      if (towardKey > 0) {
        cb -= dirCb * towardKey * spill;
        cr -= dirCr * towardKey * spill;
        data[i] = y + 1.402 * cr;
        data[i + 1] = y - 0.344136 * cb - 0.714136 * cr;
        data[i + 2] = y + 1.772 * cb;
      }
    }
  }

  const chokeRadius = Math.round(Math.abs(params.choke));
  if (chokeRadius > 0) morphAlpha(alpha, width, height, chokeRadius, params.choke > 0);

  for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
    if (params.viewMatte) {
      data[i] = alpha[p]; data[i + 1] = alpha[p]; data[i + 2] = alpha[p]; data[i + 3] = 255;
    } else {
      data[i + 3] = alpha[p];
    }
  }
}

function applyPixelate(data, width, height, blockSize) {
  for (let y = 0; y < height; y += blockSize) {
    for (let x = 0; x < width; x += blockSize) {
      const src = (y * width + x) * 4;
      const pr = data[src], pg = data[src + 1], pb = data[src + 2], pa = data[src + 3];
      for (let by = 0; by < blockSize && y + by < height; by++) {
        for (let bx = 0; bx < blockSize && x + bx < width; bx++) {
          const idx = ((y + by) * width + (x + bx)) * 4;
          data[idx] = pr; data[idx + 1] = pg; data[idx + 2] = pb; data[idx + 3] = pa;
        }
      }
    }
  }
}

function applyGrain(data, amount, monochrome, seed) {
  const strength = 100 * amount;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 5) {
    if (data[i + 3] === 0 || hashedRandom(seed, p) >= amount) continue;
    if (monochrome) {
      const n = (hashedRandom(seed, p + 1) - 0.5) * strength;
      data[i] += n; data[i + 1] += n; data[i + 2] += n;
    } else {
      data[i] += (hashedRandom(seed, p + 2) - 0.5) * strength;
      data[i + 1] += (hashedRandom(seed, p + 3) - 0.5) * strength;
      data[i + 2] += (hashedRandom(seed, p + 4) - 0.5) * strength;
    }
  }
}

function applyStatic(data, amount, seed) {
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    if (data[i + 3] === 0) continue;
    const n = (hashedRandom(seed, p) - 0.5) * 255 * amount;
    data[i] += n; data[i + 1] += n; data[i + 2] += n;
  }
}

function glitchRowShifts(height, offset, sliceNoise, seed, bandHeight) {
  const shifts = new Float32Array(height);
  for (let y = 0; y < height; y++) {
    const band = Math.floor(y / bandHeight);
    shifts[y] = hashedRandom(seed, band * 2) < sliceNoise
      ? Math.round((hashedRandom(seed, band * 2 + 1) - 0.5) * offset * 2)
      : offset;
  }
  return shifts;
}

function applyGlitch(data, width, height, rowShifts) {
  const copy = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    const shift = rowShifts[y];
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      const rIdx = (y * width + Math.min(width - 1, Math.max(0, x + shift))) * 4;
      const bIdx = (y * width + Math.min(width - 1, Math.max(0, x - shift))) * 4;
      data[dst] = copy[rIdx];
      data[dst + 2] = copy[bIdx + 2];
    }
  }
}

function applyChromaticAberration(data, width, height, redX, redY, blueX, blueY) {
  const copy = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    const redRow = y - redY;
    const blueRow = y - blueY;
    const redRowValid = redRow >= 0 && redRow < height;
    const blueRowValid = blueRow >= 0 && blueRow < height;
    const redRowStart = redRow * width;
    const blueRowStart = blueRow * width;
    let dst = y * width * 4;
    for (let x = 0; x < width; x++, dst += 4) {
      const rx = x - redX;
      const bx = x - blueX;
      let red = 0;
      let redAlpha = 0;
      let blue = 0;
      let blueAlpha = 0;
      if (redRowValid && rx >= 0 && rx < width) {
        const src = (redRowStart + rx) * 4;
        red = copy[src];
        redAlpha = copy[src + 3];
      }
      if (blueRowValid && bx >= 0 && bx < width) {
        const src = (blueRowStart + bx) * 4;
        blue = copy[src + 2];
        blueAlpha = copy[src + 3];
      }
      const alpha = copy[dst + 3];
      data[dst] = red;
      data[dst + 2] = blue;
      data[dst + 3] = alpha > redAlpha ? (alpha > blueAlpha ? alpha : blueAlpha) : (redAlpha > blueAlpha ? redAlpha : blueAlpha);
    }
  }
}

function applySharpen(data, width, height, amount) {
  const copy = new Uint8ClampedArray(data);
  const center = 1 + 4 * amount;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const up = i - width * 4, down = i + width * 4;
      for (let c = 0; c < 3; c++) {
        data[i + c] = copy[i + c] * center - amount * (copy[up + c] + copy[down + c] + copy[i - 4 + c] + copy[i + 4 + c]);
      }
    }
  }
}

function applyEmboss(data, width, height, depth) {
  const copy = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = (Math.max(0, y - 1) * width + Math.max(0, x - 1)) * 4;
      const b = (Math.min(height - 1, y + 1) * width + Math.min(width - 1, x + 1)) * 4;
      const diff = luminance(copy[b], copy[b + 1], copy[b + 2]) - luminance(copy[a], copy[a + 1], copy[a + 2]);
      const v = 128 + diff * depth;
      data[i] = v; data[i + 1] = v; data[i + 2] = v;
    }
  }
}

function applyDuotone(data, darkHex, lightHex, amount) {
  const dark = hexToRgb(darkHex);
  const light = hexToRgb(lightHex);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const t = luminance(data[i], data[i + 1], data[i + 2]) / 255;
    for (let c = 0; c < 3; c++) {
      const mapped = dark[c] + (light[c] - dark[c]) * t;
      data[i + c] = data[i + c] + (mapped - data[i + c]) * amount;
    }
  }
}

function applyThreshold(data, cutoff) {
  for (let i = 0; i < data.length; i += 4) {
    const v = luminance(data[i], data[i + 1], data[i + 2]) >= cutoff ? 255 : 0;
    data[i] = v; data[i + 1] = v; data[i + 2] = v;
  }
}

function applyPosterize(data, levels) {
  const step = 255 / (levels - 1);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.round(data[i] / step) * step;
    data[i + 1] = Math.round(data[i + 1] / step) * step;
    data[i + 2] = Math.round(data[i + 2] / step) * step;
  }
}

function applyDenoise(ctx, env, key, strength) {
  withPixels(ctx, env, 'denoise', (data, width, height) => {
    const prev = env.denoiseFrames.get(key);
    const isContinuous = prev &&
      prev.width === width &&
      prev.height === height &&
      env.time >= prev.time &&
      env.time - prev.time <= 3 / 30;
    if (isContinuous) {
      const prevWeight = strength * 0.5;
      const currentWeight = 1 - prevWeight;
      for (let i = 0; i < data.length; i += 4) {
        data[i] = data[i] * currentWeight + prev.data[i] * prevWeight;
        data[i + 1] = data[i + 1] * currentWeight + prev.data[i + 1] * prevWeight;
        data[i + 2] = data[i + 2] * currentWeight + prev.data[i + 2] * prevWeight;
      }
    }
    env.denoiseFrames.set(key, { width, height, time: env.time, data: new Uint8ClampedArray(data) });
  });
}

function applyDirectionalBlur(ctx, env, angleDeg, length) {
  if (length < 1) return;
  const copy = snapshotCanvas(ctx, env, 'directional');
  const samples = Math.max(2, Math.min(32, Math.ceil(length) + 1));
  const angle = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  withIdentity(ctx, () => {
    ctx.clearRect(0, 0, env.width, env.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1 / samples;
    for (let s = 0; s < samples; s++) {
      const d = (s / (samples - 1) - 0.5) * length;
      ctx.drawImage(copy, dx * d, dy * d);
    }
  });
}

function applyRadialBlur(ctx, env, type, amount, centerX, centerY) {
  if (!(amount > 0)) return;
  const copy = snapshotCanvas(ctx, env, 'radial');
  const cx = env.width / 2 + centerX * env.pxScale;
  const cy = env.height / 2 + centerY * env.pxScale;
  const samples = Math.max(4, Math.min(40, Math.ceil(amount * 0.6) + 4));
  withIdentity(ctx, () => {
    ctx.clearRect(0, 0, env.width, env.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1 / samples;
    for (let s = 0; s < samples; s++) {
      const t = s / (samples - 1) - 0.5;
      if (type === 'spin') {
        const angle = (t * amount * 0.6 * Math.PI) / 180;
        const c = Math.cos(angle);
        const sn = Math.sin(angle);
        ctx.setTransform(c, sn, -sn, c, cx - c * cx + sn * cy, cy - sn * cx - c * cy);
      } else {
        const scale = 1 + (t * amount) / 200;
        ctx.setTransform(scale, 0, 0, scale, cx - cx * scale, cy - cy * scale);
      }
      ctx.drawImage(copy, 0, 0);
    }
  });
}

const DISPLACE_GRID_STEP = 8;

function turbulenceGrid(width, height, amount, size, evolution, seed) {
  const step = DISPLACE_GRID_STEP;
  const gridW = Math.ceil(width / step) + 2;
  const gridH = Math.ceil(height / step) + 2;
  const offsets = new Float32Array(gridW * gridH * 2);
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const nx = (gx * step) / size;
      const ny = (gy * step) / size;
      const i = (gy * gridW + gx) * 2;
      offsets[i] = amount * fractalNoise3(nx, ny, evolution, seed, 2);
      offsets[i + 1] = amount * fractalNoise3(nx + 19.1, ny + 7.3, evolution, seed + 5, 2);
    }
  }
  return { offsets, gridW, gridH };
}

function applyTurbulentDisplace(data, width, height, grid) {
  const step = DISPLACE_GRID_STEP;
  const { offsets, gridW } = grid;
  const copy = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    const gyf = y / step;
    const gy = Math.floor(gyf);
    const ty = gyf - gy;
    for (let x = 0; x < width; x++) {
      const gxf = x / step;
      const gx = Math.floor(gxf);
      const tx = gxf - gx;
      const i00 = (gy * gridW + gx) * 2;
      const i10 = i00 + 2;
      const i01 = i00 + gridW * 2;
      const i11 = i01 + 2;
      const dx = (offsets[i00] * (1 - tx) + offsets[i10] * tx) * (1 - ty) + (offsets[i01] * (1 - tx) + offsets[i11] * tx) * ty;
      const dy = (offsets[i00 + 1] * (1 - tx) + offsets[i10 + 1] * tx) * (1 - ty) + (offsets[i01 + 1] * (1 - tx) + offsets[i11 + 1] * tx) * ty;
      const sx = Math.min(width - 1, Math.max(0, Math.round(x + dx)));
      const sy = Math.min(height - 1, Math.max(0, Math.round(y + dy)));
      const dst = (y * width + x) * 4;
      const src = (sy * width + sx) * 4;
      data[dst] = copy[src];
      data[dst + 1] = copy[src + 1];
      data[dst + 2] = copy[src + 2];
      data[dst + 3] = copy[src + 3];
    }
  }
}

function applyLightLeak(ctx, w, h, params, time) {
  const intensity = Math.max(0, Math.min(1, params.intensity));
  if (intensity === 0) return;
  const t = time * params.speed * 0.35;
  const reach = Math.max(w, h) * Math.max(0.05, params.size);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let b = 0; b < 3; b++) {
    const x = (w / 2) * 1.2 * fractalNoise3(t, b * 7.1, 0, params.seed);
    const y = (h / 2) * 1.2 * fractalNoise3(t, b * 7.1 + 3.3, 0, params.seed + 1);
    const radius = reach * (0.6 + 0.4 * (fractalNoise3(t, b * 2.9, 5, params.seed + 2) + 1) / 2);
    const [r, g, bl] = hexToRgb(b === 1 ? params.color2 : params.color);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${r}, ${g}, ${bl}, ${intensity})`);
    gradient.addColorStop(0.45, `rgba(${r}, ${g}, ${bl}, ${intensity * 0.45})`);
    gradient.addColorStop(1, `rgba(${r}, ${g}, ${bl}, 0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

function applyMirrorFlip(ctx, env, flipH, flipV) {
  if (!flipH && !flipV) return;
  const copy = snapshotCanvas(ctx, env, 'mirror');
  withIdentity(ctx, () => {
    ctx.clearRect(0, 0, env.width, env.height);
    ctx.setTransform(flipH ? -1 : 1, 0, 0, flipV ? -1 : 1, flipH ? env.width : 0, flipV ? env.height : 0);
    ctx.drawImage(copy, 0, 0);
  });
}

function applyOuterGlow(ctx, env, color, intensity, radius, threshold) {
  if (intensity <= 0) return;
  const glow = env.getScratchCanvas('glow', env.width, env.height);
  const glowCtx = glow.getContext('2d');
  const [gr, gg, gb] = hexToRgb(color);
  const cutoff = threshold * 255;
  try {
    const source = getReadbackContext(ctx, env).getImageData(0, 0, env.width, env.height);
    const data = source.data;
    for (let i = 0; i < data.length; i += 4) {
      const bright = luminance(data[i], data[i + 1], data[i + 2]) >= cutoff;
      data[i] = gr; data[i + 1] = gg; data[i + 2] = gb;
      if (!bright) data[i + 3] = 0;
    }
    glowCtx.setTransform(1, 0, 0, 1, 0, 0);
    glowCtx.putImageData(source, 0, 0);
  } catch (e) {
    warnEffectErrorOnce('RenderEngine outer-glow effect error:', e);
    return;
  }
  withIdentity(ctx, () => {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.globalAlpha = intensity;
    if (radius > 0) ctx.filter = `blur(${radius}px)`;
    ctx.drawImage(glow, 0, 0);
  });
}

export function applyPostEffects(ctx, track, transform, env) {
  const effects = track.effects || [];
  const w = env.layerWidth;
  const h = env.layerHeight;
  const k = env.pxScale;
  const frameSeed = Math.round(env.time * 1000);

  effects.forEach((effect) => {
    const get = (id, def) => effectParam(transform, effect, id, def);
    switch (effect.id) {
      case 'hue-saturation': {
        const amount = get('lightness', 0);
        if (amount !== 0) withPixels(ctx, env, 'lightness', (data) => applyLightness(data, amount));
        break;
      }
      case 'chroma-key': {
        const params = {
          keyColor: get('keyColor', '#00ff00'),
          tolerance: get('tolerance', 35),
          softness: get('smoothness', 15),
          spill: get('spill', 60),
          choke: (Number(get('choke', 0)) || 0) * k,
          viewMatte: Number(get('viewMatte', 0)) > 0,
        };
        withPixels(ctx, env, 'chroma-key', (data, width, height) => applyChromaKey(data, width, height, params));
        break;
      }
      case 'vignette': {
        const amt = get('amount', 50) / 100;
        const midpoint = get('midpoint', 50) / 100;
        const feather = get('feather', 80);
        const radius = Math.hypot(w, h) / 2;
        const grad = ctx.createRadialGradient(0, 0, radius * midpoint, 0, 0, radius + feather);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${amt})`);
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = grad;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.restore();
        break;
      }
      case 'pixelate': {
        const blockSize = Math.max(1, Math.round(Math.max(2, get('blockSize', 12)) * k));
        if (blockSize > 1) withPixels(ctx, env, 'pixelate', (data, width, height) => applyPixelate(data, width, height, blockSize));
        break;
      }
      case 'stroke-border': {
        const size = Math.max(0, get('size', 5));
        ctx.save();
        ctx.globalAlpha *= get('opacity', 100) / 100;
        ctx.strokeStyle = get('color', '#ffffff');
        ctx.lineWidth = size;
        ctx.strokeRect(-w / 2 + size / 2, -h / 2 + size / 2, Math.max(0, w - size), Math.max(0, h - size));
        ctx.restore();
        break;
      }
      case 'color-overlay': {
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = get('color', '#ff0055');
        ctx.globalAlpha *= get('opacity', 50) / 100;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.restore();
        break;
      }
      case 'threshold': {
        const cutoff = get('cutoff', 128);
        withPixels(ctx, env, 'threshold', (data) => applyThreshold(data, cutoff));
        break;
      }
      case 'posterize': {
        const levels = Math.max(2, get('levels', 6));
        withPixels(ctx, env, 'posterize', (data) => applyPosterize(data, levels));
        break;
      }
      case 'noise-grain': {
        const amount = get('amount', 25) / 100;
        const mono = Number(get('monochrome', 1)) > 0;
        if (amount > 0) withPixels(ctx, env, 'noise-grain', (data) => applyGrain(data, amount, mono, frameSeed));
        break;
      }
      case 'denoise': {
        const strength = Math.max(0, Math.min(100, get('strength', 30))) / 100;
        applyDenoise(ctx, env, `${env.cacheKey}_${effect.instanceId}`, strength);
        break;
      }
      case 'crt-scanlines': {
        const density = Math.max(2, get('density', 6));
        const noise = get('noise', 15) / 100;
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = `rgba(0, 0, 0, ${get('opacity', 40) / 100})`;
        for (let y = -h / 2; y < h / 2; y += density * 2) {
          ctx.fillRect(-w / 2, y, w, density);
        }
        ctx.restore();
        if (noise > 0) withPixels(ctx, env, 'crt-noise', (data) => applyStatic(data, noise, frameSeed + 17));
        break;
      }
      case 'glitch-rgb': {
        const offset = Math.round(get('offset', 12) * k);
        const sliceNoise = get('sliceNoise', 30) / 100;
        const frequency = Math.max(0, get('frequency', 8));
        const seed = frequency > 0 ? Math.floor(env.time * frequency) + 1 : 0;
        const bandHeight = Math.max(1, Math.round(8 * k));
        const rowShifts = glitchRowShifts(env.height, offset, sliceNoise, seed, bandHeight);
        if (!gpuGlitch(ctx, env.width, env.height, rowShifts)) {
          withPixels(ctx, env, 'glitch-rgb', (data, width, height) => applyGlitch(data, width, height, rowShifts));
        }
        break;
      }
      case 'chromatic-aberration': {
        const rx = Math.round(get('redShiftX', 5) * k);
        const ry = Math.round(get('redShiftY', 0) * k);
        const bx = Math.round(get('blueShiftX', -5) * k);
        const by = Math.round(get('blueShiftY', 0) * k);
        if ((rx || ry || bx || by) && !gpuChromaticAberration(ctx, env.width, env.height, rx, ry, bx, by)) {
          withPixels(ctx, env, 'chromatic-aberration', (data, width, height) => applyChromaticAberration(data, width, height, rx, ry, bx, by));
        }
        break;
      }
      case 'directional-blur':
        applyDirectionalBlur(ctx, env, get('angle', 0), get('length', 20) * k);
        break;
      case 'sharpen': {
        const amount = get('amount', 50) / 100;
        if (amount > 0) withPixels(ctx, env, 'sharpen', (data, width, height) => applySharpen(data, width, height, amount));
        break;
      }
      case 'emboss': {
        const depth = Math.max(1, get('depth', 3));
        withPixels(ctx, env, 'emboss', (data, width, height) => applyEmboss(data, width, height, depth));
        break;
      }
      case 'color-tint': {
        const amount = get('amount', 100) / 100;
        if (amount > 0) withPixels(ctx, env, 'color-tint', (data) => applyDuotone(data, get('blackTint', '#000000'), get('whiteTint', '#ffffff'), amount));
        break;
      }
      case 'gradient-map': {
        const amount = get('amount', 80) / 100;
        if (amount > 0) withPixels(ctx, env, 'gradient-map', (data) => applyDuotone(data, get('startColor', '#0f0c29'), get('endColor', '#24243e'), amount));
        break;
      }
      case 'mirror-flip':
        applyMirrorFlip(ctx, env, Number(get('flipH', 1)) > 0, Number(get('flipV', 0)) > 0);
        break;
      case 'radial-blur':
        applyRadialBlur(ctx, env, get('type', 'zoom'), Number(get('amount', 30)) || 0, Number(get('centerX', 0)) || 0, Number(get('centerY', 0)) || 0);
        break;
      case 'turbulent-displace': {
        const amount = (Number(get('amount', 20)) || 0) * k;
        const size = Math.max(4, (Number(get('size', 120)) || 120) * k);
        const evolution = env.time * (Number(get('evolutionSpeed', 1)) || 0);
        const seed = Math.round(Number(get('seed', 1)) || 0);
        if (amount === 0) break;
        const grid = turbulenceGrid(env.width, env.height, amount, size, evolution, seed);
        if (!gpuDisplace(ctx, env.width, env.height, grid.offsets, grid.gridW, grid.gridH, DISPLACE_GRID_STEP)) {
          withPixels(ctx, env, 'turbulent-displace', (data, width, height) => applyTurbulentDisplace(data, width, height, grid));
        }
        break;
      }
      case 'light-leak':
        applyLightLeak(ctx, w, h, {
          color: get('color', '#ff5a1f'),
          color2: get('color2', '#fff1c2'),
          intensity: (Number(get('intensity', 70)) || 0) / 100,
          size: (Number(get('size', 60)) || 0) / 100,
          speed: Number(get('speed', 1)) || 0,
          seed: Math.round(Number(get('seed', 1)) || 0),
        }, env.time);
        break;
      case 'particles': {
        const shape = get('shape', 'dot');
        const layerSprites = shape === 'file' ? collectParticleSprites(ctx, env, get('sources', '')) : null;
        if (!(Number(get('keepLayer', 0)) > 0)) withIdentity(ctx, () => ctx.clearRect(0, 0, env.width, env.height));
        drawParticles(ctx, {
          mode: get('mode', 'drift'),
          shape,
          layerSprites,
          count: Number(get('count', 150)) || 0,
          size: Number(get('size', 8)) || 0,
          sizeVariation: Number(get('sizeVariation', 60)) || 0,
          speed: Number(get('speed', 40)) || 0,
          gravity: Number(get('gravity', 0)) || 0,
          spin: Number(get('spin', 90)) || 0,
          tumble: Number(get('tumble', 0)) > 0,
          depth: Number(get('depth', 40)) || 0,
          color: get('color', '#111111'),
          color2: get('color2', '#ff5a1f'),
          color2Mix: Number(get('color2Mix', 30)) || 0,
          opacity: Number(get('opacity', 100)) || 0,
          seed: Math.round(Number(get('seed', 1)) || 0),
          burstTime: Number(get('burstTime', 0)) || 0,
          positionX: Number(get('positionX', 0)) || 0,
          positionY: Number(get('positionY', 0)) || 0,
          positionZ: Number(get('positionZ', 0)) || 0,
          rotationX: Number(get('rotationX', 0)) || 0,
          rotationY: Number(get('rotationY', 0)) || 0,
          fieldDepth: Number(get('fieldDepth', 0)) || 0,
          loopDepth: Number(get('loopDepth', 0)) > 0,
          camera: Number(get('useCamera', 0)) > 0 ? env.particleCamera?.camera ?? null : null,
          cameraFocal: env.particleCamera?.focal ?? 0,
          depthOfField: Number(get('useCamera', 0)) > 0 ? env.particleCamera?.depthOfField ?? null : null,
        }, { width: w, height: h }, env.time);
        break;
      }
      case 'outer-glow':
        applyOuterGlow(ctx, env, get('color', '#00ffff'), get('intensity', 80) / 100, get('radius', 25) * k, get('threshold', 10) / 100);
        break;
      default:
        break;
    }
  });
}
