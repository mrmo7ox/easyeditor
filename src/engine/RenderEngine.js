import { getInterpolatedTransform, getInterpolatedValue } from '../utils/interpolation';
import { getAllEffects } from '../text-effects';
import { buildAudioEffectChain, updateAudioEffectChain } from '../utils/audioEffects';
import { isRTL, processBiDiText } from '../utils/arabicShaper';

const lastDenoiseFrameMap = new Map();

/**
 * Maps composition time to source-media time for a clip, honoring a keyframeable
 * speed (%) transform property and a track-level reverse flag. Speed is integrated
 * (numerically, sampled in fixed steps) rather than looked up pointwise, since the
 * clip's effective source position is the accumulation of speed over elapsed time,
 * not the speed value at a single instant. Reverse flips the direction that source
 * time advances, anchored at the clip's sourceOffset.
 */
function resolveClipSourceTime(transform, clipStart, compTime, sourceOffset, reverse) {
  const elapsed = Math.max(0, compTime - clipStart);
  const speedProp = transform?.speed;
  const hasKeyframes = speedProp && Array.isArray(speedProp.keyframes) && speedProp.keyframes.length > 1;

  let consumed;
  if (!hasKeyframes) {
    const speedPct = typeof speedProp === 'number' ? speedProp : (speedProp?.value ?? 100);
    const speedFactor = Math.max(0.01, speedPct || 100) / 100;
    consumed = elapsed * speedFactor;
  } else {
    const steps = Math.min(240, Math.max(20, Math.round(elapsed / 0.05)));
    const dt = elapsed / steps;
    let acc = 0;
    for (let i = 0; i < steps; i++) {
      const sampleTime = clipStart + (i + 0.5) * dt;
      const speedPct = getInterpolatedValue(speedProp, sampleTime, transform, 'speed');
      const speedFactor = Math.max(0.01, speedPct ?? 100) / 100;
      acc += speedFactor * dt;
    }
    consumed = acc;
  }

  return reverse ? (sourceOffset - consumed) : (sourceOffset + consumed);
}

// These effect catch blocks run every rendered frame (playback/export). If an effect
// throws on every frame, logging with console.warn's default formatting at 30-60Hz
// floods devtools and can itself tank frame rate — so warn once per distinct message.
const warnedEffectErrors = new Set();
function warnEffectErrorOnce(message, error) {
  if (warnedEffectErrors.has(message)) return;
  warnedEffectErrors.add(message);
  console.warn(message, error);
}

/**
 * Seeded PRNG (mulberry32) — deterministic per seed, unlike Math.random().
 * Used for noise-grain so frames are stable during multi-pass export.
 */
function seededRandom(seed) {
  let t = (seed >>> 0) + 0x6D2B79F5;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Convert RGB (0-255) to HSL (h: 0-360, s: 0-100, l: 0-100).
 */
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

/**
 * Convert HSL (h: 0-360, s: 0-100, l: 0-100) to RGB (0-255).
 */
function hslToRgb(h, s, l) {
  h /= 360; s /= 100; l /= 100;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1/6) return p + (q - p) * 6 * t;
    if (t < 1/2) return q;
    if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(p, q, h + 1/3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1/3) * 255),
  ];
}

function applyPreLayerEffects(ctx, track, transform) {
  if (!track.effects || track.effects.length === 0) return;

  let filters = [];

  track.effects.forEach((effect) => {
    const getVal = (id, def) => transform[`effect_${effect.instanceId}_${id}`] ?? def;

    switch (effect.id) {
      case 'gaussian-blur': {
        const radius = getVal('radius', 15);
        if (radius > 0) filters.push(`blur(${radius}px)`);
        break;
      }
      case 'brightness-contrast': {
        const b = getVal('brightness', 0);
        const c = getVal('contrast', 0);
        if (b !== 0) filters.push(`brightness(${100 + b}%)`);
        if (c !== 0) filters.push(`contrast(${100 + c}%)`);
        break;
      }
      case 'hue-saturation': {
        const h = getVal('hue', 0);
        const s = getVal('saturation', 0);
        // NOTE: Lightness is handled in post-processing (applyPostLayerEffects) via HSL pixel math
        if (h !== 0) filters.push(`hue-rotate(${h}deg)`);
        if (s !== 0) filters.push(`saturate(${100 + s}%)`);
        break;
      }
      case 'invert-colors': {
        const amt = getVal('amount', 100);
        if (amt > 0) filters.push(`invert(${amt}%)`);
        break;
      }
      case 'sepia': {
        const amt = getVal('amount', 80);
        if (amt > 0) filters.push(`sepia(${amt}%)`);
        break;
      }
      case 'drop-shadow': {
        const color = getVal('color', '#000000');
        const opacity = getVal('opacity', 75) / 100;
        const angle = (getVal('angle', 135) * Math.PI) / 180;
        const dist = getVal('distance', 15);
        const blur = getVal('blur', 10);

        const r = parseInt(color.slice(1, 3), 16) || 0;
        const g = parseInt(color.slice(3, 5), 16) || 0;
        const b = parseInt(color.slice(5, 7), 16) || 0;

        ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${opacity})`;
        ctx.shadowBlur = blur;
        ctx.shadowOffsetX = Math.cos(angle) * dist;
        ctx.shadowOffsetY = Math.sin(angle) * dist;
        break;
      }
      case 'outer-glow': {
        const color = getVal('color', '#00ffff');
        const intensity = getVal('intensity', 80) / 100;
        const radius = getVal('radius', 25);
        const r = parseInt(color.slice(1, 3), 16) || 0;
        const g = parseInt(color.slice(3, 5), 16) || 0;
        const b = parseInt(color.slice(5, 7), 16) || 0;

        ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${intensity})`;
        ctx.shadowBlur = radius;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        break;
      }
      case 'box-blur': {
        const bx = getVal('blurX', 10);
        const by = getVal('blurY', 10);
        const avg = (bx + by) / 2;
        if (avg > 0) filters.push(`blur(${avg}px)`);
        break;
      }
      case 'mask-cutout': {
        const shapeType = getVal('shape', 0);
        const mx = getVal('x', 0);
        const my = getVal('y', 0);
        const exp = getVal('expansion', 100) / 100;
        const mw = getVal('width', 400) * exp;
        const mh = getVal('height', 300) * exp;
        const opacity = getVal('opacity', 100) / 100;
        const invert = getVal('invert', 0);

        ctx.globalAlpha *= opacity;
        ctx.beginPath();
        if (invert > 0) {
            ctx.rect(-10000, -10000, 20000, 20000);
        }
        if (shapeType === 1) {
            ctx.ellipse(mx, my, Math.max(0.1, mw / 2), Math.max(0.1, mh / 2), 0, 0, Math.PI * 2);
        } else {
            ctx.rect(mx - mw / 2, my - mh / 2, mw, mh);
        }
        if (invert > 0) {
            ctx.clip('evenodd');
        } else {
            ctx.clip();
        }
        break;
      }
    }
  });

  if (filters.length > 0) {
    ctx.filter = filters.join(' ');
  }
}

function applyPostLayerEffects(ctx, track, transform, w, h, timeOffset = 0) {
  if (!track.effects || track.effects.length === 0) return;

  track.effects.forEach((effect) => {
    const getVal = (id, def) => transform[`effect_${effect.instanceId}_${id}`] ?? def;

    switch (effect.id) {
      case 'hue-saturation': {
        // BUG-07: Lightness is handled here via pixel-level HSL conversion (correct),
        // while hue-rotate and saturate CSS filters are applied in applyPreLayerEffects.
        const l = getVal('lightness', 0);
        if (l !== 0) {
          const rw = Math.max(1, Math.round(w));
          const rh = Math.max(1, Math.round(h));
          try {
            const imgData = ctx.getImageData(0, 0, rw, rh);
            const data = imgData.data;
            for (let i = 0; i < data.length; i += 4) {
              if (data[i + 3] === 0) continue;
              const [hh, ss, ll] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
              const newL = Math.min(100, Math.max(0, ll + l));
              const [nr, ng, nb] = hslToRgb(hh, ss, newL);
              data[i] = nr; data[i + 1] = ng; data[i + 2] = nb;
            }
            ctx.putImageData(imgData, 0, 0);
          } catch (e) {
            warnEffectErrorOnce("RenderEngine lightness effect error:", e);
          }
        }
        break;
      }
      case 'chroma-key': {
        const keyColor = getVal('keyColor', '#00ff00');
        const tol = getVal('tolerance', 35);
        const smooth = getVal('smoothness', 15);
        const spill = getVal('spill', 60);

        const kr = parseInt(keyColor.slice(1, 3), 16) || 0;
        const kg = parseInt(keyColor.slice(3, 5), 16) || 0;
        const kb = parseInt(keyColor.slice(5, 7), 16) || 0;

        const rw = Math.max(1, Math.min(2048, Math.round(w)));
        const rh = Math.max(1, Math.min(2048, Math.round(h)));

        try {
          const imgData = ctx.getImageData(0, 0, rw, rh);
          const data = imgData.data;

          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];

            const diff = Math.sqrt((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2) / 4.41;

            if (diff < tol) {
              data[i + 3] = 0;
            } else if (diff < tol + smooth) {
              const alphaRatio = (diff - tol) / smooth;
              data[i + 3] = Math.round(data[i + 3] * alphaRatio);
            }

            if (spill > 0 && g > r && g > b) {
              const maxVal = Math.max(r, b);
              const excess = g - maxVal;
              data[i + 1] = Math.round(g - excess * (spill / 100));
            }
          }
          ctx.putImageData(imgData, 0, 0);
        } catch (e) {
          warnEffectErrorOnce("RenderEngine chroma-key effect error:", e);
        }
        break;
      }
      case 'vignette': {
        const amt = getVal('amount', 50) / 100;
        const midpoint = getVal('midpoint', 50) / 100;
        const feather = getVal('feather', 80);

        // Use Math.hypot so the gradient reaches all four corners of wide/tall layers
        const radius = Math.hypot(w, h) / 2;
        const grad = ctx.createRadialGradient(0, 0, radius * midpoint, 0, 0, radius + feather);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${amt})`);

        ctx.fillStyle = grad;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        break;
      }
      case 'pixelate': {
        const blockSize = Math.max(2, getVal('blockSize', 12));
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        try {
          const imgData = ctx.getImageData(0, 0, rw, rh);
          const data = imgData.data;

          for (let y = 0; y < rh; y += blockSize) {
            for (let x = 0; x < rw; x += blockSize) {
              const pixelIdx = (y * rw + x) * 4;
              const pr = data[pixelIdx];
              const pg = data[pixelIdx + 1];
              const pb = data[pixelIdx + 2];
              const pa = data[pixelIdx + 3];

              for (let by = 0; by < blockSize && (y + by) < rh; by++) {
                for (let bx = 0; bx < blockSize && (x + bx) < rw; bx++) {
                  const idx = ((y + by) * rw + (x + bx)) * 4;
                  data[idx] = pr;
                  data[idx + 1] = pg;
                  data[idx + 2] = pb;
                  data[idx + 3] = pa;
                }
              }
            }
          }
          ctx.putImageData(imgData, 0, 0);
        } catch (e) {
          warnEffectErrorOnce("RenderEngine pixelate effect error:", e);
        }
        break;
      }
      case 'stroke-border': {
        const color = getVal('color', '#ffffff');
        const size = getVal('size', 5);
        const opacity = getVal('opacity', 100) / 100;

        ctx.save();
        ctx.globalAlpha *= opacity;
        ctx.strokeStyle = color;
        ctx.lineWidth = size;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.restore();
        break;
      }
      case 'color-overlay': {
        const color = getVal('color', '#ff0055');
        const opacity = getVal('opacity', 50) / 100;

        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = color;
        ctx.globalAlpha *= opacity;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.restore();
        break;
      }
      case 'threshold': {
        const cutoff = getVal('cutoff', 128);
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        try {
          const imgData = ctx.getImageData(0, 0, rw, rh);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            const gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
            const v = gray >= cutoff ? 255 : 0;
            data[i] = v; data[i + 1] = v; data[i + 2] = v;
          }
          ctx.putImageData(imgData, 0, 0);
        } catch (e) {
          warnEffectErrorOnce("RenderEngine threshold effect error:", e);
        }
        break;
      }
      case 'posterize': {
        const levels = Math.max(2, getVal('levels', 6));
        const step = 255 / (levels - 1);
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        try {
          const imgData = ctx.getImageData(0, 0, rw, rh);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            data[i] = Math.round(Math.round(data[i] / step) * step);
            data[i + 1] = Math.round(Math.round(data[i + 1] / step) * step);
            data[i + 2] = Math.round(Math.round(data[i + 2] / step) * step);
          }
          ctx.putImageData(imgData, 0, 0);
        } catch (e) {
          warnEffectErrorOnce("RenderEngine posterize effect error:", e);
        }
        break;
      }
      case 'noise-grain': {
        const amt = getVal('amount', 25) / 100;
        const mono = getVal('monochrome', 1);
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        // BUG-15: Use a seeded PRNG so noise is stable per-frame during export
        const baseSeed = Math.round((transform.__timeOffset ?? 0) * 1000);
        try {
          const imgData = ctx.getImageData(0, 0, rw, rh);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] > 0 && seededRandom(baseSeed + i) < amt) {
              const noiseVal = (seededRandom(baseSeed + i + 1) - 0.5) * 100 * amt;
              if (mono) {
                data[i] = Math.min(255, Math.max(0, data[i] + noiseVal));
                data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + noiseVal));
                data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + noiseVal));
              } else {
                data[i]     = Math.min(255, Math.max(0, data[i]     + (seededRandom(baseSeed + i + 2) - 0.5) * 100 * amt));
                data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + (seededRandom(baseSeed + i + 3) - 0.5) * 100 * amt));
                data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + (seededRandom(baseSeed + i + 4) - 0.5) * 100 * amt));
              }
            }
          }
          ctx.putImageData(imgData, 0, 0);
        } catch (e) {
          warnEffectErrorOnce("RenderEngine noise-grain effect error:", e);
        }
        break;
      }
      case 'denoise': {
        const strength = Math.max(0, Math.min(100, getVal('strength', 30))) / 100;
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        const denoiseKey = `${track.id}_${effect.instanceId}`;

        try {
          const imgData = ctx.getImageData(0, 0, rw, rh);
          const data = imgData.data;

          const prevInfo = lastDenoiseFrameMap.get(denoiseKey);

          const isContinuous = prevInfo && 
            prevInfo.width === rw && 
            prevInfo.height === rh && 
            Math.abs(timeOffset - prevInfo.time) <= (3 / 30) &&
            timeOffset >= prevInfo.time;

          if (isContinuous && prevInfo.data) {
            const prevData = prevInfo.data;
            const alphaWeight = strength * 0.5;
            const currentWeight = 1 - alphaWeight;

            for (let i = 0; i < data.length; i += 4) {
              data[i] = Math.round(data[i] * currentWeight + prevData[i] * alphaWeight);
              data[i + 1] = Math.round(data[i + 1] * currentWeight + prevData[i + 1] * alphaWeight);
              data[i + 2] = Math.round(data[i + 2] * currentWeight + prevData[i + 2] * alphaWeight);
            }
            ctx.putImageData(imgData, 0, 0);
          }

          lastDenoiseFrameMap.set(denoiseKey, {
            width: rw,
            height: rh,
            time: timeOffset,
            data: new Uint8ClampedArray(data)
          });
        } catch (e) {
          warnEffectErrorOnce("RenderEngine denoise effect error:", e);
        }
        break;
      }
      case 'crt-scanlines': {
        const density = Math.max(2, getVal('density', 6));
        const opacity = getVal('opacity', 40) / 100;

        ctx.save();
        ctx.fillStyle = `rgba(0, 0, 0, ${opacity})`;
        for (let y = -h / 2; y < h / 2; y += density * 2) {
          ctx.fillRect(-w / 2, y, w, density);
        }
        ctx.restore();
        break;
      }
      case 'glitch-rgb': {
        const offset = getVal('offset', 12);
        const sliceNoise = getVal('sliceNoise', 30) / 100;
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        try {
          const imgData = ctx.getImageData(0, 0, rw, rh);
          const copy = new Uint8ClampedArray(imgData.data);
          const data = imgData.data;

          const off = Math.round(offset);
          for (let y = 0; y < rh; y++) {
            const shift = (Math.random() < sliceNoise) ? Math.round((Math.random() - 0.5) * off * 2) : off;
            for (let x = 0; x < rw; x++) {
              const srcIdx = (y * rw + x) * 4;
              const rIdx = (y * rw + Math.min(rw - 1, Math.max(0, x + shift))) * 4;
              const bIdx = (y * rw + Math.min(rw - 1, Math.max(0, x - shift))) * 4;

              data[srcIdx] = copy[rIdx];
              data[srcIdx + 2] = copy[bIdx + 2];
            }
          }
          ctx.putImageData(imgData, 0, 0);
        } catch (e) {
          warnEffectErrorOnce("RenderEngine glitch-rgb effect error:", e);
        }
        break;
      }
    }
  });
}

function applyAdjustmentLayer(ctx, compWidth, compHeight, track, transform, timeOffset = 0) {
  if (!track || !ctx) return;
  const w = compWidth || 1920;
  const h = compHeight || 1080;

  // 1. Create an offscreen canvas containing the current composition state below this adjustment layer
  const offscreen = document.createElement('canvas');
  offscreen.width = w;
  offscreen.height = h;
  const offCtx = offscreen.getContext('2d');

  // Copy current main composition canvas content
  offCtx.drawImage(ctx.canvas, 0, 0, w, h);

  // 2. Apply pre-layer and post-layer effects to the offscreen canvas
  if (track.effects && Array.isArray(track.effects) && track.effects.length > 0) {
    applyPreLayerEffects(offCtx, track, transform);

    if (offCtx.filter && offCtx.filter !== 'none') {
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = w;
      tempCanvas.height = h;
      const tempCtx = tempCanvas.getContext('2d');
      tempCtx.drawImage(offscreen, 0, 0, w, h);

      offCtx.clearRect(0, 0, w, h);
      offCtx.drawImage(tempCanvas, 0, 0, w, h);
      offCtx.filter = 'none';
    }

    offCtx.save();
    offCtx.translate(w / 2, h / 2);
    applyPostLayerEffects(offCtx, track, transform, w, h, timeOffset);
    offCtx.restore();
  }

  // 3. Composite the adjusted result back onto main canvas with opacity, blendMode, and masks
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  if (track.masks && track.masks.length > 0) {
    ctx.beginPath();
    track.masks.forEach((mask) => {
      const mx = transform[`mask_${mask.id}_x`] ?? mask.x;
      const my = transform[`mask_${mask.id}_y`] ?? mask.y;
      const baseW = mask.width ?? (mask.rx ? mask.rx * 2 : 200);
      const baseH = mask.height ?? (mask.ry ? mask.ry * 2 : 200);
      const mw = transform[`mask_${mask.id}_width`] ?? baseW;
      const mh = transform[`mask_${mask.id}_height`] ?? baseH;
      const exp = (transform[`mask_${mask.id}_expansion`] ?? 100) / 100;
      const finalW = mw * exp;
      const finalH = mh * exp;

      if (mask.type === 'rect') {
        if (mask.roundness) {
          ctx.roundRect(mx - finalW / 2, my - finalH / 2, finalW, finalH, mask.roundness);
        } else {
          ctx.rect(mx - finalW / 2, my - finalH / 2, finalW, finalH);
        }
      } else if (mask.type === 'ellipse') {
        ctx.ellipse(mx, my, Math.max(0.1, finalW / 2), Math.max(0.1, finalH / 2), 0, 0, Math.PI * 2);
      } else if (mask.type === 'path' && mask.points && mask.points.length > 0) {
        const pt0 = mask.points[0];
        const offX = mx - (mask.x || 0);
        const offY = my - (mask.y || 0);
        ctx.moveTo(pt0.x + offX, pt0.y + offY);
        for (let j = 1; j < mask.points.length; j++) {
          const pt = mask.points[j];
          const prev = mask.points[j - 1];
          const px = pt.x + offX;
          const py = pt.y + offY;
          if (pt.handleIn && prev.handleOut) {
            ctx.bezierCurveTo(
              prev.x + prev.handleOut.x + offX,
              prev.y + prev.handleOut.y + offY,
              pt.x + pt.handleIn.x + offX,
              pt.y + pt.handleIn.y + offY,
              px,
              py
            );
          } else {
            ctx.lineTo(px, py);
          }
        }
        if (mask.closed) {
          ctx.closePath();
        }
      }
    });
    ctx.clip();
  }

  const opacity = (transform.opacity ?? 100) / 100;
  const blendMode = track.blendMode || 'source-over';
  ctx.globalCompositeOperation = blendMode;
  ctx.globalAlpha = opacity;

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(offscreen, 0, 0, w, h);
  ctx.restore();
}

function renderLayerContent(targetCtx, track, clip, transform, w, h, timeOffset, isVideoReady, isImageReady, mediaEl, drawComposition, asset) {
  if (asset && (asset.type === 'video' || asset.type === 'image')) {
    if (asset.type === 'video' && isVideoReady) {
      targetCtx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
      return true;
    } else if (asset.type === 'image' && isImageReady) {
      targetCtx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
      return true;
    }
  } else if (clip.isSolid || track.type === 'solid') {
    targetCtx.fillStyle = clip.solidColor || track.color || '#ffffff';
    targetCtx.fillRect(-w / 2, -h / 2, w, h);
    return true;
  } else if (clip.isShape || track.type === 'shape') {
    const paths = clip.paths || [];
    if (paths.length > 0) {
      targetCtx.beginPath();
      paths.forEach(path => {
        if (path.type === 'rect') {
          if (path.roundness) {
            targetCtx.roundRect(path.x - path.width/2, path.y - path.height/2, path.width, path.height, path.roundness);
          } else {
            targetCtx.rect(path.x - path.width/2, path.y - path.height/2, path.width, path.height);
          }
        } else if (path.type === 'ellipse') {
          targetCtx.ellipse(path.x, path.y, path.rx, path.ry, 0, 0, Math.PI * 2);
        } else if (path.type === 'path' && path.points && path.points.length > 0) {
          targetCtx.moveTo(path.points[0].x, path.points[0].y);
          for (let j = 1; j < path.points.length; j++) {
            const pt = path.points[j];
            const prev = path.points[j-1];
            if (pt.handleIn && prev.handleOut) {
              targetCtx.bezierCurveTo(
                prev.x + prev.handleOut.x, prev.y + prev.handleOut.y,
                pt.x + pt.handleIn.x, pt.y + pt.handleIn.y,
                pt.x, pt.y
              );
            } else {
              targetCtx.lineTo(pt.x, pt.y);
            }
          }
          if (path.closed) {
            const pt = path.points[0];
            const prev = path.points[path.points.length - 1];
            if (pt.handleIn && prev.handleOut) {
              targetCtx.bezierCurveTo(
                prev.x + prev.handleOut.x, prev.y + prev.handleOut.y,
                pt.x + pt.handleIn.x, pt.y + pt.handleIn.y,
                pt.x, pt.y
              );
            } else {
              targetCtx.closePath();
            }
          }
        }
      });

      const fillColor = clip.fill || track.fill || track.color || '#ffab40';
      if (fillColor && fillColor !== 'none') {
        targetCtx.fillStyle = fillColor;
        targetCtx.fill();
      }
      const strokeWidth = clip.strokeWidth ?? track.strokeWidth ?? 0;
      const strokeColor = clip.stroke || track.stroke || '#ffffff';
      if (strokeWidth > 0 && strokeColor && strokeColor !== 'none') {
        targetCtx.strokeStyle = strokeColor;
        targetCtx.lineWidth = strokeWidth;
        targetCtx.stroke();
      }
    }
    return true;
  } else if (track.type === 'text') {
    const opts = track.textOptions;
    if (opts && opts.text) {
      const currentFontSize = transform.fontSize !== undefined ? transform.fontSize : (opts.fontSize || 100);
      const currentStrokeWidth = transform.strokeWidth !== undefined ? transform.strokeWidth : (opts.strokeWidth ?? 0);
      const currentLineHeight = transform.lineHeight !== undefined ? transform.lineHeight : (opts.lineHeight || 1.2);
      const currentTracking = transform.tracking !== undefined ? transform.tracking : (opts.tracking || 0);

      const rangeStart = transform.rangeStart ?? 0;
      const rangeEnd = transform.rangeEnd ?? 100;
      const rangeOffset = transform.rangeOffset ?? 0;
      const rangeSmoothness = Math.max(1, transform.rangeSmoothness ?? 100);

      const rStart = Math.min(rangeStart, rangeEnd) + rangeOffset;
      const rEnd = Math.max(rangeStart, rangeEnd) + rangeOffset;

      const animCharOffsetX = transform.charOffsetX ?? 0;
      const animCharOffsetY = transform.charOffsetY ?? 0;
      const animCharScaleX = transform.charScaleX ?? (transform.charScale ?? 1);
      const animCharScaleY = transform.charScaleY ?? (transform.charScale ?? 1);
      const animCharRotation = transform.charRotation ?? 0;
      const animCharOpacity = transform.charOpacity ?? 100;

      const textSkew = transform.textSkew ?? 0;
      const textBlur = transform.textBlur ?? 0;

      const fontWeight = opts.fontWeight || 'normal';
      targetCtx.font = `${fontWeight} ${currentFontSize}px ${opts.fontFamily}`;
      targetCtx.fillStyle = opts.fillColor;
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';

      if (textBlur > 0) {
        targetCtx.filter = `blur(${textBlur}px)`;
      }

      if (opts.shadowEnabled) {
        targetCtx.shadowColor = opts.shadowColor || 'rgba(0, 0, 0, 0.8)';
        targetCtx.shadowBlur = opts.shadowBlur ?? 8;
        targetCtx.shadowOffsetX = opts.shadowOffsetX ?? 2;
        targetCtx.shadowOffsetY = opts.shadowOffsetY ?? 2;
      } else {
        targetCtx.shadowColor = 'transparent';
        targetCtx.shadowBlur = 0;
        targetCtx.shadowOffsetX = 0;
        targetCtx.shadowOffsetY = 0;
      }

      let processedText = opts.text;
      if (opts.textTransform === 'uppercase') processedText = processedText.toUpperCase();
      else if (opts.textTransform === 'lowercase') processedText = processedText.toLowerCase();
      else if (opts.textTransform === 'capitalize') processedText = processedText.replace(/\b\w/g, l => l.toUpperCase());

      const textAlign = opts.align || 'center';
      const isTextRtl = isRTL(processedText);
      const lines = processedText.split('\n');
      const totalChars = processedText.length;
      const lineHeightPx = currentFontSize * currentLineHeight;
      const startY = -((lines.length - 1) / 2) * lineHeightPx;

      const hasCharAnimators = (
        animCharOffsetX || animCharOffsetY ||
        animCharScaleX !== 1 || animCharScaleY !== 1 ||
        animCharRotation || animCharOpacity !== 100 ||
        (opts.charOverrides && Object.keys(opts.charOverrides).length > 0) ||
        (track.effects && track.effects.some(e => {
          const p = getAllEffects().find(fx => fx.id === e.id);
          return p && p.applyEffect;
        }))
      );

      if (isTextRtl && !hasCharAnimators && currentTracking === 0 && textSkew === 0) {
        targetCtx.textAlign = textAlign;
        targetCtx.direction = 'rtl';

        let maxLineWidth = 0;
        lines.forEach(lineStr => {
          const m = targetCtx.measureText(lineStr).width;
          if (m > maxLineWidth) maxLineWidth = m;
        });

        lines.forEach((lineStr, lineIdx) => {
          const lineCenterY = startY + lineIdx * lineHeightPx;
          let lineX = 0;
          if (textAlign === 'left') lineX = -maxLineWidth / 2;
          else if (textAlign === 'right') lineX = maxLineWidth / 2;
          else lineX = 0;

          const drawStrokeWidth = currentStrokeWidth;
          if (opts.strokeEnabled && drawStrokeWidth > 0) {
            targetCtx.strokeStyle = opts.strokeColor || '#000000';
            targetCtx.lineWidth = drawStrokeWidth;
            targetCtx.strokeText(lineStr, lineX, lineCenterY);
          }
          targetCtx.fillText(lineStr, lineX, lineCenterY);
        });
      } else {
        let maxLineWidth = 0;
        const measuredLines = lines.map((lineStr) => {
          const displayLine = isRTL(lineStr) ? processBiDiText(lineStr) : lineStr;
          const lineChars = Array.from(displayLine);
          let lineTotalWidth = 0;
          const lineCharWidths = [];

          lineChars.forEach((char) => {
            const m = targetCtx.measureText(char).width;
            lineCharWidths.push(m);
            lineTotalWidth += m + currentTracking;
          });
          if (lineChars.length > 0) lineTotalWidth -= currentTracking;
          if (lineTotalWidth > maxLineWidth) {
            maxLineWidth = lineTotalWidth;
          }
          return { lineStr, lineChars, lineCharWidths, lineTotalWidth };
        });

        let globalCharIndex = 0;

        measuredLines.forEach(({ lineChars, lineCharWidths, lineTotalWidth }, lineIdx) => {
          let startX;
          if (textAlign === 'left') {
            startX = -maxLineWidth / 2;
          } else if (textAlign === 'right') {
            startX = maxLineWidth / 2 - lineTotalWidth;
          } else {
            startX = -lineTotalWidth / 2;
          }
          const lineCenterY = startY + lineIdx * lineHeightPx;

          lineChars.forEach((char, i) => {
            targetCtx.save();
            let cx = startX + lineCharWidths[i] / 2;
            let cy = lineCenterY;
            let copacity = 1;
            let cscaleX = 1;
            let cscaleY = 1;
            let crotation = 0;

            const charPos = totalChars > 1 ? (globalCharIndex / (totalChars - 1)) * 100 : 0;

            let rangeWeight = 0;
            if (rStart === rEnd) {
              rangeWeight = charPos <= rStart ? 1 : 0;
            } else if (charPos >= rStart && charPos <= rEnd) {
              rangeWeight = 1;
            } else if (charPos < rStart) {
              const dist = rStart - charPos;
              rangeWeight = Math.max(0, 1 - dist / rangeSmoothness);
            } else if (charPos > rEnd) {
              const dist = charPos - rEnd;
              rangeWeight = Math.max(0, 1 - dist / rangeSmoothness);
            }

            if (animCharOffsetX) cx += Number(animCharOffsetX) * rangeWeight;
            if (animCharOffsetY) cy += Number(animCharOffsetY) * rangeWeight;
            if (animCharScaleX !== 1) cscaleX *= 1 + (Number(animCharScaleX) - 1) * rangeWeight;
            if (animCharScaleY !== 1) cscaleY *= 1 + (Number(animCharScaleY) - 1) * rangeWeight;
            if (animCharRotation) crotation += ((Number(animCharRotation) * Math.PI) / 180) * rangeWeight;
            if (animCharOpacity !== 100) {
              const targetOp = Math.max(0, Math.min(100, Number(animCharOpacity))) / 100;
              copacity *= 1 - (1 - targetOp) * rangeWeight;
            }

            if (textSkew !== 0) {
              targetCtx.transform(1, 0, Math.tan((textSkew * Math.PI) / 180), 1, 0, 0);
            }

            if (track.effects) {
              const clipTime = timeOffset;
              const clipDuration = clip.duration;

              track.effects.forEach((effect) => {
                const plugin = getAllEffects().find((fx) => fx.id === effect.id);
                if (plugin && plugin.applyEffect) {
                  const controls = {};
                  effect.controls.forEach((ctrl) => {
                    const key = `effect_${effect.instanceId}_${ctrl.id}`;
                    controls[ctrl.id] = transform[key] ?? ctrl.default;
                  });
                  const res = plugin.applyEffect({
                    charIndex: globalCharIndex,
                    totalChars: totalChars,
                    time: clipTime,
                    clipDuration: clipDuration,
                    controls,
                  }) || {};
                  if (res.yOffset) cy += res.yOffset;
                  if (res.xOffset) cx += res.xOffset;
                  if (res.opacity !== undefined) {
                    copacity *= res.opacity > 1 ? res.opacity / 100 : res.opacity;
                  }
                  if (res.scale !== undefined) {
                    cscaleX *= res.scale;
                    cscaleY *= res.scale;
                  }
                  if (res.scaleX !== undefined) cscaleX *= res.scaleX;
                  if (res.scaleY !== undefined) cscaleY *= res.scaleY;
                  if (res.rotation !== undefined) crotation += (res.rotation * Math.PI) / 180;
                }
              });
            }

            if (opts.charOverrides && opts.charOverrides[globalCharIndex]) {
              const ov = opts.charOverrides[globalCharIndex];
              if (ov.xOffset) cx += Number(ov.xOffset);
              if (ov.yOffset) cy += Number(ov.yOffset);
              if (ov.opacity !== undefined) copacity *= ov.opacity > 1 ? ov.opacity / 100 : ov.opacity;
              if (ov.scale !== undefined) {
                cscaleX *= Number(ov.scale);
                cscaleY *= Number(ov.scale);
              }
              if (ov.rotation !== undefined) crotation += (Number(ov.rotation) * Math.PI) / 180;
              if (ov.fillColor) targetCtx.fillStyle = ov.fillColor;
            }

            targetCtx.translate(cx, cy);
            if (crotation) targetCtx.rotate(crotation);
            if (cscaleX !== 1 || cscaleY !== 1) targetCtx.scale(cscaleX, cscaleY);
            targetCtx.globalAlpha *= Math.max(0, Math.min(1, copacity));

            const drawStrokeWidth = currentStrokeWidth;
            if (opts.strokeEnabled && drawStrokeWidth > 0) {
              targetCtx.strokeStyle = opts.strokeColor || '#000000';
              targetCtx.lineWidth = drawStrokeWidth;
              targetCtx.strokeText(char, 0, 0);
            }

            targetCtx.fillText(char, 0, 0);
            targetCtx.restore();

            startX += lineCharWidths[i] + currentTracking;
            globalCharIndex++;
          });

          if (lineIdx < lines.length - 1) {
            globalCharIndex++;
          }
        });
      }
    }
    return true;
  } else if (!asset) {
    targetCtx.fillStyle = track.color || '#2D8CFF';
    targetCtx.fillRect(-w / 2, -h / 2, w, h);
    return true;
  } else if (asset?.type === 'composition') {
    targetCtx.translate(-w / 2, -h / 2);
    const nestedTime = resolveClipSourceTime(track.transform, 0, timeOffset, clip.sourceOffset || 0, track.reverse === true);
    drawComposition(asset.id, Math.max(0, nestedTime));
    return true;
  }
  return false;
}

export default class RenderEngine {
  constructor(canvas, getState) {
    this.canvas = canvas;
    this.getState = getState;
    this.animationFrameId = null;
    this.mediaElements = new Map();
    this.mediaAudioNodes = new Map(); // stores source and effect chains
    this.isRunning = false;
    
    // Lazy load AudioContext to comply with browser autoplay policies
    this.audioContext = null;

    // Track previous state for dirty checking
    this.prevTime = null;
    this.prevAssets = null;
    this.prevCompId = null;
    this.prevIsPlaying = null;
    this.prevShowAlpha = null;

    // Attach to window as requested by RenderModal
    window.__mediaElements = this.mediaElements;

    this.render = this.render.bind(this);
  }

  start() {
    if (!this.isRunning) {
      this.isRunning = true;
      this.render();
    }
  }

  stop() {
    this.isRunning = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    // Pause all media elements
    this.mediaElements.forEach((mediaEl) => {
      if (typeof mediaEl.pause === 'function' && !mediaEl.paused) {
        mediaEl.pause();
      }
    });
  }

  forceRender() {
    this.prevTime = null; // Bypass dirty check
    this.drawFrame();
  }

  render() {
    if (!this.isRunning) return;

    const state = this.getState();

    const curCanvasW = this.canvas ? this.canvas.width : 0;
    const curCanvasH = this.canvas ? this.canvas.height : 0;

    // Dirty check: only render if something meaningful changed (always render when exporting)
    const isDirty =
      !!state.isExporting ||
      state.currentTime !== this.prevTime ||
      state.assets !== this.prevAssets ||
      state.activeCompositionId !== this.prevCompId ||
      state.isPlaying !== this.prevIsPlaying ||
      state.showAlpha !== this.prevShowAlpha ||
      state.exportAlpha !== this.prevExportAlpha ||
      curCanvasW !== this.prevCanvasW ||
      curCanvasH !== this.prevCanvasH;

    if (isDirty) {
      this.drawFrame(state);

      this.prevTime = state.currentTime;
      this.prevAssets = state.assets;
      this.prevCompId = state.activeCompositionId;
      this.prevIsPlaying = state.isPlaying;
      this.prevShowAlpha = state.showAlpha;
      this.prevExportAlpha = state.exportAlpha;
      this.prevIsExporting = state.isExporting;
      this.prevCanvasW = curCanvasW;
      this.prevCanvasH = curCanvasH;
    }

    this.animationFrameId = requestAnimationFrame(this.render);
  }

  drawFrame(state = this.getState()) {
    const { assets, activeCompositionId, currentTime, isPlaying, showAlpha, isExporting, exportAlpha } = state;
    if (!activeCompositionId) return;

    const currentComp = assets.find((a) => a.id === activeCompositionId);
    if (!currentComp) return;

    const baseW = currentComp.width || 1920;
    const baseH = currentComp.height || 1080;

    let scaleX = 1;
    let scaleY = 1;
    let compW = baseW;
    let compH = baseH;

    if (isExporting) {
      const resScale = state.exportResScale || 1.0;
      compW = Math.max(16, Math.round(baseW * resScale));
      compH = Math.max(16, Math.round(baseH * resScale));
      const exportDpr = state.exportSuperSample ? 2 : 1;
      const targetW = Math.round(compW * exportDpr);
      const targetH = Math.round(compH * exportDpr);

      if (this.canvas.width !== targetW) this.canvas.width = targetW;
      if (this.canvas.height !== targetH) this.canvas.height = targetH;

      scaleX = resScale * exportDpr;
      scaleY = resScale * exportDpr;
    } else {
      scaleX = baseW > 0 ? (this.canvas.width / baseW) : 1;
      scaleY = baseH > 0 ? (this.canvas.height / baseH) : 1;
    }

    const ctx = this.canvas.getContext('2d');
    ctx.save();
    ctx.scale(scaleX, scaleY);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.clearRect(0, 0, compW, compH);

    const isTransparent = showAlpha || (isExporting && exportAlpha === true);
    if (!isTransparent) {
      ctx.fillStyle = currentComp.bgColor || '#000000';
      ctx.fillRect(0, 0, compW, compH);
    }

    let renderDepth = 0;
    const usedMediaIds = new Set();

    const drawComposition = (compId, timeOffset) => {
      if (renderDepth > 10) return;
      renderDepth++;
      const comp = assets.find((a) => a.id === compId);
      if (!comp || comp.type !== 'composition') {
        renderDepth--;
        return;
      }

      const tracks = comp.tracks || [];
      const hasSoloTrack = tracks.some(t => t.solo === true);

      // Helper to recursively resolve parent transforms
      const resolveAbsoluteTransform = (trackId, localTimeOffset, visited = new Set()) => {
        const track = tracks.find((t) => t.id === trackId);
        if (!track) return getInterpolatedTransform({}, localTimeOffset);
        const local = getInterpolatedTransform(track.transform, localTimeOffset);

        if (!track.parentId || visited.has(track.parentId)) return local;
        visited.add(track.id);

        const parentAbsolute = resolveAbsoluteTransform(track.parentId, localTimeOffset, visited);

        let pScale = parentAbsolute.scale ?? [100, 100];
        if (typeof pScale === 'number') pScale = [pScale, pScale];
        let lScale = local.scale ?? [100, 100];
        if (typeof lScale === 'number') lScale = [lScale, lScale];

        return {
          ...local,
          position: [
            (parentAbsolute.position?.[0] ?? 0) + (local.position?.[0] ?? 0) - (comp.width / 2 || 960),
            (parentAbsolute.position?.[1] ?? 0) + (local.position?.[1] ?? 0) - (comp.height / 2 || 540),
          ],
          rotation: (parentAbsolute.rotation ?? 0) + (local.rotation ?? 0),
        };
      };

      // Find topmost visible camera track
      const activeCameraTrackIndex = tracks.findIndex(
        (t) => (t.type === 'camera' || t.clips?.some(c => c.isCamera)) &&
               t.visible !== false &&
               (!hasSoloTrack || t.solo === true)
      );

      let cameraTransformSaved = false;

      for (let i = tracks.length - 1; i >= 0; i--) {
        if (activeCameraTrackIndex !== -1) {
          if (i > activeCameraTrackIndex && !cameraTransformSaved) {
            ctx.save();
            cameraTransformSaved = true;

            const camTrack = tracks[activeCameraTrackIndex];
            const camTransform = resolveAbsoluteTransform(camTrack.id, timeOffset);
            const compCenterX = comp.width / 2 || 960;
            const compCenterY = comp.height / 2 || 540;

            const camPos = camTransform.position ?? [compCenterX, compCenterY];
            const camX = camPos[0];
            const camY = camPos[1];

            const camZoom = camTransform.zoom ?? 100;
            const camFov = camTransform.fov ?? 50;
            // Lower FOV = narrower lens / zoomed in
            const fovFactor = 50 / (camFov || 50);
            const camScale = (camZoom / 100) * fovFactor;
            const camRot = -((camTransform.rotation ?? 0) * Math.PI) / 180;

            ctx.translate(compCenterX, compCenterY);
            ctx.scale(camScale, camScale);
            ctx.rotate(camRot);
            ctx.translate(-camX, -camY);
          } else if (i <= activeCameraTrackIndex && cameraTransformSaved) {
            ctx.restore();
            cameraTransformSaved = false;
          }
        }

        const track = tracks[i];

        // Skip hidden layers or non-solo'd layers when solo mode is active
        const isEffectiveVisible = track.visible !== false && (!hasSoloTrack || track.solo === true);
        if (!isEffectiveVisible) continue;

        const clip = track.clips?.find(
          (c) => timeOffset >= c.start && timeOffset < c.start + c.duration
        );
        if (!clip) continue;

        const asset = assets.find((a) => a.id === clip.assetId);
        const transform = resolveAbsoluteTransform(track.id, timeOffset);
        const opacity = (transform.opacity ?? 100) / 100;

        let mediaEl = null;
        let w = track.width || comp.width || 400;
        let h = track.height || comp.height || 300;
        let isVideoReady = false;
        let isImageReady = false;

        if (asset && asset.type === 'solid') {
          w = asset.width || comp.width || 1920;
          h = asset.height || comp.height || 1080;
        } else if (clip.isSolid) {
          w = clip.solidWidth || comp.width || 1920;
          h = clip.solidHeight || comp.height || 1080;
        } else if (asset && asset.type === 'composition') {
          w = asset.width || 1920;
          h = asset.height || 1080;
        }

        if (asset) {
          const isEffectiveAudioEnabled = track.audioEnabled !== false && (!hasSoloTrack || track.solo === true);
          mediaEl = this.mediaElements.get(asset.id);
          if (!mediaEl) {
            if (asset.type === 'video') {
              mediaEl = document.createElement('video');
              mediaEl.src = asset.url;
              mediaEl.muted = !isEffectiveAudioEnabled;
              mediaEl.playsInline = true;
              mediaEl.crossOrigin = 'anonymous';
              mediaEl.preload = 'auto';

              const onMediaUpdate = () => {
                if (!this.getState().isPlaying) {
                  this.forceRender();
                }
              };
              mediaEl.addEventListener('loadedmetadata', onMediaUpdate);
              mediaEl.addEventListener('loadeddata', onMediaUpdate);
              mediaEl.addEventListener('canplay', onMediaUpdate);
              mediaEl.addEventListener('seeked', onMediaUpdate);
              mediaEl.addEventListener('error', (err) => {
                console.warn(`[RenderEngine] Video playback error for "${asset.name}":`, err);
              });
              mediaEl.load();
            } else if (asset.type === 'audio') {
              mediaEl = new Audio();
              mediaEl.src = asset.url;
              mediaEl.muted = !isEffectiveAudioEnabled;
              mediaEl.preload = 'auto';
              mediaEl.load();
            } else if (asset.type === 'image') {
              mediaEl = new Image();
              mediaEl.crossOrigin = 'anonymous';
              mediaEl.src = asset.url;
              mediaEl.onload = () => {
                if (!this.getState().isPlaying) {
                  this.forceRender();
                }
              };
            }
            if (mediaEl) this.mediaElements.set(asset.id, mediaEl);
          } else if (mediaEl.src !== asset.url && asset.url) {
            mediaEl.src = asset.url;
            if (typeof mediaEl.load === 'function') mediaEl.load();
          }

          if (asset.type === 'video' && mediaEl && (mediaEl.readyState >= 2 || (mediaEl.readyState >= 1 && mediaEl.videoWidth > 0))) {
            isVideoReady = true;
          }
          if (asset.type === 'image' && mediaEl && mediaEl.complete && mediaEl.naturalWidth > 0) {
            isImageReady = true;
          }

          if (asset.type === 'solid' || clip?.isSolid) {
            w = clip?.solidWidth || w;
            h = clip?.solidHeight || h;
          } else if (asset.type === 'composition') {
            w = asset.width || w;
            h = asset.height || h;
          } else {
            w = mediaEl?.naturalWidth || mediaEl?.videoWidth || asset.width || w;
            h = mediaEl?.naturalHeight || mediaEl?.videoHeight || asset.height || h;
          }

          if (mediaEl && (asset.type === 'video' || asset.type === 'audio')) {
            usedMediaIds.add(asset.id);

            // Audio time-stretching/reversal isn't implemented, so clips with an
            // altered speed or reverse enabled are muted rather than playing audio
            // at the wrong pitch/direction (or, for reverse, not at all).
            const isTimeAltered = track.reverse === true || (transform.speed !== undefined && Math.round(transform.speed) !== 100);

            // Audio volume from transform, default 100
            const vol =
              transform.volume !== undefined
                ? Math.max(0, Math.min(100, transform.volume)) / 100
                : 1;

            const audioEffects = (track.effects || []).filter(e => e.id.startsWith('audio-'));

            // Initialize AudioContext if audio effects exist or if audio nodes already exist for this asset
            if ((audioEffects.length > 0 || this.mediaAudioNodes.has(asset.id)) && !this.audioContext) {
                const AudioContextClass = window.AudioContext || window.webkitAudioContext;
                if (AudioContextClass) this.audioContext = new AudioContextClass();
            }

            if (this.audioContext) {
                if (this.audioContext.state === 'suspended' && isPlaying) {
                    this.audioContext.resume().catch(() => {});
                }

                let audioNodeData = this.mediaAudioNodes.get(asset.id);
                if (!audioNodeData) {
                    try {
                        const source = this.audioContext.createMediaElementSource(mediaEl);
                        const masterGain = this.audioContext.createGain();
                        masterGain.connect(this.audioContext.destination);
                        audioNodeData = { source, masterGain, chainNodes: null, currentEffectsStr: '' };
                        this.mediaAudioNodes.set(asset.id, audioNodeData);
                    } catch(e) {
                        console.warn("Could not create MediaElementSource", e);
                    }
                }

                if (audioNodeData) {
                    const effectsStr = JSON.stringify(audioEffects.map(e => `${e.id}_${e.instanceId}`));
                    
                    // If effects changed (added, removed, or reordered), rebuild graph
                    if (audioNodeData.currentEffectsStr !== effectsStr) {
                        audioNodeData.source.disconnect();
                        if (audioNodeData.chainNodes) {
                            try { audioNodeData.chainNodes.input.disconnect(); } catch { /* ignore */ }
                            try { audioNodeData.chainNodes.output.disconnect(); } catch { /* ignore */ }
                            audioNodeData.chainNodes = null;
                        }

                        if (audioEffects.length > 0) {
                            audioNodeData.chainNodes = buildAudioEffectChain(this.audioContext, audioEffects);
                            audioNodeData.source.connect(audioNodeData.chainNodes.input);
                            audioNodeData.chainNodes.output.connect(audioNodeData.masterGain);
                        } else {
                            audioNodeData.source.connect(audioNodeData.masterGain);
                        }
                        audioNodeData.currentEffectsStr = effectsStr;
                    }

                    // Update effect parameters if nodes exist
                    if (audioNodeData.chainNodes && audioEffects.length > 0) {
                        updateAudioEffectChain(this.audioContext, audioNodeData.chainNodes, audioEffects, transform, false);
                    }

                    // Control volume and mute via masterGain
                    const targetGain = (!isEffectiveAudioEnabled || isTimeAltered) ? 0 : vol;
                    audioNodeData.masterGain.gain.setTargetAtTime(targetGain, this.audioContext.currentTime, 0.01);

                    // Ensure media element itself is unmuted so audio streams to WebAudio graph
                    mediaEl.muted = false;
                    mediaEl.volume = 1;
                }
            } else {
                // AudioContext not instantiated, fallback to default HTMLMediaElement volume/mute
                mediaEl.muted = !isEffectiveAudioEnabled || isTimeAltered;
                if (mediaEl.volume !== vol) mediaEl.volume = vol;
            }

            const targetTime = resolveClipSourceTime(track.transform, clip.start, timeOffset, clip.sourceOffset || 0, track.reverse === true);
            const drift = Math.abs(mediaEl.currentTime - targetTime);
            // Reversed playback can't rely on native <video>/<audio> playback (browsers
            // don't support negative playbackRate), so it's driven entirely by seeking
            // every frame instead of playing naturally with periodic drift correction.
            if (track.reverse) {
              if (mediaEl._lastTargetTime !== targetTime) {
                mediaEl.currentTime = Math.max(0, targetTime);
                mediaEl._lastTargetTime = targetTime;
              }
              if (!mediaEl.paused) mediaEl.pause();
            } else {
              // Keep native playback tracking the composition's expected pace so drift
              // (and therefore seek-jitter) stays small even at non-100% speed.
              const speedPct = transform.speed !== undefined ? transform.speed : 100;
              const desiredRate = Math.max(0.1, Math.min(16, (speedPct || 100) / 100));
              if (Math.abs(mediaEl.playbackRate - desiredRate) > 0.01) {
                mediaEl.playbackRate = desiredRate;
              }

              // Only seek if drift is large (during playback) or if paused and the target time changed
              if (drift > (isPlaying ? 0.25 : 0.01)) {
                if (mediaEl._lastTargetTime !== targetTime) {
                  mediaEl.currentTime = Math.max(0, targetTime);
                  mediaEl._lastTargetTime = targetTime;
                }
              }
              if (isPlaying && mediaEl.paused) mediaEl.play().catch(() => {});
              else if (!isPlaying && !mediaEl.paused) mediaEl.pause();
            }
          }
        }

        ctx.save();
        const blendMode = track.blendMode || 'source-over';
        ctx.globalCompositeOperation = blendMode;

        let renderedWithBlur = false;
        const compMotionBlur = comp.motionBlurEnabled !== false;
        if (track.motionBlur && compMotionBlur && (isPlaying || isExporting)) {
          const shutterAngle = comp.shutterAngle !== undefined ? comp.shutterAngle : 180;
          const blurDuration = (shutterAngle / 360) * (1 / (comp.fps || 30));
          const shutterSamples = isExporting
            ? (state.exportShutterSamples || comp.exportShutterSamples || 24)
            : (comp.shutterSamples || 8);

          // Only blur if the layer is actually moving
          if (timeOffset > 0) {
            const tA = resolveAbsoluteTransform(
              track.id,
              Math.max(0, timeOffset - blurDuration / 2)
            );
            const tB = resolveAbsoluteTransform(track.id, timeOffset + blurDuration / 2);
            let sA = tA.scale ?? [100, 100];
            if (typeof sA === 'number') sA = [sA, sA];
            let sB = tB.scale ?? [100, 100];
            if (typeof sB === 'number') sB = [sB, sB];
            const isMoving =
              Math.abs((tA.position?.[0] ?? 0) - (tB.position?.[0] ?? 0)) > 0.1 ||
              Math.abs((tA.position?.[1] ?? 0) - (tB.position?.[1] ?? 0)) > 0.1 ||
              Math.abs(sA[0] - sB[0]) > 0.1 ||
              Math.abs(sA[1] - sB[1]) > 0.1 ||
              Math.abs((tA.rotation ?? 0) - (tB.rotation ?? 0)) > 0.1;

            if (isMoving) {
              renderedWithBlur = true;
              for (let s = 1; s <= shutterSamples; s++) {
                const phaseOffset = s / shutterSamples - 0.5;
                const blurTime = Math.max(0, timeOffset + phaseOffset * blurDuration);

                const bTrans = resolveAbsoluteTransform(track.id, blurTime);
                const bx = bTrans.position?.[0] ?? comp.width / 2;
                const by = bTrans.position?.[1] ?? comp.height / 2;

                let bSc = bTrans.scale ?? [100, 100];
                if (typeof bSc === 'number') bSc = [bSc, bSc];
                const bScaleX = bSc[0] / 100;
                const bScaleY = bSc[1] / 100;

                const bRot = ((bTrans.rotation ?? 0) * Math.PI) / 180;

                ctx.save();
                ctx.globalAlpha = opacity * (2.5 / shutterSamples);
                ctx.translate(bx, by);
                ctx.rotate(bRot);
                ctx.scale(bScaleX, bScaleY);

                if (track.masks && track.masks.length > 0) {
                  ctx.beginPath();
                  track.masks.forEach(mask => {
                     const mx = bTrans[`mask_${mask.id}_x`] ?? mask.x;
                     const my = bTrans[`mask_${mask.id}_y`] ?? mask.y;
                     const baseW = mask.width ?? (mask.rx ? mask.rx * 2 : 200);
                     const baseH = mask.height ?? (mask.ry ? mask.ry * 2 : 200);
                     const mw = bTrans[`mask_${mask.id}_width`] ?? baseW;
                     const mh = bTrans[`mask_${mask.id}_height`] ?? baseH;
                     const exp = (bTrans[`mask_${mask.id}_expansion`] ?? 100) / 100;
                     const finalW = mw * exp;
                     const finalH = mh * exp;

                     if (mask.type === 'rect') {
                         if (mask.roundness) {
                             ctx.roundRect(mx - finalW/2, my - finalH/2, finalW, finalH, mask.roundness);
                         } else {
                             ctx.rect(mx - finalW/2, my - finalH/2, finalW, finalH);
                         }
                     } else if (mask.type === 'ellipse') {
                         ctx.ellipse(mx, my, Math.max(0.1, finalW/2), Math.max(0.1, finalH/2), 0, 0, Math.PI * 2);
                     } else if (mask.type === 'path' && mask.points && mask.points.length > 0) {
                         const pt0 = mask.points[0];
                         const offX = mx - (mask.x || 0);
                         const offY = my - (mask.y || 0);
                         ctx.moveTo(pt0.x + offX, pt0.y + offY);
                         for (let j = 1; j < mask.points.length; j++) {
                             const pt = mask.points[j];
                             const prev = mask.points[j-1];
                             const px = pt.x + offX;
                             const py = pt.y + offY;
                             if (pt.handleIn && prev.handleOut) {
                                 ctx.bezierCurveTo(
                                   prev.x + prev.handleOut.x + offX, prev.y + prev.handleOut.y + offY,
                                   pt.x + pt.handleIn.x + offX, pt.y + pt.handleIn.y + offY,
                                   px, py
                                 );
                             } else {
                                 ctx.lineTo(px, py);
                             }
                         }
                         if (mask.closed) {
                             ctx.closePath();
                         }
                     }
                  });
                  ctx.clip();
                }

                applyPreLayerEffects(ctx, track, bTrans);

                try {
                  renderLayerContent(ctx, track, clip, bTrans, w, h, blurTime - clip.start, isVideoReady, isImageReady, mediaEl, drawComposition, asset);
                } catch (e) {
                  warnEffectErrorOnce("RenderEngine renderLayerContent blur error:", e);
                }
                ctx.restore();
              }
            }
          }
        }

        if (!renderedWithBlur) {
          if (track.type === 'adjustment' || clip.isAdjustment) {
            if (track.visible !== false) {
              applyAdjustmentLayer(ctx, comp.width, comp.height, track, transform, timeOffset - clip.start);
            }
          } else {
            const x = transform.position?.[0] ?? comp.width / 2;
            const y = transform.position?.[1] ?? comp.height / 2;

            let sc = transform.scale ?? [100, 100];
            if (typeof sc === 'number') sc = [sc, sc];
            const scaleX = sc[0] / 100;
            const scaleY = sc[1] / 100;

            const rotation = ((transform.rotation ?? 0) * Math.PI) / 180;

            ctx.globalAlpha = opacity;
            ctx.translate(x, y);
            ctx.rotate(rotation);
            ctx.scale(scaleX, scaleY);

            if (track.type === 'null' || clip.isNull) {
              // Null layers are invisible
            } else if (track.type === 'camera' || clip.isCamera) {
              // Cameras are invisible
            } else if (track.visible !== false) {
            
            const hasPixelPostEffects = track.effects && track.effects.some(e =>
              ['chroma-key', 'pixelate', 'threshold', 'posterize', 'noise-grain', 'denoise', 'glitch-rgb'].includes(e.id)
            );

            let targetCtx = ctx;
            let offscreenCanvas = null;
            const rw = Math.max(1, Math.min(4096, Math.round(w)));
            const rh = Math.max(1, Math.min(4096, Math.round(h)));

            if (hasPixelPostEffects) {
              offscreenCanvas = document.createElement('canvas');
              offscreenCanvas.width = rw;
              offscreenCanvas.height = rh;
              targetCtx = offscreenCanvas.getContext('2d');
              targetCtx.save();
              targetCtx.translate(rw / 2, rh / 2);
            }

            // Apply layer masks
            if (track.masks && track.masks.length > 0) {
              targetCtx.beginPath();
              track.masks.forEach(mask => {
                 const mx = transform[`mask_${mask.id}_x`] ?? mask.x;
                 const my = transform[`mask_${mask.id}_y`] ?? mask.y;
                 const baseW = mask.width ?? (mask.rx ? mask.rx * 2 : 200);
                 const baseH = mask.height ?? (mask.ry ? mask.ry * 2 : 200);
                 const mw = transform[`mask_${mask.id}_width`] ?? baseW;
                 const mh = transform[`mask_${mask.id}_height`] ?? baseH;
                 const exp = (transform[`mask_${mask.id}_expansion`] ?? 100) / 100;
                 const finalW = mw * exp;
                 const finalH = mh * exp;

                 if (mask.type === 'rect') {
                     if (mask.roundness) {
                         targetCtx.roundRect(mx - finalW/2, my - finalH/2, finalW, finalH, mask.roundness);
                     } else {
                         targetCtx.rect(mx - finalW/2, my - finalH/2, finalW, finalH);
                     }
                 } else if (mask.type === 'ellipse') {
                     targetCtx.ellipse(mx, my, Math.max(0.1, finalW/2), Math.max(0.1, finalH/2), 0, 0, Math.PI * 2);
                 } else if (mask.type === 'path' && mask.points && mask.points.length > 0) {
                     const pt0 = mask.points[0];
                     const offX = mx - (mask.x || 0);
                     const offY = my - (mask.y || 0);
                     targetCtx.moveTo(pt0.x + offX, pt0.y + offY);
                     for (let j = 1; j < mask.points.length; j++) {
                         const pt = mask.points[j];
                         const prev = mask.points[j-1];
                         const px = pt.x + offX;
                         const py = pt.y + offY;
                         if (pt.handleIn && prev.handleOut) {
                             targetCtx.bezierCurveTo(
                               prev.x + prev.handleOut.x + offX, prev.y + prev.handleOut.y + offY,
                               pt.x + pt.handleIn.x + offX, pt.y + pt.handleIn.y + offY,
                               px, py
                             );
                         } else {
                             targetCtx.lineTo(px, py);
                         }
                     }
                     if (mask.closed) {
                         targetCtx.closePath();
                     }
                 }
              });
              targetCtx.clip();
            }

            applyPreLayerEffects(targetCtx, track, transform);
            let drawn = false;
            try {
              drawn = renderLayerContent(targetCtx, track, clip, transform, w, h, timeOffset - clip.start, isVideoReady, isImageReady, mediaEl, drawComposition, asset);
              if (drawn) {
                applyPostLayerEffects(targetCtx, track, transform, w, h, timeOffset - clip.start);
              }
            } catch (e) {
              console.error('[RenderEngine] Layer render error:', e);
              drawn = false;
            }

            if (hasPixelPostEffects && offscreenCanvas) {
              targetCtx.restore();
              ctx.drawImage(offscreenCanvas, -w / 2, -h / 2, w, h);
            }

            if (!drawn && asset && asset.type !== 'audio' && asset.type !== 'composition') {
              ctx.fillStyle = 'rgba(80, 80, 80, 0.8)';
              ctx.fillRect(-w / 2, -h / 2, w, h);
              ctx.strokeStyle = '#fff';
              ctx.strokeRect(-w / 2, -h / 2, w, h);
              ctx.fillStyle = '#fff';
              ctx.font = '14px Arial';
              ctx.textAlign = 'center';
              ctx.fillText(asset.name + ' (Loading...)', 0, 0);
            }
          }
        }
      }
      ctx.restore();
    }
      if (cameraTransformSaved) {
        ctx.restore();
        cameraTransformSaved = false;
      }
      renderDepth--;
    };

    drawComposition(currentComp.id, currentTime);
    ctx.restore();

    // Pause any media elements that weren't drawn in this frame (e.g. clip ended or cut)
    this.mediaElements.forEach((mediaEl, assetId) => {
      if (!usedMediaIds.has(assetId) && typeof mediaEl.pause === 'function' && !mediaEl.paused) {
        mediaEl.pause();
      }
    });
  }
}
