export const MASK_PROPERTIES = [
    { suffix: 'x', label: 'Position X', unit: 'px' },
    { suffix: 'y', label: 'Position Y', unit: 'px' },
    { suffix: 'width', label: 'Width', unit: 'px' },
    { suffix: 'height', label: 'Height', unit: 'px' },
    { suffix: 'expansion', label: 'Expansion', unit: '%' },
]

export const getMaskPropKey = (maskId, suffix) => `mask_${maskId}_${suffix}`

export const getMaskGroupKey = (mask, index) => `Mask-${mask.id || index}`

const maskDefaults = (mask) => ({
    x: mask.x ?? 0,
    y: mask.y ?? 0,
    width: mask.width ?? (mask.rx ? mask.rx * 2 : 200),
    height: mask.height ?? (mask.ry ? mask.ry * 2 : 200),
    expansion: 100,
})

export const attachMask = (track, mask) => {
    if (mask.type === 'path') {
        const first = mask.points[0] || { x: 0, y: 0 }
        mask.x = first.x
        mask.y = first.y
    }
    track.masks = [...(Array.isArray(track.masks) ? track.masks : []), mask]
    const defaults = maskDefaults(mask)
    MASK_PROPERTIES.forEach(({ suffix }) => {
        track.transform[getMaskPropKey(mask.id, suffix)] = { value: defaults[suffix], keyframes: [] }
    })
    return mask
}
