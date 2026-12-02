import { LAYER_EFFECTS } from '../../src/effects/layer-effects.js'
import { TEXT_EFFECTS } from '../../src/text-effects/index.js'
import { LAYER_TYPES } from '../../src/layers/LayerTypes.js'
import { MODEL_PROPERTIES as MODEL_PROPERTY_DEFINITIONS } from '../../src/models/modelOptions.js'

const layerEffectIds = new Set(LAYER_EFFECTS.map(effect => effect.id))

const describeControl = (control) => {
  const described = { id: control.id, label: control.label, type: control.type, default: control.default }
  if (control.min !== undefined) described.min = control.min
  if (control.max !== undefined) described.max = control.max
  if (Array.isArray(control.options)) described.options = control.options
  if (control.type === 'layers') described.format = 'Comma-separated layer ids of other visual layers in the same composition'
  return described
}

const describeEffect = (effect) => ({
  id: effect.id,
  name: effect.name,
  category: effect.category,
  audio: effect.id.startsWith('audio-'),
  controls: (effect.controls || []).map(describeControl)
})

export const listLayerEffects = () => LAYER_EFFECTS.map(describeEffect)

export const listTextAnimations = () => Object.values(TEXT_EFFECTS)
  .filter(effect => !layerEffectIds.has(effect.id))
  .map(describeEffect)

export function findEffectDefinition(effectId) {
  return TEXT_EFFECTS[effectId] || null
}

export { isTextAnimation } from '../../src/effects/effectCompatibility.js'

export const BASE_PROPERTIES = {
  anchorPoint: { kind: 'vector2', description: 'Point the layer rotates and scales around, in layer pixels relative to the layer center [x, y] ([0, 0] is the center). Changing it with set_property moves the layer; use set_anchor_point to keep it in place.' },
  position: { kind: 'vector2', description: 'Layer position in composition pixels [x, y]' },
  scale: { kind: 'vector2', description: 'Scale in percent [x, y]' },
  rotation: { kind: 'number', description: 'Rotation in degrees' },
  opacity: { kind: 'number', description: 'Opacity 0-100' },
  positionZ: { kind: 'number', description: '3D layers only: depth in pixels, positive is farther from the viewer' },
  rotationX: { kind: 'number', description: '3D layers only: X rotation in degrees' },
  rotationY: { kind: 'number', description: '3D layers only: Y rotation in degrees' }
}

export const MEDIA_PROPERTIES = {
  volume: { kind: 'number', description: 'Volume in percent (100 = original)' },
  speed: { kind: 'number', description: 'Playback speed in percent (100 = normal)' }
}

export const TEXT_PROPERTIES = {
  fontSize: { kind: 'number', description: 'Font size in pixels' },
  tracking: { kind: 'number', description: 'Letter spacing' },
  lineHeight: { kind: 'number', description: 'Line height multiplier' },
  strokeWidth: { kind: 'number', description: 'Text stroke width' },
  textSkew: { kind: 'number', description: 'Skew in degrees' },
  textSkewAxis: { kind: 'number', description: 'Skew axis in degrees' },
  textBlur: { kind: 'number', description: 'Blur in pixels' },
  rangeStart: { kind: 'number', description: 'Range selector start 0-100' },
  rangeEnd: { kind: 'number', description: 'Range selector end 0-100' },
  rangeOffset: { kind: 'number', description: 'Range selector offset' },
  rangeSmoothness: { kind: 'number', description: 'Range selector smoothness 0-100' },
  charOffsetX: { kind: 'number', description: 'Per-character X offset inside the range' },
  charOffsetY: { kind: 'number', description: 'Per-character Y offset inside the range' },
  charScale: { kind: 'number', description: 'Per-character uniform scale (1 = 100%)' },
  charScaleX: { kind: 'number', description: 'Per-character X scale' },
  charScaleY: { kind: 'number', description: 'Per-character Y scale' },
  charRotation: { kind: 'number', description: 'Per-character rotation in degrees' },
  charOpacity: { kind: 'number', description: 'Per-character opacity 0-100' }
}

export const CAMERA_PROPERTIES = {
  fov: { kind: 'number', description: 'Field of view in degrees' },
  zoom: { kind: 'number', description: 'Camera zoom in percent' },
  positionZ: { kind: 'number', description: 'Camera dolly in pixels: positive moves the camera toward 3D layers' },
  rotationX: { kind: 'number', description: 'Camera tilt in degrees (affects 3D layers)' },
  rotationY: { kind: 'number', description: 'Camera pan in degrees (affects 3D layers)' },
  depthOfField: { kind: 'number', description: 'Depth of field switch: 1 blurs 3D layers and camera particles away from the focus distance, 0 turns it off (default 0)' },
  focusDistance: { kind: 'number', description: 'Distance in pixels from the camera that stays sharp. The default is the distance to the comp plane, so 3D layers at positionZ 0 are in focus' },
  aperture: { kind: 'number', description: 'Depth of field strength: the blur in pixels reached far from the focus distance (default 25)' }
}

export const MODEL_PROPERTIES = Object.fromEntries(MODEL_PROPERTY_DEFINITIONS.map(({ key, description, default: value }) => [
  key, { kind: 'number', description: `3D model layers only: ${description} (default ${value})` }
]))

export function propertiesForLayerType(type) {
  if (type === LAYER_TYPES.AUDIO) return { volume: MEDIA_PROPERTIES.volume, speed: MEDIA_PROPERTIES.speed }
  if (type === LAYER_TYPES.VIDEO) return { ...BASE_PROPERTIES, ...MEDIA_PROPERTIES }
  if (type === LAYER_TYPES.TEXT) return { ...BASE_PROPERTIES, ...TEXT_PROPERTIES }
  if (type === LAYER_TYPES.CAMERA) return { ...BASE_PROPERTIES, ...CAMERA_PROPERTIES }
  if (type === LAYER_TYPES.MODEL) return { ...BASE_PROPERTIES, ...MODEL_PROPERTIES }
  return { ...BASE_PROPERTIES }
}

export const LAYER_TYPE_DESCRIPTIONS = [
  { type: LAYER_TYPES.VIDEO, howToAdd: 'import_media then add_media_layer' },
  { type: LAYER_TYPES.IMAGE, howToAdd: 'import_media then add_media_layer' },
  { type: LAYER_TYPES.AUDIO, howToAdd: 'import_media then add_media_layer' },
  { type: LAYER_TYPES.COMPOSITION, howToAdd: 'add_media_layer with a composition id (precomp / nesting)' },
  { type: LAYER_TYPES.TEXT, howToAdd: 'add_text_layer' },
  { type: LAYER_TYPES.SOLID, howToAdd: 'add_solid_layer' },
  { type: LAYER_TYPES.SHAPE, howToAdd: 'add_shape_layer' },
  { type: LAYER_TYPES.NULL, howToAdd: 'add_null_layer (invisible parent for other layers)' },
  { type: LAYER_TYPES.ADJUSTMENT, howToAdd: 'add_adjustment_layer (its effects apply to all layers below it)' },
  { type: LAYER_TYPES.CAMERA, howToAdd: 'add_camera_layer' },
  { type: LAYER_TYPES.MODEL, howToAdd: 'import_model (a .obj file with its .mtl and textures) then add_model_layer. Turn it with modelRotationX/Y/Z or modelSpin, light it with lightAzimuth/lightElevation, and pick a material (chrome, gold, ...) with update_layer model options' }
]
