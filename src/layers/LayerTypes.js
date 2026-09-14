// ── Shared constants & utilities used by all layer factories ───────────────

export const LAYER_TYPES = {
    VIDEO:       'video',
    IMAGE:       'image',
    AUDIO:       'audio',
    COMPOSITION: 'composition',
    ADJUSTMENT:  'adjustment',
    NULL:        'null',
    CAMERA:      'camera',
    SOLID:       'solid',
    TEXT:        'text',
    SHAPE:       'shape',
}

/** Default transform shape used by every layer */
export const makeDefaultTransform = (compW = 1920, compH = 1080) => ({
    position: { value: [compW / 2, compH / 2], keyframes: [] },
    scale:    { value: [100, 100], keyframes: [] },
    rotation: { value: 0,   keyframes: [] },
    opacity:  { value: 100, keyframes: [] },
    volume:   { value: 100, keyframes: [] },
})

/** Generate a random light pastel hex (used for track colour swatches) */
export const getRandomLightHex = () => {
    const r = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0')
    const g = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0')
    const b = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0')
    return `#${r}${g}${b}`
}

export const LAYER_META = {
    [LAYER_TYPES.VIDEO]:       { label: 'Video',       color: '#4fc3f7' },
    [LAYER_TYPES.IMAGE]:       { label: 'Image',       color: '#81c784' },
    [LAYER_TYPES.AUDIO]:       { label: 'Audio',       color: '#ffb74d' },
    [LAYER_TYPES.COMPOSITION]: { label: 'Composition', color: '#ba68c8' },
    [LAYER_TYPES.ADJUSTMENT]:  { label: 'Adjustment',  color: '#fff176' },
    [LAYER_TYPES.NULL]:        { label: 'Null Object', color: '#b0bec5' },
    [LAYER_TYPES.CAMERA]:      { label: 'Camera',      color: '#80cbc4' },
    [LAYER_TYPES.SOLID]:       { label: 'Solid',       color: '#e0e0e0' },
    [LAYER_TYPES.TEXT]:        { label: 'Text',        color: '#ff8a65' },
    [LAYER_TYPES.SHAPE]:       { label: 'Shape Layer', color: '#ffab40' },
}
