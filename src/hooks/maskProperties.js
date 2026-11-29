export const MASK_PROPERTIES = [
    { suffix: 'x', label: 'Position X', unit: 'px' },
    { suffix: 'y', label: 'Position Y', unit: 'px' },
    { suffix: 'width', label: 'Width', unit: 'px' },
    { suffix: 'height', label: 'Height', unit: 'px' },
    { suffix: 'expansion', label: 'Expansion', unit: '%' },
]

export const getMaskPropKey = (maskId, suffix) => `mask_${maskId}_${suffix}`

export const getMaskGroupKey = (mask, index) => `Mask-${mask.id || index}`
