const WAVEFORM_ASSET_TYPES = ['audio', 'video']

export const getWaveformClips = (track, assets) => (track.clips || []).flatMap(clip => {
    const asset = assets.find(a => a.id === clip.assetId)
    return asset && WAVEFORM_ASSET_TYPES.includes(asset.type) && asset.url ? [{ clip, asset }] : []
})

export const WAVEFORM_ROW_HEIGHT = 80
