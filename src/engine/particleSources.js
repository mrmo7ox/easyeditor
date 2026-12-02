import { getInterpolatedValue } from '../utils/interpolation.js';

export const PARTICLE_SOURCES_CONTROL_ID = 'sources';

const NON_SOURCE_LAYER_TYPES = new Set(['camera', 'null', 'audio', 'adjustment']);

export function parseLayerIds(value) {
  if (typeof value !== 'string') return [];
  return [...new Set(value.split(',').map((id) => id.trim()).filter(Boolean))];
}

export function formatLayerIds(ids) {
  return [...new Set(ids.filter(Boolean))].join(',');
}

export function isParticleSourceCandidate(track) {
  return !!track && !NON_SOURCE_LAYER_TYPES.has(track.type);
}

export function trackUsesParticleCamera(track, time) {
  return (track?.effects || []).some((effect) =>
    effect.id === 'particles' && Number(getInterpolatedValue(track.transform?.[`effect_${effect.instanceId}_useCamera`], time)) > 0
  );
}

export function collectParticleSourceIds(tracks, time) {
  const ids = new Set();
  (tracks || []).forEach((track) => {
    (track.effects || []).forEach((effect) => {
      if (effect.id !== 'particles') return;
      const property = track.transform?.[`effect_${effect.instanceId}_${PARTICLE_SOURCES_CONTROL_ID}`];
      parseLayerIds(getInterpolatedValue(property, time)).forEach((id) => {
        if (id !== track.id) ids.add(id);
      });
    });
  });
  return ids;
}
