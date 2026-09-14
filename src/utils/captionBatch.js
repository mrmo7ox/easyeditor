/**
 * Whether a track should get the "just generated" Caption Studio batch highlight:
 * only true for caption tracks belonging to the most recently generated batch.
 * captionStudioLastGroupId is null until a generation happens in the current
 * session, so it must never fall back to "highlight everything".
 */
export function isTrackInActiveCaptionBatch(track, showCaptionStudio, captionStudioLastGroupId) {
    return Boolean(
        showCaptionStudio &&
        track.isCaption &&
        captionStudioLastGroupId &&
        track.captionGroupId === captionStudioLastGroupId
    )
}
