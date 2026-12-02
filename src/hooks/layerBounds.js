import { getTextMetrics } from '../utils/textMetrics.js'
import { getMaskedLayerBounds } from './maskProperties.js'
import { resolveTrackTransform } from './resolveTrackTransform.js'

export const getShapePathsBounds = (paths) => {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    paths.forEach(p => {
        if (p.type === 'rect') {
            const hw = (p.width || 0) / 2
            const hh = (p.height || 0) / 2
            left = Math.min(left, p.x - hw); right = Math.max(right, p.x + hw)
            top = Math.min(top, p.y - hh); bottom = Math.max(bottom, p.y + hh)
        } else if (p.type === 'ellipse') {
            const rx = p.rx || 0
            const ry = p.ry || 0
            left = Math.min(left, p.x - rx); right = Math.max(right, p.x + rx)
            top = Math.min(top, p.y - ry); bottom = Math.max(bottom, p.y + ry)
        } else if (p.type === 'path' && p.points) {
            p.points.forEach(pt => {
                left = Math.min(left, pt.x); right = Math.max(right, pt.x)
                top = Math.min(top, pt.y); bottom = Math.max(bottom, pt.y)
            })
        }
    })
    return left === Infinity ? null : { left, right, top, bottom }
}

export const getTrackLocalBounds = (track, clip, asset, transform, compW, compH) => {
    const centered = (w, h) => ({ left: -w / 2, right: w / 2, top: -h / 2, bottom: h / 2 })
    if (track.type === 'text') {
        const { width, height } = getTextMetrics(track.textOptions, transform)
        const align = track.textOptions?.align || track.textOptions?.textAlign || 'center'
        const offsetX = align === 'left' ? width / 2 : align === 'right' ? -width / 2 : 0
        return { left: offsetX - width / 2, right: offsetX + width / 2, top: -height / 2, bottom: height / 2 }
    }
    if (asset) {
        const mediaEl = globalThis.__mediaElements?.get(asset.id)
        const width = mediaEl?.naturalWidth || mediaEl?.videoWidth || asset.width || (asset.type === 'composition' ? compW : 400)
        const height = mediaEl?.naturalHeight || mediaEl?.videoHeight || asset.height || (asset.type === 'composition' ? compH : 300)
        return centered(width, height)
    }
    if (track.type === 'shape' || clip?.isShape) {
        const pathBounds = getShapePathsBounds(clip?.paths || [])
        if (pathBounds) return pathBounds
    }
    if (track.type === 'null' || track.type === 'adjustment' || track.type === 'camera') return centered(100, 100)
    return centered(track.width || 400, track.height || 300)
}

export const findClipAtTime = (track, time) => track.clips?.find(c => time >= c.start && time <= c.start + c.duration)

export const getLayerVisibleBounds = (comp, track, time, assets) => {
    const compW = comp.width || 1920
    const compH = comp.height || 1080
    const clip = findClipAtTime(track, time) || track.clips?.[0]
    const asset = clip ? assets.find(a => a.id === clip.assetId) : null
    const transform = resolveTrackTransform(comp, track.id, time)
    const layerBounds = getTrackLocalBounds(track, clip, asset, transform, compW, compH)
    return getMaskedLayerBounds(track, transform, layerBounds) || layerBounds
}
