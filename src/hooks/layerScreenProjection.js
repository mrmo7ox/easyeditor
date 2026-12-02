import { createCamera, createProjector, getFocalLength, isThreeDLayer } from '../engine/layer3d.js'
import { isCameraTrack } from '../engine/trackTiming.js'
import { trackUsesParticleCamera } from '../engine/particleSources.js'
import { layerLocalToComp, resolveTrackTransform } from './resolveTrackTransform.js'

const applyMatrix = (m, point) => ({ x: m.a * point.x + m.c * point.y + m.e, y: m.b * point.x + m.d * point.y + m.f })

const getLayerCamera = (comp, track, time) => {
    const tracks = comp?.tracks || []
    const cameraIndex = tracks.findIndex(t => isCameraTrack(t) && t.visible !== false)
    if (cameraIndex === -1) return { cameraTransform: null, camera: null }
    const cameraTransform = resolveTrackTransform(comp, tracks[cameraIndex].id, time)
    const trackIndex = tracks.findIndex(t => t.id === track.id)
    const affected = trackIndex > cameraIndex && !trackUsesParticleCamera(track, time)
    return { cameraTransform, camera: affected ? createCamera(comp, cameraTransform) : null }
}

export function createLayerScreenMapper(comp, track, transform, time) {
    const compW = comp?.width || 1920
    const compH = comp?.height || 1080
    const { cameraTransform, camera } = getLayerCamera(comp, track, time)
    if (isThreeDLayer(track)) {
        const project = createProjector(transform, comp, getFocalLength(comp, cameraTransform), camera)
        return (x, y) => {
            const point = project(x, y)
            return point ? { x: point[0], y: point[1] } : null
        }
    }
    return (x, y) => {
        const point = layerLocalToComp(transform, x, y, compW, compH)
        return camera ? applyMatrix(camera.matrix, point) : point
    }
}

export function isLayerProjected(comp, track, time) {
    return isThreeDLayer(track) || !!getLayerCamera(comp, track, time).camera
}

export function getProjectedCorners(mapper, bounds, padding = 0) {
    const corners = [
        [bounds.left - padding, bounds.top - padding],
        [bounds.right + padding, bounds.top - padding],
        [bounds.right + padding, bounds.bottom + padding],
        [bounds.left - padding, bounds.bottom + padding],
    ].map(([x, y]) => mapper(x, y))
    return corners.every(Boolean) ? corners : []
}

export function isPointInPolygon(point, polygon) {
    if (polygon.length < 3) return false
    let inside = false
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i]
        const b = polygon[j]
        if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
    }
    return inside
}
