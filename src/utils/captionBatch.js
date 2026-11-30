export function isTrackInActiveCaptionBatch(track, showCaptionStudio, captionStudioLastGroupId) {
    return Boolean(
        showCaptionStudio &&
        track.isCaption &&
        captionStudioLastGroupId &&
        track.captionGroupId === captionStudioLastGroupId
    )
}
