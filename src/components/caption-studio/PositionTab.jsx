import React from 'react'
import useStore from '../../store/useStore'
import ScrubbableInput from '../ScrubbableInput'
import PositionDragPad from './PositionDragPad'
import { getInterpolatedTransform } from '../../utils/interpolation'
import { Move, AlignJustify } from 'lucide-react'

export default function PositionTab() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const currentTime = useStore(state => state.currentTime)
    const selectedSegmentIds = useStore(state => state.captionStudioSelectedSegmentIds || [])
    const updateTracksTransformProperty = useStore(state => state.updateTracksTransformProperty)
    const commitHistory = useStore(state => state.commitHistory)

    const compW = activeComp?.width || 1920
    const compH = activeComp?.height || 1080

    // Get selected tracks
    const selectedTracks = activeComp?.tracks?.filter(t => selectedSegmentIds.includes(t.id)) || []
    const firstTrack = selectedTracks[0]

    // Read transform of first selected track
    const firstTransform = firstTrack ? getInterpolatedTransform(firstTrack.transform, currentTime) : {}
    const firstPos = firstTransform.position || [compW / 2, Math.round(compH * 0.88)]

    // Detect if positions differ across selected tracks
    let isMixedX = false
    let isMixedY = false
    if (selectedTracks.length > 1) {
        for (let i = 1; i < selectedTracks.length; i++) {
            const tPos = getInterpolatedTransform(selectedTracks[i].transform, currentTime)?.position || [compW / 2, compH / 2]
            if (Math.abs(tPos[0] - firstPos[0]) > 0.5) isMixedX = true
            if (Math.abs(tPos[1] - firstPos[1]) > 0.5) isMixedY = true
        }
    }

    const handlePosChange = (newPos, shouldCommit = true) => {
        if (selectedSegmentIds.length === 0) return
        updateTracksTransformProperty(
            selectedSegmentIds,
            'position',
            newPos,
            { commitLabel: shouldCommit ? 'Move Caption Position' : null }
        )
    }

    const handleAxisChange = (axisIdx, val) => {
        const currentPos = [...firstPos]
        currentPos[axisIdx] = val
        handlePosChange(currentPos, false)
    }

    const ALIGN_PRESETS = [
        { label: 'Top Left',      pos: [Math.round(compW * 0.15), Math.round(compH * 0.15)] },
        { label: 'Top Center',    pos: [Math.round(compW * 0.50), Math.round(compH * 0.15)] },
        { label: 'Top Right',     pos: [Math.round(compW * 0.85), Math.round(compH * 0.15)] },
        { label: 'Center',        pos: [Math.round(compW * 0.50), Math.round(compH * 0.50)] },
        { label: 'Bottom Left',   pos: [Math.round(compW * 0.15), Math.round(compH * 0.88)] },
        { label: 'Bottom Center', pos: [Math.round(compW * 0.50), Math.round(compH * 0.88)] },
        { label: 'Bottom Right',  pos: [Math.round(compW * 0.85), Math.round(compH * 0.88)] },
    ]

    return (
        <div className="h-full flex flex-col p-6 space-y-6 overflow-y-auto custom-scrollbar select-none text-ae-text">
            <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-ae-text mb-1">
                    <Move className="w-4 h-4 text-ae-accent" />
                    <span>Spatial Positioning</span>
                </div>
                <p className="text-xs text-ae-muted">
                    Adjust canvas coordinates for all {selectedSegmentIds.length} selected subtitle segment(s).
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                {/* Left: Drag Pad */}
                <div>
                    <PositionDragPad
                        compWidth={compW}
                        compHeight={compH}
                        position={firstPos}
                        isMixed={isMixedX || isMixedY}
                        onChange={(pos, isEnd) => handlePosChange(pos, isEnd)}
                    />
                </div>

                {/* Right: Numeric Inputs & Quick Presets */}
                <div className="space-y-5">
                    {/* Numeric X / Y */}
                    <div className="bg-black/30 border border-ae-border rounded-lg p-4 space-y-3">
                        <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider block">
                            Exact Coordinates (px)
                        </span>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="bg-ae-surface/60 border border-ae-border rounded p-2 flex items-center justify-between">
                                <span className="text-xs font-semibold text-ae-muted">X</span>
                                <div className="flex items-center gap-1">
                                    {isMixedX && <span className="text-[10px] text-amber-400 font-mono">Mixed</span>}
                                    <ScrubbableInput
                                        className="font-mono text-xs text-right text-ae-accent"
                                        value={Math.round(firstPos[0])}
                                        onDragStart={() => commitHistory('Change Caption X Position')}
                                        onChange={(val) => handleAxisChange(0, val)}
                                    />
                                </div>
                            </div>

                            <div className="bg-ae-surface/60 border border-ae-border rounded p-2 flex items-center justify-between">
                                <span className="text-xs font-semibold text-ae-muted">Y</span>
                                <div className="flex items-center gap-1">
                                    {isMixedY && <span className="text-[10px] text-amber-400 font-mono">Mixed</span>}
                                    <ScrubbableInput
                                        className="font-mono text-xs text-right text-ae-accent"
                                        value={Math.round(firstPos[1])}
                                        onDragStart={() => commitHistory('Change Caption Y Position')}
                                        onChange={(val) => handleAxisChange(1, val)}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Quick Alignment Presets */}
                    <div className="bg-black/30 border border-ae-border rounded-lg p-4 space-y-3">
                        <div className="flex items-center gap-1.5 text-2xs font-semibold text-ae-muted uppercase tracking-wider">
                            <AlignJustify className="w-3.5 h-3.5 text-ae-accent" />
                            <span>Quick Alignment Presets</span>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                            {ALIGN_PRESETS.map((preset) => (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => handlePosChange(preset.pos, true)}
                                    className="px-2 py-2 text-2xs bg-ae-surface border border-ae-border rounded hover:bg-ae-hover hover:border-ae-accent/40 text-ae-text transition-colors flex items-center justify-center text-center font-medium"
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
