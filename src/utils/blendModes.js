export const BLEND_MODES = [
    { id: 'source-over', label: 'Normal' },
    { id: 'darken', label: 'Darken' },
    { id: 'multiply', label: 'Multiply' },
    { id: 'color-burn', label: 'Color Burn' },
    { id: 'lighten', label: 'Lighten' },
    { id: 'screen', label: 'Screen' },
    { id: 'color-dodge', label: 'Color Dodge' },
    { id: 'lighter', label: 'Add' },
    { id: 'overlay', label: 'Overlay' },
    { id: 'soft-light', label: 'Soft Light' },
    { id: 'hard-light', label: 'Hard Light' },
    { id: 'difference', label: 'Difference' },
    { id: 'exclusion', label: 'Exclusion' }
]

export const BLEND_MODE_IDS = BLEND_MODES.map(mode => mode.id)
