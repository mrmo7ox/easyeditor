import { getInterpolatedTransform } from '../utils/interpolation';
import { getAllEffects } from '../text-effects';
import { buildAudioEffectChain, updateAudioEffectChain } from '../utils/audioEffects';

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
        const l = getVal('lightness', 0);
        if (h !== 0) filters.push(`hue-rotate(${h}deg)`);
        if (s !== 0) filters.push(`saturate(${100 + s}%)`);
        if (l !== 0) filters.push(`brightness(${100 + l}%)`);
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
          const imgData = ctx.getImageData(-rw / 2, -rh / 2, rw, rh);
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
          ctx.putImageData(imgData, -rw / 2, -rh / 2);
        } catch (e) {}
        break;
      }
      case 'vignette': {
        const amt = getVal('amount', 50) / 100;
        const midpoint = getVal('midpoint', 50) / 100;
        const feather = getVal('feather', 80);

        const radius = Math.max(w, h) / 2;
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
          const imgData = ctx.getImageData(-rw / 2, -rh / 2, rw, rh);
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
          ctx.putImageData(imgData, -rw / 2, -rh / 2);
        } catch (e) {}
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
          const imgData = ctx.getImageData(-rw / 2, -rh / 2, rw, rh);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            const gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
            const v = gray >= cutoff ? 255 : 0;
            data[i] = v; data[i + 1] = v; data[i + 2] = v;
          }
          ctx.putImageData(imgData, -rw / 2, -rh / 2);
        } catch (e) {}
        break;
      }
      case 'posterize': {
        const levels = Math.max(2, getVal('levels', 6));
        const step = 255 / (levels - 1);
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        try {
          const imgData = ctx.getImageData(-rw / 2, -rh / 2, rw, rh);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            data[i] = Math.round(Math.round(data[i] / step) * step);
            data[i + 1] = Math.round(Math.round(data[i + 1] / step) * step);
            data[i + 2] = Math.round(Math.round(data[i + 2] / step) * step);
          }
          ctx.putImageData(imgData, -rw / 2, -rh / 2);
        } catch (e) {}
        break;
      }
      case 'noise-grain': {
        const amt = getVal('amount', 25) / 100;
        const mono = getVal('monochrome', 1);
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        try {
          const imgData = ctx.getImageData(-rw / 2, -rh / 2, rw, rh);
          const data = imgData.data;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] > 0 && Math.random() < amt) {
              const noiseVal = (Math.random() - 0.5) * 100 * amt;
              if (mono) {
                data[i] = Math.min(255, Math.max(0, data[i] + noiseVal));
                data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + noiseVal));
                data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + noiseVal));
              } else {
                data[i] = Math.min(255, Math.max(0, data[i] + (Math.random() - 0.5) * 100 * amt));
                data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + (Math.random() - 0.5) * 100 * amt));
                data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + (Math.random() - 0.5) * 100 * amt));
              }
            }
          }
          ctx.putImageData(imgData, -rw / 2, -rh / 2);
        } catch (e) {}
        break;
      }
      case 'denoise': {
        const strength = Math.max(0, Math.min(100, getVal('strength', 30))) / 100;
        const rw = Math.max(1, Math.round(w));
        const rh = Math.max(1, Math.round(h));
        const denoiseKey = `${track.id}_${effect.instanceId}`;

        try {
          const imgData = ctx.getImageData(-rw / 2, -rh / 2, rw, rh);
          const data = imgData.data;

          if (!this._lastDenoiseFrameMap) this._lastDenoiseFrameMap = new Map();
          const prevInfo = this._lastDenoiseFrameMap.get(denoiseKey);

          const isContinuous = prevInfo && 
            prevInfo.width === rw && 
            prevInfo.height === rh && 
            Math.abs(currentTime - prevInfo.time) <= (3 / 30) &&
            currentTime >= prevInfo.time;

          if (isContinuous && prevInfo.data) {
            const prevData = prevInfo.data;
            const alphaWeight = strength * 0.5;
            const currentWeight = 1 - alphaWeight;

            for (let i = 0; i < data.length; i += 4) {
              data[i] = Math.round(data[i] * currentWeight + prevData[i] * alphaWeight);
              data[i + 1] = Math.round(data[i + 1] * currentWeight + prevData[i + 1] * alphaWeight);
              data[i + 2] = Math.round(data[i + 2] * currentWeight + prevData[i + 2] * alphaWeight);
            }
            ctx.putImageData(imgData, -rw / 2, -rh / 2);
          }

          this._lastDenoiseFrameMap.set(denoiseKey, {
            width: rw,
            height: rh,
            time: currentTime,
            data: new Uint8ClampedArray(data)
          });
        } catch (e) {}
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
          const imgData = ctx.getImageData(-rw / 2, -rh / 2, rw, rh);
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
          ctx.putImageData(imgData, -rw / 2, -rh / 2);
        } catch (e) {}
        break;
      }
    }
  });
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
          scale: [(pScale[0] / 100) * lScale[0], (pScale[1] / 100) * lScale[1]],
          opacity: ((parentAbsolute.opacity ?? 100) / 100) * (local.opacity ?? 100),
        };
      };

      for (let i = tracks.length - 1; i >= 0; i--) {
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
              mediaEl.preload = 'auto';
              mediaEl.load();
            } else if (asset.type === 'audio') {
              mediaEl = new Audio();
              mediaEl.src = asset.url;
              mediaEl.muted = !isEffectiveAudioEnabled;
              mediaEl.preload = 'auto';
              mediaEl.load();
            } else if (asset.type === 'image') {
              mediaEl = new Image();
              mediaEl.src = asset.url;
            }
            if (mediaEl) this.mediaElements.set(asset.id, mediaEl);
          }

          if (asset.type === 'video' && mediaEl && mediaEl.readyState >= 2) isVideoReady = true;
          if (asset.type === 'image' && mediaEl && mediaEl.complete && mediaEl.naturalWidth > 0)
            isImageReady = true;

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
                            try { audioNodeData.chainNodes.input.disconnect(); } catch (_) {}
                            try { audioNodeData.chainNodes.output.disconnect(); } catch (_) {}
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
                    const targetGain = !isEffectiveAudioEnabled ? 0 : vol;
                    audioNodeData.masterGain.gain.setTargetAtTime(targetGain, this.audioContext.currentTime, 0.01);

                    // Ensure media element itself is unmuted so audio streams to WebAudio graph
                    mediaEl.muted = false;
                    mediaEl.volume = 1;
                }
            } else {
                // AudioContext not instantiated, fallback to default HTMLMediaElement volume/mute
                mediaEl.muted = !isEffectiveAudioEnabled;
                if (mediaEl.volume !== vol) mediaEl.volume = vol;
            }

            const targetTime = timeOffset - clip.start + (clip.sourceOffset || 0);
            const drift = Math.abs(mediaEl.currentTime - targetTime);
            // Only seek if drift is large (during playback) or if paused and the target time changed
            if (drift > (isPlaying ? 0.25 : 0.01)) {
              if (mediaEl._lastTargetTime !== targetTime) {
                mediaEl.currentTime = targetTime;
                mediaEl._lastTargetTime = targetTime;
              }
            }
            if (isPlaying && mediaEl.paused) mediaEl.play().catch(() => {});
            else if (!isPlaying && !mediaEl.paused) mediaEl.pause();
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
                  if (clip.isSolid || track.type === 'solid') {
                    ctx.fillStyle = clip.solidColor || track.color || '#2D8CFF';
                    ctx.fillRect(-w / 2, -h / 2, w, h);
                  } else if (!asset) {
                    ctx.fillStyle = track.color || '#2D8CFF';
                    ctx.fillRect(-w / 2, -h / 2, w, h);
                  } else if (asset.type === 'composition') {
                    ctx.translate(-w / 2, -h / 2);
                    drawComposition(asset.id, blurTime - clip.start);
                  } else if (isVideoReady || isImageReady) {
                    ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
                  }
                } catch (e) {}
                ctx.restore();
              }
            }
          }
        }

        if (!renderedWithBlur) {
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

          if (track.type === 'adjustment' || clip.isAdjustment) {
            // Adjustment layers are invisible
          } else if (track.type === 'null' || clip.isNull) {
            // Null layers are invisible
          } else if (track.type === 'camera' || clip.isCamera) {
            // Cameras are invisible
          } else if (track.visible !== false) {
            
            // Apply layer masks
            if (track.masks && track.masks.length > 0) {
              ctx.beginPath();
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

            applyPreLayerEffects(ctx, track, transform);
            let drawn = false;
            try {
              if (asset && (asset.type === 'video' || asset.type === 'image')) {
                if (asset.type === 'video' && isVideoReady) {
                  ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
                  drawn = true;
                } else if (asset.type === 'image' && isImageReady) {
                  ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
                  drawn = true;
                }
              } else if (clip.isSolid || track.type === 'solid') {
                ctx.fillStyle = clip.solidColor || track.color || '#ffffff';
                ctx.fillRect(-w / 2, -h / 2, w, h);
                drawn = true;
              } else if (clip.isShape || track.type === 'shape') {
                const paths = clip.paths || [];
                if (paths.length > 0) {
                    ctx.beginPath();
                    paths.forEach(path => {
                        if (path.type === 'rect') {
                            if (path.roundness) {
                                ctx.roundRect(path.x - path.width/2, path.y - path.height/2, path.width, path.height, path.roundness);
                            } else {
                                ctx.rect(path.x - path.width/2, path.y - path.height/2, path.width, path.height);
                            }
                        } else if (path.type === 'ellipse') {
                            ctx.ellipse(path.x, path.y, path.rx, path.ry, 0, 0, Math.PI * 2);
                        } else if (path.type === 'path' && path.points && path.points.length > 0) {
                            ctx.moveTo(path.points[0].x, path.points[0].y);
                            for (let j = 1; j < path.points.length; j++) {
                                const pt = path.points[j];
                                const prev = path.points[j-1];
                                if (pt.handleIn && prev.handleOut) {
                                    ctx.bezierCurveTo(prev.x + prev.handleOut.x, prev.y + prev.handleOut.y, pt.x + pt.handleIn.x, pt.y + pt.handleIn.y, pt.x, pt.y);
                                } else {
                                    ctx.lineTo(pt.x, pt.y);
                                }
                            }
                            if (path.closed) {
                                const pt = path.points[0];
                                const prev = path.points[path.points.length - 1];
                                if (pt.handleIn && prev.handleOut) {
                                    ctx.bezierCurveTo(prev.x + prev.handleOut.x, prev.y + prev.handleOut.y, pt.x + pt.handleIn.x, pt.y + pt.handleIn.y, pt.x, pt.y);
                                } else {
                                    ctx.closePath();
                                }
                            }
                        }
                    });
                    
                    const fillColor = clip.fill || track.fill || track.color || '#ffab40';
                    if (fillColor && fillColor !== 'none') {
                        ctx.fillStyle = fillColor;
                        ctx.fill();
                    }
                    const strokeWidth = clip.strokeWidth ?? track.strokeWidth ?? 0;
                    const strokeColor = clip.stroke || track.stroke || '#ffffff';
                    if (strokeWidth > 0 && strokeColor && strokeColor !== 'none') {
                        ctx.strokeStyle = strokeColor;
                        ctx.lineWidth = strokeWidth;
                        ctx.stroke();
                    }
                }
                drawn = true;
              } else if (track.type === 'text') {
                const opts = track.textOptions;
                if (opts && opts.text) {
                  const currentFontSize = transform.fontSize !== undefined ? transform.fontSize : (opts.fontSize || 100);
                  const currentTracking = transform.tracking !== undefined ? transform.tracking : (opts.tracking || 0);
                  const currentStrokeWidth = transform.strokeWidth !== undefined ? transform.strokeWidth : (opts.strokeWidth || 0);

                  // After Effects Range Selector Parameters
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
                  ctx.font = `${fontWeight} ${currentFontSize}px ${opts.fontFamily}`;
                  ctx.fillStyle = opts.fillColor;
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';

                  if (textBlur > 0) {
                    ctx.filter = `blur(${textBlur}px)`;
                  }

                  if (opts.shadowEnabled) {
                    ctx.shadowColor = opts.shadowColor || 'rgba(0, 0, 0, 0.8)';
                    ctx.shadowBlur = opts.shadowBlur ?? 8;
                    ctx.shadowOffsetX = opts.shadowOffsetX ?? 2;
                    ctx.shadowOffsetY = opts.shadowOffsetY ?? 2;
                  } else {
                    ctx.shadowColor = 'transparent';
                    ctx.shadowBlur = 0;
                    ctx.shadowOffsetX = 0;
                    ctx.shadowOffsetY = 0;
                  }

                  let text = opts.text;
                  if (opts.textTransform === 'uppercase') text = text.toUpperCase();
                  else if (opts.textTransform === 'lowercase') text = text.toLowerCase();
                  else if (opts.textTransform === 'capitalize') text = text.replace(/\b\w/g, l => l.toUpperCase());

                  const chars = text.split('');

                  let totalWidth = 0;
                  const charWidths = [];
                  chars.forEach((char) => {
                    const m = ctx.measureText(char).width;
                    charWidths.push(m);
                    totalWidth += m + currentTracking;
                  });
                  if (chars.length > 0) totalWidth -= currentTracking;

                  let startX = -totalWidth / 2;

                  chars.forEach((char, i) => {
                    ctx.save();
                    let cx = startX + charWidths[i] / 2;
                    let cy = 0;
                    let copacity = 1;
                    let cscaleX = 1;
                    let cscaleY = 1;
                    let crotation = 0;

                    // Calculate character position in string (0 to 100%)
                    const charPos = chars.length > 1 ? (i / (chars.length - 1)) * 100 : 0;

                    // After Effects Range Selector weight calculation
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

                    // Apply character animators modulated by Range Selector weight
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
                      ctx.transform(1, 0, Math.tan((textSkew * Math.PI) / 180), 1, 0, 0);
                    }

                    if (track.effects) {
                      const clipTime = timeOffset - clip.start;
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
                            charIndex: i,
                            totalChars: chars.length,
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

                    // Per-character overrides from Character Panel
                    if (opts.charOverrides && opts.charOverrides[i]) {
                      const ov = opts.charOverrides[i];
                      if (ov.xOffset) cx += Number(ov.xOffset);
                      if (ov.yOffset) cy += Number(ov.yOffset);
                      if (ov.opacity !== undefined) copacity *= ov.opacity > 1 ? ov.opacity / 100 : ov.opacity;
                      if (ov.scale !== undefined) {
                        cscaleX *= Number(ov.scale);
                        cscaleY *= Number(ov.scale);
                      }
                      if (ov.rotation !== undefined) crotation += (Number(ov.rotation) * Math.PI) / 180;
                      if (ov.fillColor) ctx.fillStyle = ov.fillColor;
                    }

                    ctx.translate(cx, cy);
                    if (crotation) ctx.rotate(crotation);
                    if (cscaleX !== 1 || cscaleY !== 1) ctx.scale(cscaleX, cscaleY);
                    ctx.globalAlpha *= Math.max(0, Math.min(1, copacity));

                    const drawStrokeWidth = currentStrokeWidth || opts.strokeWidth;
                    if (opts.strokeEnabled && drawStrokeWidth) {
                      ctx.strokeStyle = opts.strokeColor || '#000000';
                      ctx.lineWidth = drawStrokeWidth;
                      ctx.strokeText(char, 0, 0);
                    }

                    ctx.fillText(char, 0, 0);
                    ctx.restore();

                    startX += charWidths[i] + currentTracking;
                  });
                }
                drawn = true;
              } else if (!asset) {
                ctx.fillStyle = track.color || '#2D8CFF';
                ctx.fillRect(-w / 2, -h / 2, w, h);
                drawn = true;
              } else if (asset?.type === 'composition') {
                ctx.translate(-w / 2, -h / 2);
                drawComposition(asset.id, timeOffset - clip.start);
                drawn = true;
              }
              if (drawn) {
                applyPostLayerEffects(ctx, track, transform, w, h, timeOffset - clip.start);
              }
            } catch (e) {
              drawn = false;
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
        ctx.restore();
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
