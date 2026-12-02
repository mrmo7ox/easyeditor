import { getInterpolatedTransform } from '../utils/interpolation';
import { getAnchorPoint } from '../hooks/resolveTrackTransform';
import { buildAudioEffectChain, updateAudioEffectChain, getAudioEffects, combineAudioStages } from '../utils/audioEffects';
import {
  resolveClipSourceTime,
  findActiveClip,
  hasSoloTrack,
  isTrackVisible,
  isTrackAudible,
  isCameraTrack,
  getMediaInstanceKey,
} from './trackTiming';
import {
  applyDropShadow,
  applyMaskCutout,
  applyPostEffects,
  buildLayerFilter,
  getDevicePixelScale,
  getLayerPadding,
  layerNeedsIsolation,
} from './effectRenderers';
import { applyMaskClip, drawShapeContent, drawTextContent } from './layerContent';
import { applyProceduralMotion } from './proceduralMotion';
import { recordFrameTime } from './renderStats';
import { VideoFrameReader } from './videoFrameReader';
import { drawModel, getReadyModel, preloadModel } from './modelRenderer';
import { isModelAnimated } from '../models/modelOptions';
import { collectParticleSourceIds, isParticleSourceCandidate, trackUsesParticleCamera } from './particleSources';
import { createCamera, createProjector, drawWarpedImage, estimateProjectedScale, getFocalLength, isThreeDLayer } from './layer3d';
import { createDepthOfField, getLayerDepthBlur } from './cameraDepth';

export { resolveClipSourceTime };

const MAX_COMP_DEPTH = 10;
const MAX_LAYER_DIMENSION = 8192;
const MAX_LAYER_AREA = 40000000;
const DEFAULT_MEDIA_TIMEOUT_MS = 30000;
const CANVAS_CACHE_PRUNE_INTERVAL = 120;
const CANVAS_CACHE_MAX_IDLE_FRAMES = 600;
const MIN_PLAYBACK_RATE = 0.0625;
const MAX_PLAYBACK_RATE = 16;
const CROP_PREVIEW_ALPHA = 0.3;
const PARTICLE_SOURCE_MAX_SIZE = 1024;

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function layerOpacity(transform) {
  return clamp01((transform.opacity ?? 100) / 100);
}

function speedToRate(speedPct) {
  return Math.max(0.01, (speedPct ?? 100) || 100) / 100;
}

function clampToMediaDuration(mediaEl, time) {
  const duration = mediaEl.duration;
  const bounded = Number.isFinite(duration) && duration > 0 ? Math.min(time, duration - 0.001) : time;
  return Math.max(0, bounded);
}

function disconnectNode(node) {
  if (!node) return;
  try {
    node.disconnect();
  } catch (e) {
    if (e?.name !== 'InvalidAccessError') console.warn('[RenderEngine] Audio node disconnect failed', e);
  }
}

function isVideoFrameReady(source) {
  if (!source) return false;
  if (source.tagName !== 'VIDEO') return source.width > 0;
  return source.readyState >= 2 || (source.readyState >= 1 && source.videoWidth > 0);
}

function withTimeout(promise, timeoutMs, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out decoding "${label}"`)), Math.max(0, timeoutMs));
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isImageReady(mediaEl) {
  return !!mediaEl && mediaEl.complete && mediaEl.naturalWidth > 0;
}

function resetContext(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  return ctx;
}

function applyLayerMatrix(ctx, comp, transform) {
  const x = transform.position?.[0] ?? comp.width / 2;
  const y = transform.position?.[1] ?? comp.height / 2;
  let scale = transform.scale ?? [100, 100];
  if (typeof scale === 'number') scale = [scale, scale];
  ctx.translate(x, y);
  ctx.rotate(((transform.rotation ?? 0) * Math.PI) / 180);
  ctx.scale(scale[0] / 100, scale[1] / 100);
  const [anchorX, anchorY] = getAnchorPoint(transform);
  ctx.translate(-anchorX, -anchorY);
}

function getLayerSize(track, clip, asset, comp, mediaEl) {
  if (clip.isSolid) return [clip.solidWidth || comp.width || 1920, clip.solidHeight || comp.height || 1080];
  if (asset?.type === 'solid') return [asset.width || comp.width || 1920, asset.height || comp.height || 1080];
  if (asset?.type === 'composition') return [asset.width || 1920, asset.height || 1080];
  const fallbackW = track.width || comp.width || 400;
  const fallbackH = track.height || comp.height || 300;
  if (!asset) return [fallbackW, fallbackH];
  return [
    mediaEl?.naturalWidth || mediaEl?.videoWidth || mediaEl?.width || asset.width || fallbackW,
    mediaEl?.naturalHeight || mediaEl?.videoHeight || mediaEl?.height || asset.height || fallbackH,
  ];
}

function createTransformResolver(comp, tracks) {
  const resolve = (trackId, time, visited = new Set()) => {
    const track = tracks.find((t) => t.id === trackId);
    if (!track) return getInterpolatedTransform({}, time);
    const local = applyProceduralMotion(track, getInterpolatedTransform(track.transform, time), time);
    if (!track.parentId || visited.has(track.parentId)) return local;
    visited.add(track.id);
    const parent = resolve(track.parentId, time, visited);
    const sum = (key) => (Number(parent[key]) || 0) + (Number(local[key]) || 0);
    return {
      ...local,
      position: [
        (parent.position?.[0] ?? 0) + (local.position?.[0] ?? 0) - (comp.width / 2 || 960),
        (parent.position?.[1] ?? 0) + (local.position?.[1] ?? 0) - (comp.height / 2 || 540),
      ],
      rotation: sum('rotation'),
      positionZ: sum('positionZ'),
      rotationX: sum('rotationX'),
      rotationY: sum('rotationY'),
    };
  };
  return resolve;
}

function isLayerMoving(resolveTransform, trackId, time, blurDuration) {
  const tA = resolveTransform(trackId, Math.max(0, time - blurDuration / 2));
  const tB = resolveTransform(trackId, time + blurDuration / 2);
  let sA = tA.scale ?? [100, 100];
  if (typeof sA === 'number') sA = [sA, sA];
  let sB = tB.scale ?? [100, 100];
  if (typeof sB === 'number') sB = [sB, sB];
  const aA = getAnchorPoint(tA);
  const aB = getAnchorPoint(tB);
  return (
    Math.abs(aA[0] - aB[0]) > 0.1 ||
    Math.abs(aA[1] - aB[1]) > 0.1 ||
    Math.abs((tA.position?.[0] ?? 0) - (tB.position?.[0] ?? 0)) > 0.1 ||
    Math.abs((tA.position?.[1] ?? 0) - (tB.position?.[1] ?? 0)) > 0.1 ||
    Math.abs(sA[0] - sB[0]) > 0.1 ||
    Math.abs(sA[1] - sB[1]) > 0.1 ||
    Math.abs((tA.rotation ?? 0) - (tB.rotation ?? 0)) > 0.1 ||
    Math.abs((Number(tA.positionZ) || 0) - (Number(tB.positionZ) || 0)) > 0.1 ||
    Math.abs((Number(tA.rotationX) || 0) - (Number(tB.rotationX) || 0)) > 0.1 ||
    Math.abs((Number(tA.rotationY) || 0) - (Number(tB.rotationY) || 0)) > 0.1
  );
}

function hasTimeDrivenContent(track) {
  return isModelAnimated(track) || (track.effects || []).some((effect) => effect.id === 'particles');
}

function waitForMediaEvent(mediaEl, events, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      events.forEach((name) => mediaEl.removeEventListener(name, onEvent));
    };
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out loading media "${label}"`));
    }, Math.max(0, timeoutMs));
    events.forEach((name) => mediaEl.addEventListener(name, onEvent));
  });
}

function forEachMediaClip(assets, rootCompId, visit) {
  const walk = (compId, path, depth) => {
    if (depth > MAX_COMP_DEPTH) return;
    const comp = assets.find((a) => a.id === compId && a.type === 'composition');
    if (!comp) return;
    (comp.tracks || []).forEach((track) => {
      (track.clips || []).forEach((clip) => {
        const asset = clip.assetId ? assets.find((a) => a.id === clip.assetId) : null;
        const key = getMediaInstanceKey(path, track, clip);
        if (asset?.type === 'composition') walk(asset.id, key, depth + 1);
        visit({ comp, track, clip, asset, key });
      });
    });
  };
  walk(rootCompId, rootCompId, 0);
}

export default class RenderEngine {
  constructor(canvas, getState, options = {}) {
    this.canvas = canvas;
    this.getState = getState;
    this.isHeadless = options.headless === true;
    this.skipWhileExporting = options.skipWhileExporting ?? !this.isHeadless;
    this.publishMediaElements = options.publishMediaElements ?? !this.isHeadless;
    this.animationFrameId = null;
    this.isRunning = false;
    this.disposed = false;
    this.mediaElements = new Map();
    this.publishedMedia = new Map();
    this.mediaAudioNodes = new Map();
    this.activeMediaInstances = [];
    this.frameReaders = new Map();
    this.decodedFrames = new Map();
    this.undecodableAssetIds = new Set();
    this.canvasCache = new Map();
    this.denoiseFrames = new Map();
    this.frameCounter = 0;
    this.audioContext = null;
    this.exportSeekBias = 0;
    this.pausedForExport = false;
    this.handleAsyncContentReady = () => {
      if (!this.disposed && !this.getState().isPlaying) this.forceRender();
    };

    this.prevTime = null;
    this.prevAssets = null;
    this.prevCompId = null;
    this.prevIsPlaying = null;
    this.prevShowAlpha = null;

    if (this.publishMediaElements) window.__mediaElements = this.publishedMedia;

    this.render = this.render.bind(this);
    this.particleSourceStack = new Set();
    this.getScratchCanvas = (slot, width, height) => this.getCachedCanvas(`scratch:${slot}`, width, height);
    this.getReadbackCanvas = (width, height) => this.getCachedCanvas('scratch:readback', width, height, true);
  }

  start() {
    if (this.disposed || this.isRunning) return;
    this.isRunning = true;
    this.render();
  }

  stop() {
    this.isRunning = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    this.pauseAllMedia();
  }

  dispose() {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;

    this.mediaAudioNodes.forEach((nodes) => {
      disconnectNode(nodes.source);
      disconnectNode(nodes.chainNodes?.input);
      disconnectNode(nodes.chainNodes?.output);
      disconnectNode(nodes.masterGain);
    });
    this.mediaAudioNodes.clear();

    this.mediaElements.forEach((mediaEl) => {
      if (typeof mediaEl.pause === 'function') mediaEl.pause();
      mediaEl.removeAttribute('src');
      if (typeof mediaEl.load === 'function') mediaEl.load();
    });
    this.mediaElements.clear();
    this.disposeFrameReaders(() => true);
    this.decodedFrames.clear();
    this.publishedMedia.clear();
    this.activeMediaInstances = [];
    if (window.__mediaElements === this.publishedMedia) delete window.__mediaElements;

    if (this.audioContext) {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }

    this.canvasCache.forEach(({ canvas }) => {
      canvas.width = 0;
      canvas.height = 0;
    });
    this.canvasCache.clear();
    this.denoiseFrames.clear();
  }

  disposeFrameReaders(shouldDispose) {
    this.frameReaders.forEach((reader, key) => {
      if (!shouldDispose(key)) return;
      reader.dispose();
      this.frameReaders.delete(key);
    });
  }

  pauseAllMedia() {
    this.mediaElements.forEach((mediaEl) => {
      if (typeof mediaEl.pause === 'function' && !mediaEl.paused) mediaEl.pause();
    });
  }

  isExportState(state) {
    return !!state.isExporting && this.isHeadless;
  }

  shouldSkipForExport(state) {
    return this.skipWhileExporting && !!state.isExporting;
  }

  forceRender() {
    if (this.disposed) return;
    const state = this.getState();
    if (this.shouldSkipForExport(state)) return;
    this.prevTime = null;
    this.drawFrame(state);
  }

  render() {
    if (!this.isRunning || this.disposed) return;
    const state = this.getState();

    if (this.shouldSkipForExport(state)) {
      if (!this.pausedForExport) {
        this.pauseAllMedia();
        this.pausedForExport = true;
      }
      this.prevTime = null;
      this.animationFrameId = requestAnimationFrame(this.render);
      return;
    }
    this.pausedForExport = false;

    const curCanvasW = this.canvas ? this.canvas.width : 0;
    const curCanvasH = this.canvas ? this.canvas.height : 0;
    const isDirty =
      this.isExportState(state) ||
      state.currentTime !== this.prevTime ||
      state.assets !== this.prevAssets ||
      state.activeCompositionId !== this.prevCompId ||
      state.isPlaying !== this.prevIsPlaying ||
      state.showAlpha !== this.prevShowAlpha ||
      state.exportAlpha !== this.prevExportAlpha ||
      curCanvasW !== this.prevCanvasW ||
      curCanvasH !== this.prevCanvasH;

    if (isDirty) {
      const started = performance.now();
      this.drawFrame(state);
      recordFrameTime(performance.now() - started);
      this.prevTime = state.currentTime;
      this.prevAssets = state.assets;
      this.prevCompId = state.activeCompositionId;
      this.prevIsPlaying = state.isPlaying;
      this.prevShowAlpha = state.showAlpha;
      this.prevExportAlpha = state.exportAlpha;
      this.prevCanvasW = curCanvasW;
      this.prevCanvasH = curCanvasH;
    }

    this.animationFrameId = requestAnimationFrame(this.render);
  }

  getCachedCanvas(key, width, height, willReadFrequently = false) {
    let entry = this.canvasCache.get(key);
    if (!entry) {
      entry = { canvas: document.createElement('canvas'), lastUsed: 0 };
      if (willReadFrequently) entry.canvas.getContext('2d', { willReadFrequently: true });
      this.canvasCache.set(key, entry);
    }
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (entry.canvas.width !== w) entry.canvas.width = w;
    if (entry.canvas.height !== h) entry.canvas.height = h;
    entry.lastUsed = this.frameCounter;
    return entry.canvas;
  }

  pruneCanvasCache() {
    this.frameCounter++;
    if (this.frameCounter % CANVAS_CACHE_PRUNE_INTERVAL !== 0) return;
    this.canvasCache.forEach((entry, key) => {
      if (this.frameCounter - entry.lastUsed > CANVAS_CACHE_MAX_IDLE_FRAMES) {
        entry.canvas.width = 0;
        entry.canvas.height = 0;
        this.canvasCache.delete(key);
      }
    });
  }

  collectMediaInstances(assets, rootCompId, time) {
    const instances = [];
    const visit = (compId, compTime, path, parent, depth) => {
      if (depth > MAX_COMP_DEPTH) return;
      const comp = assets.find((a) => a.id === compId && a.type === 'composition');
      if (!comp) return;
      const tracks = comp.tracks || [];
      const soloActive = hasSoloTrack(tracks);
      const particleSourceIds = collectParticleSourceIds(tracks, compTime);

      tracks.forEach((track) => {
        const visible = parent.visible && (isTrackVisible(track, soloActive) || particleSourceIds.has(track.id));
        const audible = parent.audible && isTrackAudible(track, soloActive);
        if (!visible && !audible) return;
        const clip = findActiveClip(track, compTime);
        if (!clip) return;
        const asset = clip.assetId ? assets.find((a) => a.id === clip.assetId) : null;
        if (!asset) return;

        const transform = getInterpolatedTransform(track.transform, compTime);
        const sourceTime = resolveClipSourceTime(track.transform, clip, compTime, track.reverse === true);
        const key = getMediaInstanceKey(path, track, clip);
        const layerState = {
          visible,
          audible,
          volume: parent.volume * clamp01((transform.volume ?? 100) / 100),
          rate: parent.rate * speedToRate(transform.speed),
          reversed: parent.reversed !== (track.reverse === true),
        };

        const audioStages = [{ effects: getAudioEffects(track), transform }, ...parent.audioStages].filter((stage) => stage.effects.length > 0);

        if (asset.type === 'composition') {
          visit(asset.id, Math.max(0, sourceTime), key, { ...layerState, audioStages }, depth + 1);
        } else if (asset.url && (asset.type === 'video' || asset.type === 'audio' || (asset.type === 'image' && visible))) {
          instances.push({
            ...layerState,
            key,
            asset,
            track,
            transform,
            sourceTime,
            audioStages,
            audible: audible && asset.type !== 'image',
          });
        }
      });
    };
    visit(rootCompId, time, rootCompId, { visible: true, audible: true, volume: 1, rate: 1, reversed: false, audioStages: [] }, 0);
    return instances;
  }

  getOrCreateMediaElement(key, asset) {
    let mediaEl = this.mediaElements.get(key);
    if (mediaEl) {
      if (asset.url && mediaEl._assetUrl !== asset.url) {
        mediaEl._assetUrl = asset.url;
        mediaEl._lastTargetTime = undefined;
        mediaEl.src = asset.url;
        if (typeof mediaEl.load === 'function') mediaEl.load();
      }
      return mediaEl;
    }

    const onMediaUpdate = () => {
      if (this.disposed) return;
      if (!this.getState().isPlaying) this.forceRender();
    };

    if (asset.type === 'video') {
      mediaEl = document.createElement('video');
      mediaEl.playsInline = true;
      mediaEl.crossOrigin = 'anonymous';
      mediaEl.preload = 'auto';
      mediaEl.muted = true;
      if (!this.isHeadless) {
        ['loadedmetadata', 'loadeddata', 'canplay', 'seeked'].forEach((name) => mediaEl.addEventListener(name, onMediaUpdate));
      }
      mediaEl.addEventListener('error', (err) => {
        console.warn(`[RenderEngine] Video playback error for "${asset.name}":`, err);
      });
      mediaEl.src = asset.url;
      mediaEl.load();
    } else if (asset.type === 'audio') {
      mediaEl = new Audio();
      mediaEl.preload = 'auto';
      mediaEl.muted = true;
      mediaEl.src = asset.url;
      mediaEl.load();
    } else if (asset.type === 'image') {
      mediaEl = new Image();
      mediaEl.crossOrigin = 'anonymous';
      if (!this.isHeadless) mediaEl.onload = onMediaUpdate;
      mediaEl.src = asset.url;
    } else {
      return null;
    }

    mediaEl._assetUrl = asset.url;
    this.mediaElements.set(key, mediaEl);
    if (!this.publishedMedia.has(asset.id)) this.publishedMedia.set(asset.id, mediaEl);
    return mediaEl;
  }

  ensureAudioContext() {
    if (this.audioContext) return this.audioContext;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) this.audioContext = new AudioContextClass();
    return this.audioContext;
  }

  routeInstanceAudio(instance, mediaEl, isPlaying) {
    const gainValue = instance.audible && !instance.reversed ? instance.volume : 0;
    const { effects: audioEffects, transform: effectTransform } = combineAudioStages(instance.audioStages);
    const needsGraph = audioEffects.length > 0 || this.mediaAudioNodes.has(instance.key);
    const audioContext = needsGraph ? this.ensureAudioContext() : null;

    if (!audioContext) {
      mediaEl.muted = gainValue === 0;
      if (mediaEl.volume !== gainValue) mediaEl.volume = clamp01(gainValue);
      return;
    }

    if (audioContext.state === 'suspended' && isPlaying) audioContext.resume().catch(() => {});

    let nodes = this.mediaAudioNodes.get(instance.key);
    if (!nodes) {
      try {
        const source = audioContext.createMediaElementSource(mediaEl);
        const masterGain = audioContext.createGain();
        masterGain.connect(audioContext.destination);
        nodes = { source, masterGain, chainNodes: null, currentEffectsStr: null };
        this.mediaAudioNodes.set(instance.key, nodes);
      } catch (e) {
        console.warn('[RenderEngine] Could not create MediaElementSource', e);
        mediaEl.muted = gainValue === 0;
        return;
      }
    }

    const effectsStr = JSON.stringify(audioEffects.map((e) => `${e.id}_${e.instanceId}`));
    if (nodes.currentEffectsStr !== effectsStr) {
      disconnectNode(nodes.source);
      if (nodes.chainNodes) {
        disconnectNode(nodes.chainNodes.input);
        disconnectNode(nodes.chainNodes.output);
        nodes.chainNodes = null;
      }
      if (audioEffects.length > 0) {
        nodes.chainNodes = buildAudioEffectChain(audioContext, audioEffects);
        nodes.source.connect(nodes.chainNodes.input);
        nodes.chainNodes.output.connect(nodes.masterGain);
      } else {
        nodes.source.connect(nodes.masterGain);
      }
      nodes.currentEffectsStr = effectsStr;
    }

    if (nodes.chainNodes && audioEffects.length > 0) {
      updateAudioEffectChain(audioContext, nodes.chainNodes, audioEffects, effectTransform, false);
    }
    nodes.masterGain.gain.setTargetAtTime(gainValue, audioContext.currentTime, 0.01);
    mediaEl.muted = false;
    mediaEl.volume = 1;
  }

  syncInstanceTime(instance, mediaEl, isPlaying, exportMode) {
    const seekTo = (time) => {
      if (mediaEl._lastTargetTime !== time) {
        mediaEl.currentTime = time;
        mediaEl._lastTargetTime = time;
      }
    };

    if (exportMode) {
      seekTo(clampToMediaDuration(mediaEl, instance.sourceTime + this.exportSeekBias));
      if (!mediaEl.paused) mediaEl.pause();
      return;
    }

    const target = clampToMediaDuration(mediaEl, instance.sourceTime);
    if (instance.reversed) {
      seekTo(target);
      if (!mediaEl.paused) mediaEl.pause();
      return;
    }

    const desiredRate = Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, instance.rate));
    if (Math.abs(mediaEl.playbackRate - desiredRate) > 0.01) mediaEl.playbackRate = desiredRate;
    const drift = Math.abs(mediaEl.currentTime - target);
    if (drift > (isPlaying ? 0.25 : 0.01)) seekTo(target);
    if (isPlaying && mediaEl.paused) mediaEl.play().catch(() => {});
    else if (!isPlaying && !mediaEl.paused) mediaEl.pause();
  }

  syncMedia(state, exportMode) {
    const collected = this.collectMediaInstances(state.assets, state.activeCompositionId, state.currentTime);
    const instances = exportMode ? collected.filter((instance) => instance.visible && instance.asset.type !== 'audio') : collected;
    const activeKeys = new Set();

    instances.forEach((instance) => {
      if (exportMode && instance.asset.type === 'video' && !this.undecodableAssetIds.has(instance.asset.id)) {
        instance.decoded = true;
        activeKeys.add(instance.key);
        return;
      }
      const mediaEl = this.getOrCreateMediaElement(instance.key, instance.asset);
      if (!mediaEl) return;
      activeKeys.add(instance.key);
      if (instance.asset.type === 'image') return;
      if (exportMode) mediaEl.muted = true;
      else this.routeInstanceAudio(instance, mediaEl, state.isPlaying);
      this.syncInstanceTime(instance, mediaEl, state.isPlaying, exportMode);
    });

    this.mediaElements.forEach((mediaEl, key) => {
      if (!activeKeys.has(key) && typeof mediaEl.pause === 'function' && !mediaEl.paused) mediaEl.pause();
    });
    if (exportMode) this.disposeFrameReaders((key) => !activeKeys.has(key));
    this.activeMediaInstances = instances;
  }

  async waitForMediaElement(mediaEl, asset, deadline) {
    const label = asset.name || asset.id;
    if (mediaEl.tagName === 'IMG') {
      try {
        await mediaEl.decode();
      } catch {
        if (!isImageReady(mediaEl)) throw new Error(`Failed to load image "${label}"`);
      }
      return;
    }
    if (mediaEl.tagName !== 'VIDEO') return;
    while (!mediaEl.error && (mediaEl.readyState < 2 || mediaEl.seeking)) {
      await waitForMediaEvent(mediaEl, ['loadeddata', 'seeked', 'canplay', 'error'], deadline - Date.now(), label);
    }
    if (mediaEl.error) throw new Error(`Failed to load video "${label}"`);
  }

  getFrameReader(instance) {
    const { key, asset } = instance;
    const existing = this.frameReaders.get(key);
    if (existing && existing.assetUrl === asset.url) return existing;
    existing?.dispose();
    const reader = new VideoFrameReader(asset);
    this.frameReaders.set(key, reader);
    return reader;
  }

  async loadDecodedFrame(instance, deadline) {
    const { key, asset } = instance;
    const label = asset.name || asset.id;
    try {
      const frame = await withTimeout(this.getFrameReader(instance).frameAt(instance.sourceTime + this.exportSeekBias), deadline - Date.now(), label);
      if (frame) this.decodedFrames.set(key, frame);
    } catch (err) {
      console.warn(`[RenderEngine] Decoding "${label}" with WebCodecs failed; using the video element instead:`, err);
      this.undecodableAssetIds.add(asset.id);
      this.disposeFrameReaders((readerKey) => readerKey === key);
      const mediaEl = this.getOrCreateMediaElement(key, asset);
      if (!mediaEl) return;
      mediaEl.muted = true;
      this.syncInstanceTime(instance, mediaEl, false, true);
      await this.waitForMediaElement(mediaEl, asset, deadline);
    }
  }

  async waitForMediaReady(timeoutMs = DEFAULT_MEDIA_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    await Promise.all(this.activeMediaInstances.map((instance) => {
      if (instance.decoded) return this.loadDecodedFrame(instance, deadline);
      const mediaEl = this.mediaElements.get(instance.key);
      return mediaEl ? this.waitForMediaElement(mediaEl, instance.asset, deadline) : null;
    }));
  }

  async preloadMedia(rootCompId, timeoutMs = DEFAULT_MEDIA_TIMEOUT_MS) {
    const { assets } = this.getState();
    const deadline = Date.now() + timeoutMs;
    const pending = [];
    forEachMediaClip(assets, rootCompId, ({ asset, key }) => {
      if (asset?.type === 'model' && asset.url) {
        pending.push(withTimeout(preloadModel(asset, assets), deadline - Date.now(), asset.name || asset.id).catch((err) => {
          console.warn('[RenderEngine] 3D model preload failed:', err);
        }));
        return;
      }
      if (!asset?.url || (asset.type !== 'video' && asset.type !== 'image')) return;
      const mediaEl = this.getOrCreateMediaElement(key, asset);
      if (!mediaEl) return;
      pending.push(this.waitForMediaElement(mediaEl, asset, deadline).catch((err) => {
        console.warn('[RenderEngine] Media preload failed; it will be retried when its frame renders:', err);
      }));
    });
    await Promise.all(pending);
  }

  async loadFonts(rootCompId) {
    if (typeof document === 'undefined' || !document.fonts) return;
    const { assets } = this.getState();
    const loads = [];
    forEachMediaClip(assets, rootCompId, ({ track }) => {
      const opts = track.type === 'text' ? track.textOptions : null;
      if (!opts?.fontFamily) return;
      const descriptor = `${opts.fontWeight || 'normal'} ${opts.fontSize || 100}px ${opts.fontFamily}`;
      loads.push(document.fonts.load(descriptor, opts.text || undefined).catch(() => []));
    });
    await Promise.all(loads);
    await document.fonts.ready;
  }

  async renderFrameForExport(time, fps) {
    const state = { ...this.getState(), currentTime: time, isPlaying: false };
    this.exportSeekBias = Math.min(0.5 / (fps || 30), 0.005);
    this.decodedFrames.clear();
    this.syncMedia(state, this.isExportState(state));
    await this.waitForMediaReady();
    this.drawFrame(state, { skipMediaSync: true });
  }

  drawFrame(state = this.getState(), options = {}) {
    if (this.disposed || !this.canvas) return;
    const { assets, activeCompositionId, currentTime, isPlaying, showAlpha, exportAlpha } = state;
    if (!activeCompositionId) return;
    const currentComp = assets.find((a) => a.id === activeCompositionId);
    if (!currentComp) return;

    const exportMode = this.isExportState(state);
    const baseW = currentComp.width || 1920;
    const baseH = currentComp.height || 1080;
    let scaleX;
    let scaleY;

    if (exportMode) {
      const resScale = state.exportResScale || 1.0;
      const exportDpr = state.exportSuperSample ? 2 : 1;
      const targetW = Math.round(Math.max(16, Math.round(baseW * resScale)) * exportDpr);
      const targetH = Math.round(Math.max(16, Math.round(baseH * resScale)) * exportDpr);
      if (this.canvas.width !== targetW) this.canvas.width = targetW;
      if (this.canvas.height !== targetH) this.canvas.height = targetH;
      scaleX = targetW / baseW;
      scaleY = targetH / baseH;
    } else {
      scaleX = this.canvas.width / baseW;
      scaleY = this.canvas.height / baseH;
    }

    if (!options.skipMediaSync) this.syncMedia(state, exportMode);

    const ctx = resetContext(this.canvas);
    ctx.save();
    ctx.scale(scaleX, scaleY);
    if (!(showAlpha || (exportMode && exportAlpha === true))) {
      ctx.fillStyle = currentComp.bgColor || '#000000';
      ctx.fillRect(0, 0, baseW, baseH);
    }

    const frame = {
      assets,
      isPlaying,
      exportMode,
      exportShutterSamples: state.exportShutterSamples,
    };
    this.drawComposition(frame, ctx, currentComp.id, currentTime, currentComp.id, 0);
    ctx.restore();
    this.pruneCanvasCache();
  }

  drawComposition(frame, ctx, compId, time, path, depth) {
    if (depth > MAX_COMP_DEPTH) return;
    const comp = frame.assets.find((a) => a.id === compId && a.type === 'composition');
    if (!comp) return;

    const tracks = comp.tracks || [];
    const soloActive = hasSoloTrack(tracks);
    const resolveTransform = createTransformResolver(comp, tracks);
    const cameraIndex = tracks.findIndex((t) => isCameraTrack(t) && t.visible !== false);
    const cameraTransform = cameraIndex !== -1 ? resolveTransform(tracks[cameraIndex].id, time) : null;
    const focal = getFocalLength(comp, cameraTransform);
    const camera = cameraTransform ? createCamera(comp, cameraTransform) : null;
    const depthOfField = createDepthOfField(cameraTransform, focal);
    const particleSources = {
      has: (trackId) => tracks.some((t) => t.id === trackId && isParticleSourceCandidate(t)),
      render: (trackId) => this.renderParticleSource(frame, comp, path, trackId, time, depth, resolveTransform, particleSources),
    };
    let cameraApplied = false;

    for (let i = tracks.length - 1; i >= 0; i--) {
      if (cameraIndex !== -1) {
        if (i > cameraIndex && !cameraApplied) {
          ctx.save();
          ctx.transform(camera.matrix.a, camera.matrix.b, camera.matrix.c, camera.matrix.d, camera.matrix.e, camera.matrix.f);
          cameraApplied = true;
        } else if (i <= cameraIndex && cameraApplied) {
          ctx.restore();
          cameraApplied = false;
        }
      }

      const track = tracks[i];
      if (!isTrackVisible(track, soloActive)) continue;
      if (track.type === 'null' || track.type === 'camera') continue;
      const layerCamera = cameraApplied ? camera : null;
      const particleCamera = layerCamera && trackUsesParticleCamera(track, time) ? { camera: layerCamera, focal, depthOfField } : null;
      const transform = resolveTransform(track.id, time);
      const depthBlur = layerCamera && isThreeDLayer(track) ? getLayerDepthBlur(depthOfField, transform, comp, focal, particleCamera ? null : layerCamera) : 0;
      const layer = this.buildLayer(frame, comp, path, track, time, { focal, camera: particleCamera ? null : layerCamera, particleCamera, particleSources, depthBlur });
      if (!layer) continue;

      try {
        if (track.type === 'adjustment' || layer.clip.isAdjustment) {
          this.drawAdjustmentLayer(ctx, layer, transform, time);
        } else if (!this.drawMotionBlurredLayer(frame, ctx, layer, transform, time, resolveTransform, depth)) {
          this.drawLayer(frame, ctx, layer, transform, time, depth);
        }
      } catch (e) {
        console.error('[RenderEngine] Layer render error:', e);
      }
    }

    if (cameraApplied) ctx.restore();
  }

  buildLayer(frame, comp, path, track, time, context) {
    const clip = findActiveClip(track, time);
    if (!clip || clip.isNull || clip.isCamera) return null;
    const asset = clip.assetId ? frame.assets.find((a) => a.id === clip.assetId) : null;
    if (asset?.type === 'audio') return null;
    const key = getMediaInstanceKey(path, track, clip);
    const mediaEl = this.decodedFrames.get(key) || this.mediaElements.get(key) || null;
    const [width, height] = getLayerSize(track, clip, asset, comp, mediaEl);
    return { track, clip, asset, comp, key, mediaEl, width, height, focal: null, camera: null, particleCamera: null, particleSources: null, depthBlur: 0, ...context };
  }

  renderParticleSource(frame, comp, path, trackId, time, depth, resolveTransform, particleSources) {
    if (this.particleSourceStack.has(trackId)) return null;
    const track = (comp.tracks || []).find((t) => t.id === trackId);
    if (!isParticleSourceCandidate(track)) return null;
    const layer = this.buildLayer(frame, comp, path, track, time, { particleSources });
    if (!layer || layer.clip.isAdjustment) return null;
    const deviceScale = Math.min(1, PARTICLE_SOURCE_MAX_SIZE / Math.max(layer.width, layer.height, 1));
    this.particleSourceStack.add(trackId);
    try {
      return this.renderIsolatedLayer(frame, layer, resolveTransform(trackId, time), time, depth, deviceScale)?.canvas ?? null;
    } finally {
      this.particleSourceStack.delete(trackId);
    }
  }

  drawLayer(frame, ctx, layer, transform, time, depth) {
    ctx.save();
    try {
      ctx.globalCompositeOperation = layer.track.blendMode || 'source-over';
      ctx.globalAlpha = layerOpacity(transform);
      this.paintPlacedLayer(frame, ctx, layer, transform, time, depth);
    } finally {
      ctx.restore();
    }
  }

  paintPlacedLayer(frame, ctx, layer, transform, time, depth, sharedRender = null) {
    if (layer.particleCamera) {
      const { a, b, c, d, e, f } = layer.particleCamera.camera.inverseMatrix;
      ctx.transform(a, b, c, d, e, f);
    }
    if (isThreeDLayer(layer.track)) {
      this.paintThreeDLayer(frame, ctx, layer, transform, time, depth, sharedRender);
      return;
    }
    applyLayerMatrix(ctx, layer.comp, transform);
    this.paintLayer(frame, ctx, layer, transform, time, depth, sharedRender);
  }

  getIsolatedRender(frame, layer, transform, time, depth, deviceScale, sharedRender) {
    if (!sharedRender) return this.renderIsolatedLayer(frame, layer, transform, time, depth, deviceScale);
    if (!sharedRender.done) {
      sharedRender.rendered = this.renderIsolatedLayer(frame, layer, sharedRender.transform, sharedRender.time, depth, deviceScale);
      sharedRender.done = true;
    }
    return sharedRender.rendered;
  }

  paintThreeDLayer(frame, ctx, layer, transform, time, depth, sharedRender) {
    const { track, comp, focal, camera } = layer;
    const baseMatrix = camera ? ctx.getTransform().multiply(camera.inverseMatrix) : ctx.getTransform();
    const baseScale = Math.sqrt(Math.abs(baseMatrix.a * baseMatrix.d - baseMatrix.b * baseMatrix.c));
    const deviceScale = baseScale * estimateProjectedScale(transform, focal, camera);
    if (!(deviceScale > 1e-6)) return;
    const rendered = this.getIsolatedRender(frame, layer, transform, time, depth, deviceScale, sharedRender);
    if (!rendered) return;
    const project = createProjector(transform, comp, focal, camera);
    const halfW = rendered.fullW / 2;
    const halfH = rendered.fullH / 2;
    const corners = [[-halfW, -halfH], [halfW, -halfH], [halfW, halfH], [-halfW, halfH]].map(([x, y]) => project(x, y));
    if (corners.some((point) => !point)) return;
    const quad = corners.map(([x, y]) => [
      baseMatrix.a * x + baseMatrix.c * y + baseMatrix.e,
      baseMatrix.b * x + baseMatrix.d * y + baseMatrix.f,
    ]);
    applyDropShadow(ctx, track, transform, baseScale);
    if (layer.depthBlur > 0) ctx.filter = `blur(${layer.depthBlur * baseScale}px)`;
    drawWarpedImage(ctx, rendered.canvas, quad);
  }

  isCropPreviewLayer(track) {
    if (this.isHeadless) return false;
    const { selectedMaskId } = this.getState();
    return !!selectedMaskId && !!track.masks?.some(m => m.id === selectedMaskId);
  }

  paintLayer(frame, ctx, layer, transform, time, depth, sharedRender) {
    const { track, clip, asset } = layer;
    const localTime = time - (clip.start || 0);
    const deviceScale = getDevicePixelScale(ctx);
    if (!(deviceScale > 1e-6)) return;

    if (this.isCropPreviewLayer(track)) {
      ctx.save();
      ctx.globalAlpha *= CROP_PREVIEW_ALPHA;
      this.drawLayerContent(frame, ctx, layer, transform, time, localTime, deviceScale, depth);
      ctx.restore();
    }

    const isolate = asset?.type === 'composition' || layerNeedsIsolation(track, transform);
    if (!isolate) {
      applyMaskClip(ctx, track, transform);
      applyMaskCutout(ctx, track, transform);
      ctx.filter = buildLayerFilter(track, transform, deviceScale);
      applyDropShadow(ctx, track, transform, deviceScale);
      if (!this.drawLayerContent(frame, ctx, layer, transform, time, localTime, deviceScale, depth)) {
        this.drawPlaceholder(frame, ctx, layer);
      }
      return;
    }

    const rendered = this.getIsolatedRender(frame, layer, transform, time, depth, deviceScale, sharedRender);
    if (!rendered) {
      this.drawPlaceholder(frame, ctx, layer);
      return;
    }
    applyDropShadow(ctx, track, transform, deviceScale);
    ctx.drawImage(rendered.canvas, -rendered.fullW / 2, -rendered.fullH / 2, rendered.fullW, rendered.fullH);
  }

  renderIsolatedLayer(frame, layer, transform, time, depth, deviceScale) {
    const { track, clip, width: w, height: h } = layer;
    const localTime = time - (clip.start || 0);
    const pad = getLayerPadding(track, transform);
    const fullW = w + pad * 2;
    const fullH = h + pad * 2;
    const k = Math.min(
      deviceScale,
      MAX_LAYER_DIMENSION / Math.max(fullW, fullH),
      Math.sqrt(MAX_LAYER_AREA / Math.max(1, fullW * fullH))
    );
    const pw = Math.max(1, Math.ceil(fullW * k));
    const ph = Math.max(1, Math.ceil(fullH * k));
    const layerCanvas = this.getCachedCanvas(`${layer.key}:layer`, pw, ph);
    const layerCtx = resetContext(layerCanvas);
    layerCtx.setTransform(k, 0, 0, k, pw / 2, ph / 2);

    layerCtx.save();
    applyMaskClip(layerCtx, track, transform);
    applyMaskCutout(layerCtx, track, transform);
    const drawn = this.drawLayerContent(frame, layerCtx, layer, transform, time, localTime, k, depth);
    layerCtx.restore();
    if (!drawn) return null;

    const filter = buildLayerFilter(track, transform, k);
    if (filter !== 'none') {
      const copy = this.getScratchCanvas('layer-filter', pw, ph);
      const copyCtx = resetContext(copy);
      copyCtx.drawImage(layerCanvas, 0, 0);
      layerCtx.save();
      layerCtx.setTransform(1, 0, 0, 1, 0, 0);
      layerCtx.clearRect(0, 0, pw, ph);
      layerCtx.filter = filter;
      layerCtx.drawImage(copy, 0, 0);
      layerCtx.restore();
    }

    applyPostEffects(layerCtx, track, transform, {
      width: pw,
      height: ph,
      layerWidth: w,
      layerHeight: h,
      pxScale: k,
      time: localTime,
      cacheKey: layer.key,
      denoiseFrames: this.denoiseFrames,
      getScratchCanvas: this.getScratchCanvas,
      getReadbackCanvas: this.getReadbackCanvas,
      particleSources: layer.particleSources,
      particleCamera: layer.particleCamera,
    });

    return { canvas: layerCanvas, fullW, fullH };
  }

  drawLayerContent(frame, ctx, layer, transform, time, localTime, pxScale, depth) {
    const { track, clip, asset, mediaEl, width: w, height: h } = layer;

    if (asset?.type === 'video') {
      if (!isVideoFrameReady(mediaEl)) return false;
      ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
      return true;
    }
    if (asset?.type === 'image') {
      if (!isImageReady(mediaEl)) return false;
      ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
      return true;
    }
    if (asset?.type === 'model') {
      const model = getReadyModel(asset, frame.assets, this.handleAsyncContentReady);
      if (!model) return false;
      drawModel(ctx, { model, asset, track, transform, localTime, width: w, height: h, pxScale });
      return true;
    }
    if (asset?.type === 'composition') {
      ctx.beginPath();
      ctx.rect(-w / 2, -h / 2, w, h);
      ctx.clip();
      ctx.translate(-w / 2, -h / 2);
      const nestedTime = resolveClipSourceTime(track.transform, clip, time, track.reverse === true);
      this.drawComposition(frame, ctx, asset.id, Math.max(0, nestedTime), layer.key, depth + 1);
      return true;
    }
    if (clip.isSolid || track.type === 'solid') {
      ctx.fillStyle = clip.solidColor || track.color || '#ffffff';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      return true;
    }
    if (clip.isShape || track.type === 'shape') {
      drawShapeContent(ctx, track, clip);
      return true;
    }
    if (track.type === 'text') {
      drawTextContent(ctx, track, clip, transform, localTime, pxScale);
      return true;
    }
    if (!asset) {
      ctx.fillStyle = track.color || '#2D8CFF';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      return true;
    }
    return false;
  }

  drawPlaceholder(frame, ctx, layer) {
    const { asset, width: w, height: h } = layer;
    if (frame.exportMode || !asset || asset.type === 'audio' || asset.type === 'composition') return;
    ctx.save();
    ctx.filter = 'none';
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(80, 80, 80, 0.8)';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = '14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(`${asset.name} (Loading...)`, 0, 0);
    ctx.restore();
  }

  drawAdjustmentLayer(ctx, layer, transform, time) {
    const { track, comp, clip } = layer;
    if (!(track.effects || []).some((e) => !e.id.startsWith('audio-'))) return;

    const sourceCanvas = ctx.canvas;
    const width = sourceCanvas.width;
    const height = sourceCanvas.height;
    const adjusted = this.getCachedCanvas(`${layer.key}:adjust`, width, height);
    const adjustedCtx = resetContext(adjusted);
    adjustedCtx.setTransform(ctx.getTransform());
    applyLayerMatrix(adjustedCtx, comp, transform);
    const k = getDevicePixelScale(adjustedCtx);
    if (!(k > 1e-6)) return;

    adjustedCtx.save();
    adjustedCtx.setTransform(1, 0, 0, 1, 0, 0);
    adjustedCtx.filter = buildLayerFilter(track, transform, k);
    adjustedCtx.drawImage(sourceCanvas, 0, 0);
    adjustedCtx.restore();

    applyPostEffects(adjustedCtx, track, transform, {
      width,
      height,
      layerWidth: layer.width,
      layerHeight: layer.height,
      pxScale: k,
      time: time - (clip.start || 0),
      cacheKey: layer.key,
      denoiseFrames: this.denoiseFrames,
      getScratchCanvas: this.getScratchCanvas,
      getReadbackCanvas: this.getReadbackCanvas,
    });

    ctx.save();
    ctx.globalCompositeOperation = track.blendMode || 'source-over';
    ctx.globalAlpha = layerOpacity(transform);
    applyLayerMatrix(ctx, comp, transform);
    applyMaskClip(ctx, track, transform);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(adjusted, 0, 0);
    ctx.restore();
  }

  drawMotionBlurredLayer(frame, ctx, layer, transform, time, resolveTransform, depth) {
    const { track, comp } = layer;
    if (!track.motionBlur || comp.motionBlurEnabled === false) return false;
    if (!frame.isPlaying && !frame.exportMode) return false;

    const shutterAngle = comp.shutterAngle !== undefined ? comp.shutterAngle : 180;
    const blurDuration = (shutterAngle / 360) * (1 / (comp.fps || 30));
    if (!(blurDuration > 0) || time <= 0) return false;
    if (!hasTimeDrivenContent(track) && !isLayerMoving(resolveTransform, track.id, time, blurDuration)) return false;

    const samples = Math.max(2, Math.round(frame.exportMode
      ? (frame.exportShutterSamples || comp.exportShutterSamples || 24)
      : (comp.shutterSamples || 8)));
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;
    const baseMatrix = ctx.getTransform();
    const sampleCanvas = this.getCachedCanvas(`${layer.key}:mb-sample`, width, height);
    const accumCanvas = this.getCachedCanvas(`${layer.key}:mb-accum`, width, height);
    const accumCtx = resetContext(accumCanvas);
    accumCtx.globalCompositeOperation = 'lighter';
    accumCtx.globalAlpha = 1 / samples;
    const sharedRender = hasTimeDrivenContent(track) ? null : { transform, time, done: false, rendered: null };

    for (let s = 0; s < samples; s++) {
      const sampleTime = Math.max(0, time + ((s + 0.5) / samples - 0.5) * blurDuration);
      const sampleTransform = resolveTransform(track.id, sampleTime);
      const sampleCtx = resetContext(sampleCanvas);
      sampleCtx.setTransform(baseMatrix);
      sampleCtx.save();
      this.paintPlacedLayer(frame, sampleCtx, layer, sampleTransform, sampleTime, depth, sharedRender);
      sampleCtx.restore();
      accumCtx.drawImage(sampleCanvas, 0, 0);
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = track.blendMode || 'source-over';
    ctx.globalAlpha = layerOpacity(transform);
    ctx.drawImage(accumCanvas, 0, 0);
    ctx.restore();
    return true;
  }
}
