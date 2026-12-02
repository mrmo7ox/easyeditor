import { isAudioEffect } from '../effects/effectCompatibility.js'

const WAVEFORM_ASSET_TYPES = ['audio', 'video']
const MAX_COMP_DEPTH = 10

const findComposition = (assets, compId) => assets.find(a => a.id === compId && a.type === 'composition')

export function compositionHasAudio(assets, compId, depth = 0) {
    const comp = findComposition(assets, compId)
    if (!comp || depth > MAX_COMP_DEPTH) return false
    return (comp.tracks || []).some(track => track.audioEnabled !== false && (track.clips || []).some(clip => {
        const asset = assets.find(a => a.id === clip.assetId)
        if (!asset) return false
        if (asset.type === 'composition') return compositionHasAudio(assets, asset.id, depth + 1)
        return WAVEFORM_ASSET_TYPES.includes(asset.type) && !!asset.url
    }))
}

export const hasWaveform = (asset, assets) =>
    !!asset && (asset.type === 'composition' ? compositionHasAudio(assets, asset.id) : WAVEFORM_ASSET_TYPES.includes(asset.type) && !!asset.url)

export const getWaveformClips = (track, assets) => (track.clips || []).flatMap(clip => {
    const asset = assets.find(a => a.id === clip.assetId)
    return hasWaveform(asset, assets) ? [{ clip, asset }] : []
})

const audioTransformKeys = (track) => {
    const effectPrefixes = (track.effects || []).filter(e => isAudioEffect(e.id)).map(e => `effect_${e.instanceId}_`)
    return Object.keys(track.transform || {}).filter(key => key === 'volume' || key === 'speed' || effectPrefixes.some(p => key.startsWith(p)))
}

export function getCompositionAudioSignature(assets, compId) {
    const parts = []
    const visit = (id, depth) => {
        const comp = findComposition(assets, id)
        if (!comp || depth > MAX_COMP_DEPTH) return
        parts.push([id, comp.duration])
        ;(comp.tracks || []).forEach(track => {
            parts.push([
                track.id, track.audioEnabled, track.solo, track.reverse,
                (track.effects || []).filter(e => isAudioEffect(e.id)).map(e => `${e.id}_${e.instanceId}`),
                audioTransformKeys(track).map(key => [key, track.transform[key]]),
                (track.clips || []).map(c => [c.assetId, c.start, c.duration, c.sourceOffset]),
            ])
            ;(track.clips || []).forEach(clip => {
                const asset = assets.find(a => a.id === clip.assetId)
                if (asset?.type === 'composition') visit(asset.id, depth + 1)
                else if (asset) parts.push([asset.id, asset.url])
            })
        })
    }
    visit(compId, 0)
    return JSON.stringify(parts)
}

export const WAVEFORM_ROW_HEIGHT = 80
