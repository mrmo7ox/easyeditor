import { getInterpolatedTransform } from '../utils/interpolation';
import { buildAudioEffectChain, updateAudioEffectChain, getAudioEffects, combineAudioStages } from '../utils/audioEffects';
import {
  resolveClipSourceTime,
  hasSoloTrack,
  isTrackAudible,
  getTrackVolumeFactor,
} from './trackTiming';

const SAMPLE_RATE = 48000;
const MAX_COMP_DEPTH = 10;
const BISECT_ITERATIONS = 24;
const MIN_PLAYBACK_RATE = 0.0001;

function findActiveIntervals(isActive, start, end, step) {
  const intervals = [];
  const count = Math.max(1, Math.ceil((end - start) / step - 1e-6));
  const refineEdge = (from, to, fromState) => {
    let lo = from;
    let hi = to;
    for (let i = 0; i < BISECT_ITERATIONS; i++) {
      const mid = (lo + hi) / 2;
      if (isActive(mid) === fromState) lo = mid;
      else hi = mid;
    }
    return hi;
  };

  let prevTime = start;
  let prevActive = isActive(start);
  let openAt = prevActive ? start : null;

  for (let i = 1; i <= count; i++) {
    const t = Math.min(end, start + i * step);
    const active = i < count ? isActive(t) : false;
    if (active !== prevActive) {
      const reachesEnd = i === count && isActive(Math.max(prevTime, end - 1e-6));
      const edge = reachesEnd ? end : refineEdge(prevTime, t, prevActive);
      if (active) openAt = edge;
      else if (openAt !== null) {
        intervals.push([openAt, edge]);
        openAt = null;
      }
    }
    prevActive = active;
    prevTime = t;
  }
  return intervals.filter(([a, b]) => b - a > 1e-4);
}

function reverseAudioBuffer(ctx, buffer) {
  const reversed = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const source = buffer.getChannelData(c);
    const target = reversed.getChannelData(c);
    for (let i = 0, j = source.length - 1; i < source.length; i++, j--) target[i] = source[j];
  }
  return reversed;
}

function collectAudioLeaves(assets, rootCompId, workArea, step) {
  const leaves = [];
  const visit = (compId, toLocal, window, gainAt, audioStages, depth) => {
    if (depth > MAX_COMP_DEPTH) return;
    const comp = assets.find((a) => a.id === compId && a.type === 'composition');
    if (!comp) return;
    const tracks = comp.tracks || [];
    const soloActive = hasSoloTrack(tracks);

    tracks.forEach((track) => {
      if (!isTrackAudible(track, soloActive)) return;
      (track.clips || []).forEach((clip) => {
        const asset = clip.assetId ? assets.find((a) => a.id === clip.assetId) : null;
        if (!asset) return;
        const isComposition = asset.type === 'composition';
        if (!isComposition && !((asset.type === 'audio' || asset.type === 'video') && asset.url)) return;

        const clipStart = clip.start || 0;
        const clipEnd = clipStart + (clip.duration || 0);
        const isActive = (t) => {
          const local = toLocal(t);
          return local >= clipStart && local < clipEnd;
        };
        const sourceAt = (t) => resolveClipSourceTime(track.transform, clip, toLocal(t), track.reverse === true);
        const layerGainAt = (t) => gainAt(t) * getTrackVolumeFactor(track, toLocal(t));
        const layerStages = [{ effects: getAudioEffects(track), track, toLocal }, ...audioStages].filter((stage) => stage.effects.length > 0);

        findActiveIntervals(isActive, window[0], window[1], step).forEach((interval) => {
          if (isComposition) {
            visit(asset.id, (t) => Math.max(0, sourceAt(t)), interval, layerGainAt, layerStages, depth + 1);
          } else {
            leaves.push({ asset, track, interval, sourceAt, gainAt: layerGainAt, audioStages: layerStages });
          }
        });
      });
    });
  };
  visit(rootCompId, (t) => t, workArea, () => 1, [], 0);
  return leaves;
}

function scheduleLeaf(ctx, leaf, buffers, workStart, step) {
  const { buffer, reversed: reversedBuffer } = buffers;
  const [start, end] = leaf.interval;
  const probe = Math.min(end, start + step);
  const s0 = leaf.sourceAt(start);
  const isReversed = leaf.sourceAt(probe) < s0;
  const offset = Math.max(0, isReversed ? buffer.duration - s0 : s0);
  if (offset >= buffer.duration) return false;

  const source = ctx.createBufferSource();
  source.buffer = isReversed ? reversedBuffer() : buffer;
  const gain = ctx.createGain();
  source.connect(gain);

  let lastNode = gain;
  const effectsAt = (t) => combineAudioStages(leaf.audioStages.map((stage) => ({
    effects: stage.effects,
    transform: getInterpolatedTransform(stage.track.transform, stage.toLocal(t)),
  })));
  const { effects: audioEffects } = effectsAt(start);
  const chainNodes = audioEffects.length > 0 ? buildAudioEffectChain(ctx, audioEffects) : null;
  if (chainNodes) {
    gain.connect(chainNodes.input);
    lastNode = chainNodes.output;
  }
  lastNode.connect(ctx.destination);

  let lastRate = null;
  let lastGain = null;
  for (let t = start; t < end; t += step) {
    const next = Math.min(end, t + step);
    const at = t - workStart;
    const span = next - t;
    const rate = span > 1e-6 ? Math.abs(leaf.sourceAt(next) - leaf.sourceAt(t)) / span : lastRate ?? 1;
    const clampedRate = Math.max(MIN_PLAYBACK_RATE, rate);
    if (lastRate === null || Math.abs(clampedRate - lastRate) > 1e-6) {
      source.playbackRate.setValueAtTime(clampedRate, at);
      lastRate = clampedRate;
    }
    const gainValue = leaf.gainAt(t);
    if (lastGain === null) gain.gain.setValueAtTime(gainValue, at);
    else if (Math.abs(gainValue - lastGain) > 1e-6) gain.gain.linearRampToValueAtTime(gainValue, at);
    lastGain = gainValue;
    if (chainNodes) {
      const { effects, transform } = effectsAt(t);
      updateAudioEffectChain(ctx, chainNodes, effects, transform, true, at);
    }
  }

  source.start(start - workStart, offset);
  source.stop(end - workStart);
  return true;
}

export async function renderOfflineAudioMix({ assets, rootCompId, workArea, fps, sampleRate = SAMPLE_RATE }) {
  const OfflineContextClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineContextClass) return null;

  const workStart = workArea[0];
  const workDuration = Math.max(0.1, workArea[1] - workArea[0]);
  const step = 1 / (fps || 30);
  const ctx = new OfflineContextClass(2, Math.ceil(workDuration * sampleRate), sampleRate);
  const leaves = collectAudioLeaves(assets, rootCompId, [workStart, workStart + workDuration], step);
  if (leaves.length === 0) return null;

  const decodeCache = new Map();
  const decode = (url) => {
    if (!decodeCache.has(url)) {
      decodeCache.set(url, fetch(url)
        .then((res) => res.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => {
          let reversed = null;
          return { buffer, reversed: () => (reversed ??= reverseAudioBuffer(ctx, buffer)) };
        })
        .catch((e) => {
          console.warn('[offlineAudioMix] Could not decode audio for', url, e);
          return null;
        }));
    }
    return decodeCache.get(url);
  };

  let scheduled = 0;
  for (const leaf of leaves) {
    const buffers = await decode(leaf.asset.url);
    if (!buffers || buffers.buffer.numberOfChannels === 0) continue;
    if (scheduleLeaf(ctx, leaf, buffers, workStart, step)) scheduled++;
  }
  if (scheduled === 0) return null;
  return ctx.startRendering();
}
