export const state = {
    assets: [],
    openCompositions: [],
    activeCompositionId: null,
    selectedAsset: null,
    selectedClip: null,
    currentTime: 0,
    zoom: 1,
    isPlaying: false,
    drag: null,
};

export function getActiveComposition() {
    if (!state.activeCompositionId) return null;
    return state.assets.find(a => a.id === state.activeCompositionId) || null;
}
