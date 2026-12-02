import { LAYER_TYPES } from '../../src/layers/LayerTypes.js'
import { createTextLayer } from '../../src/layers/TextLayer.js'
import { createSolidLayer } from '../../src/layers/SolidLayer.js'
import { createShapeLayer } from '../../src/layers/ShapeLayer.js'
import { createNullLayer } from '../../src/layers/NullLayer.js'
import { createAdjustmentLayer } from '../../src/layers/AdjustmentLayer.js'
import { createCameraLayer } from '../../src/layers/CameraLayer.js'
import { createMediaLayer } from '../../src/layers/MediaLayer.js'
import { attachMask, detachMask, ensureMaskProperties, getMaskPropKey, getMaskProperties } from '../../src/hooks/maskProperties.js'
import { getInterpolatedValue } from '../../src/utils/interpolation.js'
import { generateId } from '../../src/utils.js'
import { ANCHOR_PRESETS, getPresetAnchor, moveAnchorPoint } from '../../src/hooks/anchorPoint.js'
import { getLayerVisibleBounds } from '../../src/hooks/layerBounds.js'
import { withThreeDProperties } from '../../src/engine/layer3d.js'
import { isParticleSourceCandidate, parseLayerIds } from '../../src/engine/particleSources.js'
import { createCompositionAsset } from '../../src/layers/CompositionAsset.js'
import { normalizeModelOptions } from '../../src/models/modelOptions.js'
import {
  applyEffectClipboard,
  applyPropertyValueAtTime,
  buildEffectClipboard,
  clearOrphanedParents,
  cloneTrackWithNewIds,
  compositionContains,
  createEffectInstance,
  isPlainObject,
  prepareLayersForPaste,
  resetTrackEffects,
  resetTrackTransform,
  removeAssetReferences,
  seedEffectProperties,
  toPropertyObject
} from '../../src/store/projectData.js'
import { findEffectDefinition, propertiesForLayerType } from './catalog.js'
import { effectFitsLayer, isTextAnimation } from '../../src/effects/effectCompatibility.js'
import { getEffectControls } from '../../src/effects/effectControls.js'
import { invalid, notFound } from './errors.js'

const KEYFRAME_TIME_TOLERANCE = 0.01
const TEXT_TRANSFORM_SYNCED_OPTIONS = ['fontSize', 'tracking', 'lineHeight', 'strokeWidth']
const MEDIA_LAYER_TYPES = new Set([LAYER_TYPES.VIDEO, LAYER_TYPES.IMAGE, LAYER_TYPES.AUDIO, LAYER_TYPES.COMPOSITION, LAYER_TYPES.MODEL])

const clone = (value) => structuredClone(value)

const roundTime = (time) => Math.round(time * 1e6) / 1e6

export function getComposition(data, compId) {
  const id = compId ?? data.activeCompositionId
  if (!id) throw invalid('No compositionId given and the project has no active composition. Create one with create_composition.')
  const comp = data.assets.find(asset => asset.id === id && asset.type === 'composition')
  if (!comp) throw notFound('Composition', id)
  if (!Array.isArray(comp.tracks)) comp.tracks = []
  return comp
}

export function getLayer(comp, layerId) {
  const track = comp.tracks.find(t => t.id === layerId)
  if (!track) throw notFound('Layer', layerId)
  if (!isPlainObject(track.transform)) track.transform = {}
  return track
}

export function getAsset(data, assetId) {
  const asset = data.assets.find(a => a.id === assetId)
  if (!asset) throw notFound('Asset', assetId)
  return asset
}

function getPrimaryClip(track, clipId) {
  const clips = Array.isArray(track.clips) ? track.clips : []
  const clip = clipId ? clips.find(c => c.id === clipId) : clips[0]
  if (!clip) throw notFound('Clip', clipId || `(first clip of layer ${track.id})`)
  return clip
}

export function createComposition(data, input) {
  const comp = createCompositionAsset(input)
  data.assets.push(comp)
  if (input.makeActive !== false || !data.activeCompositionId) {
    data.openCompositions = [...data.openCompositions.filter(id => id !== comp.id), comp.id]
    data.activeCompositionId = comp.id
    data.workArea = [...comp.workArea]
  }
  return comp
}

export function updateComposition(data, comp, input) {
  ['name', 'width', 'height', 'fps', 'bgColor', 'motionBlurEnabled'].forEach(key => {
    if (input[key] !== undefined) comp[key] = input[key]
  })
  if (input.duration !== undefined) comp.duration = input.duration
  if (input.workArea !== undefined) {
    const [start, end] = input.workArea
    if (!(end > start)) throw invalid('workArea end must be greater than its start')
    comp.workArea = [start, end]
  }
  const [workStart, workEnd] = Array.isArray(comp.workArea) ? comp.workArea : [0, comp.duration]
  const clampedEnd = Math.min(workEnd, comp.duration)
  comp.workArea = [Math.min(workStart, Math.max(0, clampedEnd - 0.1)), clampedEnd]
  if (data.activeCompositionId === comp.id) data.workArea = [...comp.workArea]
  return comp
}

export function deleteComposition(data, compId) {
  getComposition(data, compId)
  data.assets = data.assets.filter(a => a.id !== compId).map(a => removeAssetReferences(a, compId))
  data.openCompositions = data.openCompositions.filter(id => id !== compId)
  if (data.activeCompositionId === compId) {
    const fallback = data.openCompositions[data.openCompositions.length - 1] || data.assets.find(a => a.type === 'composition')?.id || null
    data.activeCompositionId = fallback
    const fallbackComp = fallback ? data.assets.find(a => a.id === fallback) : null
    if (fallbackComp?.workArea) data.workArea = [...fallbackComp.workArea]
  }
}

export function setActiveComposition(data, compId) {
  const comp = getComposition(data, compId)
  data.activeCompositionId = comp.id
  if (!data.openCompositions.includes(comp.id)) data.openCompositions.push(comp.id)
  data.workArea = Array.isArray(comp.workArea) ? [...comp.workArea] : [0, comp.duration]
  return comp
}

export function addMarker(comp, { time, label }) {
  const markers = Array.isArray(comp.markers) ? comp.markers : []
  const marker = { id: generateId('m'), time: Math.max(0, time), label: label || `Marker ${markers.length + 1}` }
  comp.markers = [...markers, marker].sort((a, b) => a.time - b.time)
  return marker
}

export function deleteAsset(data, assetId) {
  const asset = getAsset(data, assetId)
  if (asset.type === 'composition') return deleteComposition(data, assetId)
  data.assets = data.assets.filter(a => a.id !== assetId).map(a => removeAssetReferences(a, assetId))
}

function insertLayer(comp, track, index) {
  const position = Number.isInteger(index) ? Math.min(Math.max(0, index), comp.tracks.length) : 0
  comp.tracks.splice(position, 0, track)
  return track
}

function assertValueKind(existing, value, key) {
  if (existing === undefined || existing === null) return
  const existingIsVector = Array.isArray(existing)
  const valueIsVector = Array.isArray(value)
  if (existingIsVector !== valueIsVector) {
    throw invalid(`${key} expects ${existingIsVector ? `an array of ${existing.length} numbers` : 'a single value'}`)
  }
  if (existingIsVector && value.length !== existing.length) throw invalid(`${key} expects ${existing.length} numbers`)
  if (!existingIsVector && typeof existing !== typeof value) throw invalid(`${key} expects a ${typeof existing}`)
}

function propertyDefault(track, key) {
  const known = propertiesForLayerType(track.type)[key]
  if (!known) return undefined
  return known.kind === 'vector2' ? [0, 0] : 0
}

function resolveProperty(track, key) {
  if (isPlainObject(track.transform[key])) return track.transform[key]
  if (typeof track.transform[key] === 'number' || Array.isArray(track.transform[key])) return toPropertyObject(track.transform[key])
  const fallback = propertyDefault(track, key)
  if (fallback === undefined) {
    const available = Object.keys(track.transform).join(', ')
    throw invalid(`Layer ${track.id} has no property "${key}". Available properties: ${available}`)
  }
  return { value: fallback, keyframes: [] }
}

function syncTextOptionFromProperty(track, key) {
  if (!track.textOptions || !TEXT_TRANSFORM_SYNCED_OPTIONS.includes(key)) return
  const prop = track.transform[key]
  track.textOptions[key] = prop.keyframes.length > 0 ? prop.keyframes[0].value : prop.value
}

export function setPropertyValue(track, key, value, time) {
  const prop = resolveProperty(track, key)
  assertValueKind(prop.value, value, key)
  if (time === undefined && prop.keyframes.length > 0) {
    throw invalid(`${key} is animated. Pass "time" to change the keyframe at that time, or call clear_keyframes first.`)
  }
  track.transform[key] = time === undefined ? { ...prop, value: clone(value) } : applyPropertyValueAtTime(prop, clone(value), time)
  syncTextOptionFromProperty(track, key)
  return track.transform[key]
}

function buildKeyframe(keyframe) {
  const built = { id: generateId('k'), time: roundTime(keyframe.time), value: clone(keyframe.value), easing: keyframe.easing || 'linear' }
  if (keyframe.easing === 'bezier') {
    built.handleIn = clone(keyframe.handleIn || { x: 0.42, y: 0 })
    built.handleOut = clone(keyframe.handleOut || { x: 0.58, y: 1 })
  }
  return built
}

export function setKeyframes(track, key, keyframes, mode = 'merge') {
  const prop = resolveProperty(track, key)
  keyframes.forEach(keyframe => assertValueKind(prop.value, keyframe.value, key))
  const incoming = keyframes.map(buildKeyframe)
  const kept = mode === 'replace'
    ? []
    : prop.keyframes.filter(existing => !incoming.some(k => Math.abs(k.time - existing.time) < KEYFRAME_TIME_TOLERANCE))
  const merged = [...kept, ...incoming].sort((a, b) => a.time - b.time)
  track.transform[key] = { ...prop, value: merged.length > 0 ? clone(merged[0].value) : prop.value, keyframes: merged }
  syncTextOptionFromProperty(track, key)
  return track.transform[key]
}

export function clearKeyframes(track, key, holdTime) {
  const prop = resolveProperty(track, key)
  const value = prop.keyframes.length > 0 ? getInterpolatedValue(prop, holdTime ?? prop.keyframes[0].time, track.transform, key) : prop.value
  track.transform[key] = { ...prop, value: clone(value), keyframes: [] }
  syncTextOptionFromProperty(track, key)
  return track.transform[key]
}

function applyLayerTiming(track, comp, input) {
  if (input.start === undefined && input.duration === undefined && input.sourceOffset === undefined) return
  const clip = getPrimaryClip(track, input.clipId)
  if (input.start !== undefined) clip.start = input.start
  if (input.duration !== undefined) clip.duration = input.duration
  if (input.sourceOffset !== undefined) clip.sourceOffset = input.sourceOffset
  if (clip.start >= comp.duration) throw invalid(`Layer start ${clip.start}s is beyond the composition duration (${comp.duration}s)`)
}

function applyStaticTransform(track, input) {
  ['position', 'scale', 'rotation', 'opacity', 'volume', 'positionZ', 'rotationX', 'rotationY'].forEach(key => {
    if (input[key] !== undefined) setPropertyValue(track, key, input[key])
  })
}

function assertParentAllowed(comp, track, parentId) {
  if (parentId === null) return
  if (parentId === track.id) throw invalid('A layer cannot be its own parent')
  let cursor = getLayer(comp, parentId)
  const seen = new Set([track.id])
  while (cursor) {
    if (seen.has(cursor.id)) throw invalid('That parent would create a parenting cycle')
    seen.add(cursor.id)
    cursor = cursor.parentId ? comp.tracks.find(t => t.id === cursor.parentId) : null
  }
}

function applyTextOptions(track, options) {
  if (!options) return
  if (!track.textOptions) throw invalid(`Layer ${track.id} is not a text layer`)
  Object.entries(options).forEach(([key, value]) => {
    track.textOptions[key] = value
    if (TEXT_TRANSFORM_SYNCED_OPTIONS.includes(key)) setPropertyValue(track, key, value)
  })
  if (typeof options.text === 'string') track.name = options.text.trim().substring(0, 20) || track.name
}

function applyLayerAttributes(comp, track, input) {
  ['name', 'visible', 'locked', 'solo', 'motionBlur', 'blendMode', 'audioEnabled'].forEach(key => {
    if (input[key] !== undefined) track[key] = input[key]
  })
  if (input.threeD !== undefined) {
    track.threeD = input.threeD
    if (input.threeD) track.transform = withThreeDProperties(track.transform)
  }
  if (input.parentId !== undefined) {
    assertParentAllowed(comp, track, input.parentId)
    track.parentId = input.parentId
  }
  applyLayerTiming(track, comp, input)
  applyStaticTransform(track, input)
  applyTextOptions(track, input.textOptions)
  if (input.model) {
    if (track.type !== LAYER_TYPES.MODEL) throw invalid(`Layer ${track.id} is not a 3D model layer`)
    track.modelOptions = normalizeModelOptions({ ...track.modelOptions, ...input.model })
  }
  if (input.solid) {
    const clip = getPrimaryClip(track)
    if (!clip.isSolid) throw invalid(`Layer ${track.id} is not a solid layer`)
    if (input.solid.color !== undefined) clip.solidColor = input.solid.color
    if (input.solid.width !== undefined) clip.solidWidth = input.solid.width
    if (input.solid.height !== undefined) clip.solidHeight = input.solid.height
  }
  if (input.shape) {
    const clip = getPrimaryClip(track)
    if (!clip.isShape) throw invalid(`Layer ${track.id} is not a shape layer`)
    if (input.shape.paths !== undefined) clip.paths = input.shape.paths.map(normalizeShapePath)
    if (input.shape.fill !== undefined) clip.fill = input.shape.fill
    if (input.shape.stroke !== undefined) clip.stroke = input.shape.stroke
    if (input.shape.strokeWidth !== undefined) clip.strokeWidth = input.shape.strokeWidth
  }
}

function finishNewLayer(comp, track, input) {
  applyLayerAttributes(comp, track, input)
  return insertLayer(comp, track, input.index)
}

export function addTextLayer(comp, input) {
  const { text, textOptions, ...rest } = input
  const track = createTextLayer(comp, text, textOptions || {})
  return finishNewLayer(comp, track, { ...rest, textOptions })
}

export function addSolidLayer(comp, input) {
  const track = createSolidLayer(comp, input.name || 'Solid', input.color, input.width ?? comp.width, input.height ?? comp.height)
  return finishNewLayer(comp, track, { ...input, name: undefined })
}

function normalizeShapePath(path) {
  const id = path.id || generateId('shape_')
  if (path.type === 'rect') return { id, type: 'rect', x: path.x ?? 0, y: path.y ?? 0, width: path.width ?? 200, height: path.height ?? 200, roundness: path.roundness ?? 0 }
  if (path.type === 'ellipse') return { id, type: 'ellipse', x: path.x ?? 0, y: path.y ?? 0, rx: path.rx ?? 100, ry: path.ry ?? path.rx ?? 100 }
  return { id, type: 'path', points: clone(path.points || []), closed: path.closed !== false }
}

export function addShapeLayer(comp, input) {
  const track = createShapeLayer(comp, input.name || 'Shape Layer', (input.paths || []).map(normalizeShapePath), input.fill, input.stroke ?? null, input.strokeWidth ?? 0)
  return finishNewLayer(comp, track, { ...input, name: undefined })
}

export function addHelperLayer(comp, type, input) {
  const factories = {
    [LAYER_TYPES.NULL]: createNullLayer,
    [LAYER_TYPES.ADJUSTMENT]: createAdjustmentLayer,
    [LAYER_TYPES.CAMERA]: createCameraLayer
  }
  const track = factories[type](comp)
  return finishNewLayer(comp, track, input)
}

export function addMediaLayer(data, comp, input) {
  const asset = getAsset(data, input.assetId)
  if (!MEDIA_LAYER_TYPES.has(asset.type)) throw invalid(`Asset ${asset.id} (${asset.type}) cannot be placed as a layer`)
  if (asset.type === 'composition' && compositionContains(data.assets, asset.id, comp.id)) {
    throw invalid('Nesting that composition here would create a cycle')
  }
  const { start, ...rest } = input
  const track = createMediaLayer(comp, asset, start ?? 0)
  const clip = track.clips[0]
  if (clip.start >= comp.duration) throw invalid(`Layer start ${clip.start}s is beyond the composition duration (${comp.duration}s)`)
  if (rest.duration === undefined) clip.duration = Math.max(0.1, Math.min(clip.duration, comp.duration - clip.start))
  return finishNewLayer(comp, track, rest)
}

export function addModelLayer(data, comp, input) {
  const asset = getAsset(data, input.assetId)
  if (asset.type !== LAYER_TYPES.MODEL) throw invalid(`Asset ${asset.id} is a ${asset.type}, not a 3D model. Import one with import_model.`)
  return addMediaLayer(data, comp, input)
}

export function updateLayer(comp, layerId, input) {
  const track = getLayer(comp, layerId)
  applyLayerAttributes(comp, track, input)
  return track
}

const LAYERS_WITHOUT_ANCHOR = [LAYER_TYPES.AUDIO, LAYER_TYPES.CAMERA]

export function setAnchorPoint(comp, assets, layerId, { preset, anchor, time = 0, keyframeMode = 'insert' }) {
  const track = getLayer(comp, layerId)
  if (LAYERS_WITHOUT_ANCHOR.includes(track.type)) throw invalid(`${track.type} layers have no anchor point`)
  if (!anchor && !preset) throw invalid('Pass preset (one of ' + Object.keys(ANCHOR_PRESETS).join(', ') + ') or anchor [x, y]')
  const target = anchor || getPresetAnchor(getLayerVisibleBounds(comp, track, time, assets || []), preset)
  const updated = moveAnchorPoint(comp, layerId, target, roundTime(time), keyframeMode)
  comp.tracks = comp.tracks.map(t => (t.id === layerId ? updated : t))
  return { layerId, anchorPoint: summarizeProperty(updated.transform.anchorPoint), position: summarizeProperty(updated.transform.position) }
}

export function moveLayer(comp, layerId, index) {
  const current = comp.tracks.findIndex(t => t.id === layerId)
  if (current < 0) throw notFound('Layer', layerId)
  const [track] = comp.tracks.splice(current, 1)
  comp.tracks.splice(Math.min(Math.max(0, index), comp.tracks.length), 0, track)
  return track
}

export function duplicateLayer(comp, layerId) {
  const copy = cloneTrackWithNewIds(getLayer(comp, layerId))
  const index = comp.tracks.findIndex(t => t.id === layerId)
  comp.tracks.splice(index, 0, copy)
  return copy
}

export function copyLayers(data, sourceComp, targetComp, layerIds, index) {
  const requested = new Set(layerIds)
  layerIds.forEach(id => getLayer(sourceComp, id))
  const sources = sourceComp.tracks.filter(t => requested.has(t.id))
  const { layers, skipped } = prepareLayersForPaste(JSON.parse(JSON.stringify(sources)), targetComp, data.assets)
  if (layers.length === 0) throw invalid('None of those layers can be pasted here: they would nest this composition inside itself or their media was deleted')
  const insertAt = Number.isInteger(index) ? Math.min(Math.max(0, index), targetComp.tracks.length) : 0
  targetComp.tracks.splice(insertAt, 0, ...layers)
  return { layers, skipped }
}

export function copyEffects(sourceComp, sourceLayerId, instanceIds, targetComp, targetLayerIds) {
  const source = getLayer(sourceComp, sourceLayerId)
  if (instanceIds) instanceIds.forEach(id => getEffect(source, id))
  const clipboard = buildEffectClipboard(source, instanceIds)
  if (clipboard.effects.length === 0) throw invalid(`Layer ${sourceLayerId} has no effects to copy`)
  const results = targetLayerIds.map(layerId => {
    const target = getLayer(targetComp, layerId)
    const { track, pasted, skipped } = applyEffectClipboard(target, clipboard)
    Object.assign(target, track)
    return { layerId, effects: pasted.map(effect => ({ instanceId: String(effect.instanceId), effectId: effect.id, name: effect.name })), skipped }
  })
  if (results.every(result => result.effects.length === 0)) throw invalid('None of those effects work on the target layer types')
  return results
}

export function resetLayer(comp, layerId, { transform = false, effects = false, instanceIds = null } = {}) {
  const track = getLayer(comp, layerId)
  if (!transform && !effects) throw invalid('Choose what to reset: transform, effects or both')
  if (instanceIds) instanceIds.forEach(id => getEffect(track, id))
  let next = track
  if (transform) next = resetTrackTransform(next, comp)
  if (effects) next = resetTrackEffects(next, instanceIds)
  Object.assign(track, next)
  return track
}

export function deleteLayer(comp, layerId) {
  getLayer(comp, layerId)
  comp.tracks = clearOrphanedParents(comp.tracks.filter(t => t.id !== layerId), new Set([layerId]))
}

function assertEffectFitsLayer(track, effectId) {
  if (effectFitsLayer(effectId, track.type)) return
  if (isTextAnimation(effectId)) throw invalid(`"${effectId}" is a text animation and only works on text layers`)
  throw invalid(`"${effectId}" is an audio effect and only works on audio, video or precomp layers`)
}

function getEffect(track, instanceId) {
  const effect = (track.effects || []).find(e => String(e.instanceId) === String(instanceId))
  if (!effect) throw notFound('Effect instance', instanceId)
  return effect
}

function assertLayerList(track, comp, controlId, value) {
  if (typeof value !== 'string') throw invalid(`Control "${controlId}" takes a comma-separated list of layer ids`)
  parseLayerIds(value).forEach(id => {
    const source = (comp?.tracks || []).find(t => t.id === id)
    if (!source || id === track.id || !isParticleSourceCandidate(source)) {
      throw invalid(`Control "${controlId}": "${id}" is not another visual layer in this composition`)
    }
  })
}

function applyEffectParams(track, effect, params, comp) {
  if (!params) return
  const controls = getEffectControls(effect)
  const controlIds = new Set(controls.map(c => c.id))
  Object.entries(params).forEach(([controlId, param]) => {
    if (!controlIds.has(controlId)) {
      throw invalid(`Effect "${effect.id}" has no control "${controlId}". Controls: ${[...controlIds].join(', ')}`)
    }
    if (controls.find(c => c.id === controlId).type === 'layers') {
      const values = isPlainObject(param) && Array.isArray(param.keyframes) ? param.keyframes.map(k => k.value) : [isPlainObject(param) ? param.value : param]
      values.forEach(value => assertLayerList(track, comp, controlId, value))
    }
    const key = `effect_${effect.instanceId}_${controlId}`
    if (isPlainObject(param) && Array.isArray(param.keyframes)) setKeyframes(track, key, param.keyframes, param.mode || 'replace')
    else if (isPlainObject(param) && param.value !== undefined) setPropertyValue(track, key, param.value, param.time)
    else setPropertyValue(track, key, param)
  })
}

export function addEffect(track, input, comp) {
  const definition = findEffectDefinition(input.effectId)
  if (!definition) throw notFound('Effect', input.effectId)
  assertEffectFitsLayer(track, definition.id)
  const effect = createEffectInstance(definition)
  track.effects = Array.isArray(track.effects) ? track.effects : []
  const index = Number.isInteger(input.index) ? Math.min(Math.max(0, input.index), track.effects.length) : track.effects.length
  track.effects.splice(index, 0, effect)
  seedEffectProperties(track, effect)
  applyEffectParams(track, effect, input.params, comp)
  return effect
}

export function updateEffect(track, instanceId, params, comp) {
  const effect = getEffect(track, instanceId)
  applyEffectParams(track, effect, params, comp)
  return effect
}

export function removeEffect(track, instanceId) {
  const effect = getEffect(track, instanceId)
  track.effects = track.effects.filter(e => e !== effect)
  Object.keys(track.transform).forEach(key => {
    if (key.startsWith(`effect_${effect.instanceId}_`)) delete track.transform[key]
  })
}

export function reorderEffects(track, order) {
  const effects = track.effects || []
  if (order.length !== effects.length || !effects.every(e => order.includes(String(e.instanceId)))) {
    throw invalid('order must list every effect instanceId of the layer exactly once')
  }
  track.effects = order.map(id => effects.find(e => String(e.instanceId) === id))
  return track.effects
}

export function addMask(track, input) {
  const mask = { ...normalizeShapePath({ ...input, type: input.type }), color: input.color || '#ffcc00' }
  mask.id = generateId('mask_')
  return attachMask(track, mask)
}

function getMask(track, maskId) {
  const mask = (track.masks || []).find(m => m.id === maskId)
  if (!mask) throw notFound('Mask', maskId)
  return mask
}

export function updateMask(track, maskId, input) {
  const mask = getMask(track, maskId)
  ensureMaskProperties(track, mask)
  if (input.points !== undefined) {
    if (mask.type !== 'path') throw invalid('points can only be changed on path masks')
    mask.points = clone(input.points)
  }
  if (input.closed !== undefined) mask.closed = input.closed
  getMaskProperties(mask).forEach(({ suffix }) => {
    if (input[suffix] !== undefined) setPropertyValue(track, getMaskPropKey(mask.id, suffix), input[suffix])
  })
  return mask
}

export function removeMask(track, maskId) {
  detachMask(track, getMask(track, maskId).id)
}

const summarizeProperty = (prop) => isPlainObject(prop)
  ? { value: prop.value, keyframes: (prop.keyframes || []).map(k => ({ time: k.time, value: k.value, easing: k.easing })) }
  : { value: prop, keyframes: [] }

export function summarizeLayer(track, { detailed = false } = {}) {
  const clips = (track.clips || []).map(c => ({ id: c.id, assetId: c.assetId, start: c.start, duration: c.duration, sourceOffset: c.sourceOffset || 0 }))
  const summary = {
    id: track.id,
    name: track.name,
    type: track.type,
    visible: track.visible !== false,
    parentId: track.parentId || null,
    blendMode: track.blendMode,
    threeD: track.threeD === true,
    motionBlur: track.motionBlur === true,
    clips,
    effects: (track.effects || []).map(e => ({ instanceId: String(e.instanceId), id: e.id, name: e.name })),
    masks: (track.masks || []).map(m => ({ id: m.id, type: m.type }))
  }
  if (track.textOptions) summary.textOptions = clone(track.textOptions)
  if (track.type === LAYER_TYPES.MODEL) summary.modelOptions = normalizeModelOptions(track.modelOptions)
  if (detailed) {
    summary.properties = Object.fromEntries(Object.entries(track.transform || {}).map(([key, prop]) => [key, summarizeProperty(prop)]))
    const clip = track.clips?.[0]
    if (clip?.isSolid) summary.solid = { color: clip.solidColor, width: clip.solidWidth, height: clip.solidHeight }
    if (clip?.isShape) summary.shape = { paths: clone(clip.paths || []), fill: clip.fill, stroke: clip.stroke, strokeWidth: clip.strokeWidth }
  }
  return summary
}

export function summarizeComposition(comp, { detailed = false } = {}) {
  return {
    id: comp.id,
    name: comp.name,
    width: comp.width,
    height: comp.height,
    fps: comp.fps,
    duration: comp.duration,
    bgColor: comp.bgColor,
    workArea: comp.workArea,
    markers: comp.markers || [],
    layers: (comp.tracks || []).map(track => summarizeLayer(track, { detailed }))
  }
}

export function summarizeAsset(asset) {
  if (asset.type === 'composition') return { id: asset.id, type: asset.type, name: asset.name, width: asset.width, height: asset.height, duration: asset.duration, fps: asset.fps }
  const summary = { id: asset.id, type: asset.type, name: asset.name, duration: asset.duration ?? null, width: asset.width ?? null, height: asset.height ?? null, mediaFile: asset.file?.mediaFile ?? null }
  if (asset.type === LAYER_TYPES.MODEL && asset.model) {
    summary.model = { vertices: asset.model.vertices, faces: asset.model.faces, materials: (asset.model.materials || []).map(m => ({ name: m.name, color: m.color, textureAssetId: m.mapAssetId })) }
  }
  return summary
}

export function summarizeProject(project, { detailed = false } = {}) {
  const { data } = project
  return {
    id: project.id,
    name: project.name,
    lastModified: project.lastModified,
    activeCompositionId: data.activeCompositionId,
    assets: data.assets.map(summarizeAsset),
    compositions: data.assets.filter(a => a.type === 'composition').map(comp => summarizeComposition(comp, { detailed }))
  }
}
