import useStore from '../store/useStore'

export const getTargetTrackIds = (state) => (
    state.selectedTrackIds && state.selectedTrackIds.length > 0
        ? state.selectedTrackIds
        : (state.selectedTrack ? [state.selectedTrack] : [])
)

export const splitSelectedLayers = () => {
    const state = useStore.getState()
    const targets = getTargetTrackIds(state)
    if (targets.length > 0) {
        state.splitTrack(targets)
        state.addToast?.(`Split ${targets.length} layer(s) at playhead`, 'info', 'Blade Cut')
    } else {
        state.addToast?.('Select a layer to cut at playhead', 'warning', 'Blade Cut')
    }
}
