import useStore from '../store/useStore'

export const DRAG_THRESHOLD_PX = 3

export function createDragGesture(startX, startY, historyLabel, threshold = DRAG_THRESHOLD_PX) {
    let started = false
    return {
        hasStarted: () => started,
        begin(evt) {
            if (started) return true
            if (Math.abs(evt.clientX - startX) < threshold && Math.abs(evt.clientY - startY) < threshold) return false
            started = true
            if (historyLabel) useStore.getState().commitHistory(historyLabel)
            return true
        },
    }
}
