import { useState } from 'react'
import { ArrowUpLeft, ArrowUp, ArrowUpRight, ArrowLeft, Crosshair, ArrowRight, ArrowDownLeft, ArrowDown, ArrowDownRight, Diamond, ArrowLeftRight } from 'lucide-react'
import useStore from '../store/useStore'
import { getLayerVisibleBounds } from '../hooks/layerBounds'
import { getPresetAnchor, moveAnchorPoint } from '../hooks/anchorPoint'
import { getAnchorPoint } from '../hooks/resolveTrackTransform'
import { getInterpolatedTransform } from '../utils/interpolation'

const PRESET_BUTTONS = [
    { preset: 'top-left', title: 'Top Left', Icon: ArrowUpLeft },
    { preset: 'top', title: 'Top Center', Icon: ArrowUp },
    { preset: 'top-right', title: 'Top Right', Icon: ArrowUpRight },
    { preset: 'left', title: 'Middle Left', Icon: ArrowLeft },
    { preset: 'center', title: 'Center', Icon: Crosshair },
    { preset: 'right', title: 'Middle Right', Icon: ArrowRight },
    { preset: 'bottom-left', title: 'Bottom Left', Icon: ArrowDownLeft },
    { preset: 'bottom', title: 'Bottom Center', Icon: ArrowDown },
    { preset: 'bottom-right', title: 'Bottom Right', Icon: ArrowDownRight },
]

const KEYFRAME_MODE_OPTIONS = [
    { mode: 'insert', label: 'Insert keyframe at playhead', Icon: Diamond },
    { mode: 'modify', label: 'Modify existing keyframes', Icon: ArrowLeftRight },
]

const NON_SPATIAL_TYPES = ['audio', 'camera']
const ANCHOR_MATCH_TOLERANCE = 0.5

const getTargetTracks = (comp, selectedTrackIds, selectedTrack) => {
    const ids = selectedTrackIds.length > 0 ? selectedTrackIds : [selectedTrack].filter(Boolean)
    return (comp?.tracks || []).filter(t => ids.includes(t.id) && !t.locked && !NON_SPATIAL_TYPES.includes(t.type))
}

const findActivePreset = (comp, track, time, assets) => {
    if (!comp || !track || NON_SPATIAL_TYPES.includes(track.type)) return null
    const bounds = getLayerVisibleBounds(comp, track, time, assets)
    const [ax, ay] = getAnchorPoint(getInterpolatedTransform(track.transform, time))
    const match = PRESET_BUTTONS.find(({ preset }) => {
        const [px, py] = getPresetAnchor(bounds, preset)
        return Math.abs(px - ax) < ANCHOR_MATCH_TOLERANCE && Math.abs(py - ay) < ANCHOR_MATCH_TOLERANCE
    })
    return match?.preset || null
}

export default function AnchorPointPanel() {
    const assets = useStore(state => state.assets)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const selectedTrack = useStore(state => state.selectedTrack)
    const selectedTrackIds = useStore(state => state.selectedTrackIds)
    const currentTime = useStore(state => state.currentTime)
    const [keyframeMode, setKeyframeMode] = useState('insert')

    const activeComp = assets.find(a => a.id === activeCompositionId)
    const targets = getTargetTracks(activeComp, selectedTrackIds || [], selectedTrack)
    const primaryTrack = targets.find(t => t.id === selectedTrack) || targets[0]
    const activePreset = findActivePreset(activeComp, primaryTrack, currentTime, assets)

    const applyPreset = (preset) => {
        const state = useStore.getState()
        const comp = state.getActiveComposition()
        const targetTracks = getTargetTracks(comp, state.selectedTrackIds || [], state.selectedTrack)
        if (targetTracks.length === 0) {
            state.setStatusMessage('Select an unlocked layer to move its anchor point')
            return
        }

        const time = state.currentTime
        const updatedById = new Map(targetTracks.map(track => {
            const anchor = getPresetAnchor(getLayerVisibleBounds(comp, track, time, state.assets), preset)
            return [track.id, moveAnchorPoint(comp, track.id, anchor, time, keyframeMode)]
        }))

        state.commitHistory(targetTracks.length > 1 ? 'Move Anchor Points' : 'Move Anchor Point')
        state.updateActiveComposition(c => ({
            ...c,
            tracks: c.tracks.map(t => updatedById.get(t.id) || t)
        }))
        state.setStatusMessage(targetTracks.length > 1 ? `Moved anchor point on ${targetTracks.length} layers` : 'Moved anchor point')
    }

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col overflow-y-auto text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center gap-1.5 px-3 shrink-0">
                <Crosshair size={12} className="text-ae-accent" />
                <span className="text-2xs font-semibold">Anchor Point</span>
            </div>

            <div className="p-3 space-y-4 text-2xs flex-1">
                <div className="flex flex-col items-center gap-2">
                    <div className="grid grid-cols-3 gap-1 p-1 rounded border border-ae-border bg-black/20">
                        {PRESET_BUTTONS.map(({ preset, title, Icon }) => {
                            const isActive = activePreset === preset
                            return (
                                <button
                                    key={preset}
                                    title={`Move anchor point to ${title}`}
                                    disabled={targets.length === 0}
                                    onClick={() => applyPreset(preset)}
                                    className={`w-9 h-9 flex items-center justify-center rounded border transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                                        isActive
                                            ? 'border-ae-accent text-ae-accent bg-ae-accent/10'
                                            : 'border-ae-border text-ae-text bg-ae-surface hover:bg-white/10 hover:text-white'
                                    }`}
                                >
                                    <Icon size={16} />
                                </button>
                            )
                        })}
                    </div>
                    <span className="text-[10px] text-ae-muted text-center">
                        {targets.length === 0
                            ? 'Select a layer'
                            : targets.length > 1 ? `${targets.length} layers selected` : primaryTrack.name}
                    </span>
                </div>

                <div className="space-y-1.5">
                    <span className="text-[10px] text-ae-muted block">If keyframed:</span>
                    {KEYFRAME_MODE_OPTIONS.map(({ mode, label, Icon }) => (
                        <label key={mode} className="flex items-center gap-2 cursor-pointer hover:text-white">
                            <input
                                type="radio"
                                name="anchor-keyframe-mode"
                                checked={keyframeMode === mode}
                                onChange={() => setKeyframeMode(mode)}
                                className="accent-ae-accent w-3 h-3 cursor-pointer"
                            />
                            <Icon size={11} className="text-ae-muted" />
                            <span>{label}</span>
                        </label>
                    ))}
                </div>
            </div>
        </aside>
    )
}
