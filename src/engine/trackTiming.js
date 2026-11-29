import { getInterpolatedValue } from '../utils/interpolation';

const MIN_SPEED_FACTOR = 0.01;

function toSpeedFactor(speedPct) {
  return Math.max(MIN_SPEED_FACTOR, (speedPct ?? 100) || 100) / 100;
}

function getStaticSpeedPct(speedProp) {
  if (typeof speedProp === 'number') return speedProp;
  if (speedProp?.keyframes?.length === 1) return speedProp.keyframes[0].value;
  return speedProp?.value ?? 100;
}

function integrateSpeed(transform, clipStart, elapsed) {
  if (elapsed <= 0) return 0;
  const speedProp = transform?.speed;
  const hasKeyframes = Array.isArray(speedProp?.keyframes) && speedProp.keyframes.length > 1;
  if (!hasKeyframes) return elapsed * toSpeedFactor(getStaticSpeedPct(speedProp));

  const steps = Math.min(240, Math.max(20, Math.round(elapsed / 0.05)));
  const dt = elapsed / steps;
  let consumed = 0;
  for (let i = 0; i < steps; i++) {
    const sampleTime = clipStart + (i + 0.5) * dt;
    consumed += toSpeedFactor(getInterpolatedValue(speedProp, sampleTime, transform, 'speed')) * dt;
  }
  return consumed;
}

export function resolveClipSourceTime(transform, clip, compTime, reverse) {
  const clipStart = clip?.start || 0;
  const clipDuration = Math.max(0, clip?.duration || 0);
  const sourceOffset = clip?.sourceOffset || 0;
  const elapsed = Math.min(clipDuration, Math.max(0, compTime - clipStart));
  const consumed = integrateSpeed(transform, clipStart, elapsed);
  if (!reverse) return sourceOffset + consumed;
  const sourceOutPoint = sourceOffset + integrateSpeed(transform, clipStart, clipDuration);
  return sourceOutPoint - consumed;
}

export function findActiveClip(track, time) {
  return track.clips?.find((c) => time >= c.start && time < c.start + c.duration) || null;
}

export function hasSoloTrack(tracks) {
  return (tracks || []).some((t) => t.solo === true);
}

export function isTrackVisible(track, soloActive) {
  return track.visible !== false && (!soloActive || track.solo === true);
}

export function isTrackAudible(track, soloActive) {
  return track.audioEnabled !== false && (!soloActive || track.solo === true);
}

export function isCameraTrack(track) {
  return track.type === 'camera' || !!track.clips?.some((c) => c.isCamera);
}

export function getMediaInstanceKey(compPath, track, clip) {
  return `${compPath}/${track.id}/${clip.id}`;
}

export function getTrackVolumeFactor(track, time) {
  const volume = getInterpolatedValue(track.transform?.volume, time, track.transform, 'volume');
  return Math.max(0, Math.min(100, volume ?? 100)) / 100;
}
