import { fractalNoise3 } from './noise.js';

function effectParam(transform, effect, id, fallback) {
  const value = Number(transform[`effect_${effect.instanceId}_${id}`]);
  return Number.isFinite(value) ? value : fallback;
}

function applyShake(transform, effect, time) {
  const amount = effectParam(transform, effect, 'amount', 30);
  const rotationAmount = effectParam(transform, effect, 'rotation', 3);
  const zoomAmount = effectParam(transform, effect, 'zoom', 0);
  const frequency = Math.max(0, effectParam(transform, effect, 'frequency', 8));
  const seed = Math.round(effectParam(transform, effect, 'seed', 1));
  if (frequency === 0 || (amount === 0 && rotationAmount === 0 && zoomAmount === 0)) return transform;

  const t = time * frequency;
  const position = transform.position ?? [0, 0];
  const scale = Array.isArray(transform.scale) ? transform.scale : [transform.scale ?? 100, transform.scale ?? 100];
  const zoom = 1 + (zoomAmount / 100) * fractalNoise3(t, 3.7, 0, seed + 3);
  return {
    ...transform,
    position: [
      position[0] + amount * fractalNoise3(t, 0.5, 0, seed),
      position[1] + amount * fractalNoise3(t, 1.5, 0, seed + 1),
    ],
    rotation: (transform.rotation ?? 0) + rotationAmount * fractalNoise3(t, 2.5, 0, seed + 2),
    scale: [scale[0] * zoom, scale[1] * zoom],
  };
}

export function applyProceduralMotion(track, transform, time) {
  const effects = track.effects || [];
  if (!effects.some((effect) => effect.id === 'shake')) return transform;
  return effects.reduce((current, effect) => (effect.id === 'shake' ? applyShake(current, effect, time) : current), transform);
}
