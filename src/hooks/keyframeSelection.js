export const isSameKeyframe = (selection, trackId, propKey, keyframeId) =>
    selection.trackId === trackId && selection.propKey === propKey && selection.keyframeId === keyframeId

export const isKeyframeSelected = (selectedKeyframes, trackId, propKey, keyframeId) =>
    (selectedKeyframes || []).some(sk => isSameKeyframe(sk, trackId, propKey, keyframeId))
