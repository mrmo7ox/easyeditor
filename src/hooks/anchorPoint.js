import { getInterpolatedTransform, getInterpolatedValue } from '../utils/interpolation.js'
import { toPropertyObject } from '../store/projectData.js'
import { writeTrackPropsAtTime } from './keyframeValue.js'
import { DEFAULT_ANCHOR_POINT, getAnchorPoint, resolveTrackTransform, toScaleArray } from './resolveTrackTransform.js'

export const ANCHOR_KEYFRAME_MODES = ['insert', 'modify']

export const ANCHOR_PRESETS = {
    'top-left': [-1, -1],
    top: [0, -1],
    'top-right': [1, -1],
    left: [-1, 0],
    center: [0, 0],
    right: [1, 0],
    'bottom-left': [-1, 1],
    bottom: [0, 1],
    'bottom-right': [1, 1],
}

export const getPresetAnchor = (bounds, preset) => {
    const [hx, hy] = ANCHOR_PRESETS[preset] || ANCHOR_PRESETS.center
    const midX = (bounds.left + bounds.right) / 2
    const midY = (bounds.top + bounds.bottom) / 2
    return [
        hx < 0 ? bounds.left : hx > 0 ? bounds.right : midX,
        hy < 0 ? bounds.top : hy > 0 ? bounds.bottom : midY,
    ]
}

const toCompOffset = (worldTransform, dx, dy) => {
    const [sx, sy] = toScaleArray(worldTransform.scale)
    const rotation = ((worldTransform.rotation ?? 0) * Math.PI) / 180
    const x = dx * (sx / 100)
    const y = dy * (sy / 100)
    return [x * Math.cos(rotation) - y * Math.sin(rotation), x * Math.sin(rotation) + y * Math.cos(rotation)]
}

const addVector = (value, [dx, dy]) => {
    const base = Array.isArray(value) ? value : DEFAULT_ANCHOR_POINT
    return [(Number(base[0]) || 0) + dx, (Number(base[1]) || 0) + dy, ...base.slice(2)]
}

const hasKeyframes = (prop) => Array.isArray(prop?.keyframes) && prop.keyframes.length > 0

const shiftPropKeyframes = (prop, getOffsetAtTime) => ({
    ...prop,
    keyframes: prop.keyframes.map(k => ({ ...k, value: addVector(k.value, getOffsetAtTime(k.time)) })),
})

export function moveAnchorPoint(comp, trackId, newAnchor, time, keyframeMode = 'insert') {
    const track = comp?.tracks?.find(t => t.id === trackId)
    if (!track) return null
    const currentAnchor = getAnchorPoint(getInterpolatedTransform(track.transform, time))
    const delta = [newAnchor[0] - currentAnchor[0], newAnchor[1] - currentAnchor[1]]
    if (Math.abs(delta[0]) < 1e-6 && Math.abs(delta[1]) < 1e-6) return track

    const positionOffsetAt = (t) => toCompOffset(resolveTrackTransform(comp, trackId, t), delta[0], delta[1])
    const transform = track.transform || {}

    if (keyframeMode !== 'modify') {
        const currentPosition = getInterpolatedValue(transform.position, time) || [(comp.width || 1920) / 2, (comp.height || 1080) / 2]
        return writeTrackPropsAtTime(track, {
            anchorPoint: [newAnchor[0], newAnchor[1]],
            position: addVector(currentPosition, positionOffsetAt(time)),
        }, time)
    }

    const anchorProp = toPropertyObject(transform.anchorPoint, DEFAULT_ANCHOR_POINT)
    const positionProp = toPropertyObject(transform.position, [(comp.width || 1920) / 2, (comp.height || 1080) / 2])
    const nextAnchor = hasKeyframes(anchorProp)
        ? shiftPropKeyframes(anchorProp, () => delta)
        : { ...anchorProp, value: [newAnchor[0], newAnchor[1]] }
    const nextPosition = hasKeyframes(positionProp)
        ? shiftPropKeyframes(positionProp, positionOffsetAt)
        : { ...positionProp, value: addVector(positionProp.value, positionOffsetAt(time)) }

    return { ...track, transform: { ...transform, anchorPoint: nextAnchor, position: nextPosition } }
}
