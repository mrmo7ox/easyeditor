import { generateId } from '../utils.js'
import { MODEL_OPTION_DEFAULTS, withModelProperties } from '../models/modelOptions.js'

const DEFAULT_IMAGE_DURATION = 5

const randomTrackColor = () => '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')

const STILL_ASSET_TYPES = new Set(['image', 'model'])

export const getDefaultMediaDuration = (asset) => STILL_ASSET_TYPES.has(asset.type) ? DEFAULT_IMAGE_DURATION : (asset.duration || DEFAULT_IMAGE_DURATION)

function visualTransform(position) {
    return {
        position: { value: position, keyframes: [] },
        scale: { value: [100, 100], keyframes: [] }, rotation: { value: 0, keyframes: [] }, opacity: { value: 100, keyframes: [] }
    }
}

export function createMediaLayer(comp, asset, start = 0, { position } = {}) {
    const isAudio = asset.type === 'audio'
    const isModel = asset.type === 'model'
    const placedAt = position || [comp.width / 2 || 960, comp.height / 2 || 540]
    const transform = isAudio ? { volume: { value: 100, keyframes: [] } } : visualTransform(placedAt)
    const track = {
        id: generateId('t'),
        name: asset.name,
        type: asset.type,
        color: randomTrackColor(),
        visible: true, locked: false, expanded: false,
        motionBlur: false, blendMode: 'source-over', parentId: null,
        masks: [],
        transform: isModel ? withModelProperties(transform) : transform,
        clips: [{ id: generateId('c'), assetId: asset.id, start: Math.max(0, start), duration: Math.max(0.1, getDefaultMediaDuration(asset)) }]
    }
    if (isModel) track.modelOptions = { ...MODEL_OPTION_DEFAULTS }
    return track
}
