import { generateId } from '../utils.js'

const KEYFRAME_TIME_TOLERANCE = 0.01

export function writePropValueAtTime(prop, value, time) {
    const base = typeof prop === 'number' || Array.isArray(prop) ? { value: prop } : { ...(prop || {}) }
    const keyframes = base.keyframes || []
    if (keyframes.length === 0) return { ...base, keyframes, value }

    const existingIdx = keyframes.findIndex(k => Math.abs(k.time - time) < KEYFRAME_TIME_TOLERANCE)
    if (existingIdx >= 0) {
        return { ...base, keyframes: keyframes.map((k, i) => (i === existingIdx ? { ...k, value } : k)) }
    }

    const newKeyframe = { id: generateId('k'), time, value, easing: 'linear' }
    return { ...base, keyframes: [...keyframes, newKeyframe].sort((a, b) => a.time - b.time) }
}

export function writeTrackPropsAtTime(track, valuesByKey, time) {
    const transform = { ...(track.transform || {}) }
    Object.entries(valuesByKey).forEach(([key, value]) => {
        transform[key] = writePropValueAtTime(transform[key], value, time)
    })
    return { ...track, transform }
}
