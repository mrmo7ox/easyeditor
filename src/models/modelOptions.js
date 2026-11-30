export const MODEL_LAYER_SIZE = 1080

export const MODEL_PROPERTIES = [
    { key: 'modelRotationX', label: 'Model X Rotation', unit: '°', default: 0, description: 'Tilt the model forward or back, in degrees' },
    { key: 'modelRotationY', label: 'Model Y Rotation', unit: '°', default: 0, description: 'Turn the model left or right, in degrees' },
    { key: 'modelRotationZ', label: 'Model Z Rotation', unit: '°', default: 0, description: 'Roll the model, in degrees' },
    { key: 'modelSpin', label: 'Spin Speed', unit: '°/s', default: 0, description: 'Continuous turn around the Y axis in degrees per second (added to Y rotation)' },
    { key: 'modelZoom', label: 'Model Size', unit: '%', default: 100, min: 1, description: 'Size of the model inside the layer box (100 fills it)' },
    { key: 'lightAzimuth', label: 'Light Angle', unit: '°', default: 45, description: 'Key light direction around the model: 0 is from the front, 90 from the right' },
    { key: 'lightElevation', label: 'Light Height', unit: '°', default: 35, description: 'Key light height: 0 is level, 90 is straight above' },
    { key: 'lightIntensity', label: 'Light Intensity', unit: '%', default: 100, min: 0, description: 'Key light strength' },
    { key: 'ambientLight', label: 'Ambient Light', unit: '%', default: 40, min: 0, description: 'Soft fill light from every direction' },
    { key: 'reflection', label: 'Reflection', unit: '%', default: 100, min: 0, description: 'Strength of the studio reflections (makes metals shine)' },
]

export const MODEL_PROPERTY_KEYS = MODEL_PROPERTIES.map(p => p.key)

export const MODEL_MATERIALS = [
    { id: 'original', label: 'Original (from file)', usesColor: false },
    { id: 'chrome', label: 'Chrome', usesColor: false, color: '#ffffff', metalness: 1, roughness: 0.05 },
    { id: 'gold', label: 'Gold', usesColor: false, color: '#e8a838', metalness: 1, roughness: 0.18 },
    { id: 'metal', label: 'Colored metal', usesColor: true, metalness: 1, roughness: 0.3 },
    { id: 'glossy', label: 'Glossy', usesColor: true, metalness: 0, roughness: 0.08, clearcoat: 1 },
    { id: 'plastic', label: 'Plastic', usesColor: true, metalness: 0, roughness: 0.35 },
    { id: 'clay', label: 'Clay', usesColor: true, metalness: 0, roughness: 0.9 },
]

export const MODEL_MATERIAL_IDS = MODEL_MATERIALS.map(m => m.id)

export const MODEL_OPTION_DEFAULTS = { material: 'original', color: '#d9d9d9', wireframe: false, flatShading: false }

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

export function normalizeModelOptions(options) {
    const source = options && typeof options === 'object' ? options : {}
    return {
        material: MODEL_MATERIAL_IDS.includes(source.material) ? source.material : MODEL_OPTION_DEFAULTS.material,
        color: typeof source.color === 'string' && HEX_COLOR.test(source.color) ? source.color.toLowerCase() : MODEL_OPTION_DEFAULTS.color,
        wireframe: source.wireframe === true,
        flatShading: source.flatShading === true,
    }
}

export function withModelProperties(transform = {}) {
    const next = { ...transform }
    MODEL_PROPERTIES.forEach(({ key, default: value }) => {
        if (next[key] === undefined) next[key] = { value, keyframes: [] }
    })
    return next
}

export function readModelValues(transform, localTime) {
    const value = (key) => {
        const raw = Number(transform?.[key])
        return Number.isFinite(raw) ? raw : MODEL_PROPERTIES.find(p => p.key === key).default
    }
    return {
        rotationX: value('modelRotationX'),
        rotationY: value('modelRotationY') + value('modelSpin') * Math.max(0, localTime || 0),
        rotationZ: value('modelRotationZ'),
        zoom: Math.max(0.01, value('modelZoom') / 100),
        lightAzimuth: value('lightAzimuth'),
        lightElevation: value('lightElevation'),
        lightIntensity: Math.max(0, value('lightIntensity') / 100),
        ambient: Math.max(0, value('ambientLight') / 100),
        reflection: Math.max(0, value('reflection') / 100),
    }
}

export function isModelAnimated(track) {
    if (track?.type !== 'model') return false
    const transform = track.transform || {}
    const spin = transform.modelSpin
    if (spin && (Number(spin.value) || 0) !== 0) return true
    return MODEL_PROPERTY_KEYS.some(key => (transform[key]?.keyframes?.length || 0) > 0)
}
