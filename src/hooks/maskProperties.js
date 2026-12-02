export const MASK_PROPERTIES = [
    { suffix: 'x', label: 'Position X', unit: 'px' },
    { suffix: 'y', label: 'Position Y', unit: 'px' },
    { suffix: 'width', label: 'Width', unit: 'px' },
    { suffix: 'height', label: 'Height', unit: 'px' },
    { suffix: 'expansion', label: 'Expansion', unit: '%' },
    { suffix: 'roundness', label: 'Roundness', unit: 'px', maskTypes: ['rect'] },
]

export const getMaskProperties = (mask) => MASK_PROPERTIES.filter(p => !p.maskTypes || p.maskTypes.includes(mask?.type))

export const getMaskPropKey = (maskId, suffix) => `mask_${maskId}_${suffix}`

export const getMaskGroupKey = (mask, index) => `Mask-${mask.id || index}`

const maskDefaults = (mask) => ({
    x: mask.x ?? 0,
    y: mask.y ?? 0,
    width: mask.width ?? (mask.rx ? mask.rx * 2 : 200),
    height: mask.height ?? (mask.ry ? mask.ry * 2 : 200),
    expansion: 100,
    roundness: mask.roundness ?? 0,
})

export const ensureMaskProperties = (track, mask) => {
    const defaults = maskDefaults(mask)
    getMaskProperties(mask).forEach(({ suffix }) => {
        const key = getMaskPropKey(mask.id, suffix)
        if (!track.transform[key]) track.transform[key] = { value: defaults[suffix], keyframes: [] }
    })
    return track
}

export const attachMask = (track, mask) => {
    if (mask.type === 'path') {
        const first = mask.points[0] || { x: 0, y: 0 }
        mask.x = first.x
        mask.y = first.y
    }
    track.masks = [...(Array.isArray(track.masks) ? track.masks : []), mask]
    ensureMaskProperties(track, mask)
    return mask
}

export const detachMask = (track, maskId) => {
    track.masks = (track.masks || []).filter(m => m.id !== maskId)
    MASK_PROPERTIES.forEach(({ suffix }) => { delete track.transform[getMaskPropKey(maskId, suffix)] })
    return track
}

export const getMaskGeometry = (mask, transform) => {
    const baseW = mask.width ?? (mask.rx ? mask.rx * 2 : 200)
    const baseH = mask.height ?? (mask.ry ? mask.ry * 2 : 200)
    const x = transform?.[`mask_${mask.id}_x`] ?? mask.x ?? 0
    const y = transform?.[`mask_${mask.id}_y`] ?? mask.y ?? 0
    const width = transform?.[`mask_${mask.id}_width`] ?? baseW
    const height = transform?.[`mask_${mask.id}_height`] ?? baseH
    const expansion = (transform?.[`mask_${mask.id}_expansion`] ?? 100) / 100
    const roundness = transform?.[`mask_${mask.id}_roundness`] ?? mask.roundness ?? 0
    return { x, y, width, height, expansion, roundness, offsetX: x - (mask.x || 0), offsetY: y - (mask.y || 0) }
}

export const getMaskCornerRadius = (geometry) => Math.max(0, Math.min(geometry.roundness || 0, Math.abs(geometry.width * geometry.expansion) / 2, Math.abs(geometry.height * geometry.expansion) / 2))

export const getMaskBox = (mask, geometry) => {
    if (mask.type === 'path') {
        const points = mask.points || []
        if (points.length === 0) return null
        const xs = points.map(pt => pt.x + geometry.offsetX)
        const ys = points.map(pt => pt.y + geometry.offsetY)
        return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
    }
    const halfW = (geometry.width * geometry.expansion) / 2
    const halfH = (geometry.height * geometry.expansion) / 2
    return { left: geometry.x - halfW, right: geometry.x + halfW, top: geometry.y - halfH, bottom: geometry.y + halfH }
}

export const getMaskedLayerBounds = (track, transform, layerBounds) => {
    const boxes = (track.masks || []).map(mask => getMaskBox(mask, getMaskGeometry(mask, transform))).filter(Boolean)
    if (boxes.length === 0) return null
    const left = Math.max(layerBounds.left, Math.min(...boxes.map(b => b.left)))
    const right = Math.min(layerBounds.right, Math.max(...boxes.map(b => b.right)))
    const top = Math.max(layerBounds.top, Math.min(...boxes.map(b => b.top)))
    const bottom = Math.min(layerBounds.bottom, Math.max(...boxes.map(b => b.bottom)))
    if (right <= left || bottom <= top) return null
    return { left, right, top, bottom }
}
