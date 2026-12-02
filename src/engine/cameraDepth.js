import { getFocalLength, projectPoint } from './layer3d.js';

export const DEFAULT_APERTURE = 25;
const MAX_DEPTH_BLUR = 100;
const MIN_VISIBLE_BLUR = 0.3;

export const CAMERA_DEPTH_PROPERTIES = [
  { key: 'depthOfField', label: 'Depth of Field', unit: '', control: { type: 'checkbox' } },
  { key: 'focusDistance', label: 'Focus Distance', unit: 'px' },
  { key: 'aperture', label: 'Aperture (Blur)', unit: 'px' },
];

export function getCameraDepthDefaults(comp, fov) {
  return {
    depthOfField: 0,
    focusDistance: Math.round(getFocalLength(comp || {}, { fov })),
    aperture: DEFAULT_APERTURE,
  };
}

export function withCameraDepthProperties(transform = {}, comp) {
  const next = { ...transform };
  Object.entries(getCameraDepthDefaults(comp, transform.fov?.value)).forEach(([key, value]) => {
    if (next[key] === undefined) next[key] = { value, keyframes: [] };
  });
  return next;
}

export function createDepthOfField(cameraTransform, focal) {
  if (!cameraTransform || !(Number(cameraTransform.depthOfField) > 0)) return null;
  const aperture = Math.max(0, Number(cameraTransform.aperture ?? DEFAULT_APERTURE) || 0);
  if (aperture <= 0) return null;
  const focusDistance = Number(cameraTransform.focusDistance);
  const focus = focusDistance > 0 ? focusDistance : focal;
  return {
    blurAt(depth) {
      if (!(depth > 0)) return 0;
      const blur = Math.min(MAX_DEPTH_BLUR, (aperture * Math.abs(depth - focus)) / depth);
      return blur >= MIN_VISIBLE_BLUR ? blur : 0;
    },
  };
}

export function getLayerDepthBlur(depthOfField, transform, comp, focal, camera) {
  if (!depthOfField) return 0;
  const cx = (comp.width || 1920) / 2;
  const cy = (comp.height || 1080) / 2;
  const point = [(transform.position?.[0] ?? cx) - cx, (transform.position?.[1] ?? cy) - cy, Number(transform.positionZ) || 0];
  const projected = projectPoint(point, camera, focal);
  return projected ? depthOfField.blurAt(projected.depth) : 0;
}
