import { getInterpolatedTransform } from '../utils/interpolation'

export function toScaleArray(scale) {
    const value = scale ?? [100, 100]
    return typeof value === 'number' ? [value, value] : value
}

export function resolveTrackTransform(comp, trackId, time, visited = new Set()) {
    const tracks = comp?.tracks || []
    const track = tracks.find(t => t.id === trackId)
    if (!track) return getInterpolatedTransform({}, time)
    const local = getInterpolatedTransform(track.transform, time)

    if (!track.parentId || visited.has(track.parentId)) return local
    visited.add(track.id)

    const parent = resolveTrackTransform(comp, track.parentId, time, visited)
    const halfW = comp.width / 2 || 960
    const halfH = comp.height / 2 || 540

    return {
        ...local,
        position: [
            (parent.position?.[0] ?? 0) + (local.position?.[0] ?? 0) - halfW,
            (parent.position?.[1] ?? 0) + (local.position?.[1] ?? 0) - halfH,
        ],
        rotation: (parent.rotation ?? 0) + (local.rotation ?? 0),
    }
}

export function compToLayerLocal(transform, compX, compY, compW, compH) {
    const px = transform?.position?.[0] ?? compW / 2
    const py = transform?.position?.[1] ?? compH / 2
    const [sx, sy] = toScaleArray(transform?.scale)
    const rotation = ((transform?.rotation ?? 0) * Math.PI) / 180
    const dx = compX - px
    const dy = compY - py
    const cos = Math.cos(-rotation)
    const sin = Math.sin(-rotation)
    return {
        x: (dx * cos - dy * sin) / ((sx / 100) || 1),
        y: (dx * sin + dy * cos) / ((sy / 100) || 1),
    }
}
