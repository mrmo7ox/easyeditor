import useStore from '../store/useStore'
import { generateId, getMediaMetadata } from '../utils'

export async function importMediaFile(file, type, { thumbnailUrl = null, placeOnTimeline = false, historyLabel = 'Add Media' } = {}) {
    const metadata = await getMediaMetadata(file, type)
    const store = useStore.getState()
    const assetId = generateId('a_')
    store.commitHistory(historyLabel)
    store.addAsset({
        id: assetId,
        name: file.name,
        type,
        duration: metadata.duration,
        width: metadata.width || null,
        height: metadata.height || null,
        url: metadata.url,
        thumbnailUrl: metadata.thumbnailUrl || thumbnailUrl,
        file: metadata.file
    }, { skipHistory: true })
    if (placeOnTimeline) store.addAssetToTimelineAtPlayhead(assetId, { skipHistory: true })
    return assetId
}
