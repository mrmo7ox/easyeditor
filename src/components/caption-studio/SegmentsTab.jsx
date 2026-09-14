import React, { useState } from 'react'
import useStore from '../../store/useStore'
import { Rows, CheckSquare, Square, Wand2, Layers, Check } from 'lucide-react'

export default function SegmentsTab() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const selectedSegmentIds = useStore(state => state.captionStudioSelectedSegmentIds || [])
    const lastGroupId = useStore(state => state.captionStudioLastGroupId)
    const setCaptionStudioSelection = useStore(state => state.setCaptionStudioSelection)
    const toggleCaptionStudioSegment = useStore(state => state.toggleCaptionStudioSegment)

    // Get all caption tracks
    const allCaptionTracks = activeComp?.tracks?.filter(t => t.isCaption) || []

    // Group tracks by captionGroupId
    const groupsMap = {}
    allCaptionTracks.forEach(t => {
        const grp = t.captionGroupId || 'ungrouped'
        if (!groupsMap[grp]) groupsMap[grp] = []
        groupsMap[grp].push(t)
    })

    const groupKeys = Object.keys(groupsMap)

    // Default active group to lastGroupId or first group
    const [activeGroupKey, setActiveGroupKey] = useState(() => {
        if (lastGroupId && groupsMap[lastGroupId]) return lastGroupId
        return groupKeys[0] || 'ungrouped'
    })

    const currentGroupTracks = groupsMap[activeGroupKey] || []

    const handleSelectAll = () => {
        const ids = currentGroupTracks.map(t => t.id)
        setCaptionStudioSelection(ids)
    }

    const handleClearSelection = () => {
        setCaptionStudioSelection([])
    }

    const formatTimecode = (seconds = 0) => {
        const mins = Math.floor(seconds / 60)
        const secs = Math.floor(seconds % 60)
        const ms = Math.floor((seconds % 1) * 100)
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`
    }

    return (
        <div className="h-full flex flex-col p-6 space-y-4 overflow-hidden select-none text-ae-text">
            {/* Header and Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-ae-text mb-1">
                        <Rows className="w-4 h-4 text-ae-accent" />
                        <span>Caption Segments & Timeline Selection</span>
                    </div>
                    <p className="text-xs text-ae-muted">
                        Select specific subtitle segments to apply targeted animations, styles, or spatial positions.
                    </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={handleSelectAll}
                        className="px-2.5 py-1.5 text-2xs bg-ae-surface border border-ae-border rounded hover:bg-ae-hover text-ae-text font-medium transition-colors"
                    >
                        Select All ({currentGroupTracks.length})
                    </button>
                    <button
                        type="button"
                        onClick={handleClearSelection}
                        className="px-2.5 py-1.5 text-2xs bg-ae-surface border border-ae-border rounded hover:bg-ae-hover text-ae-muted hover:text-ae-text font-medium transition-colors"
                    >
                        Clear Selection
                    </button>
                </div>
            </div>

            {/* Batch / Group Switcher (if multiple batches exist) */}
            {groupKeys.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 shrink-0">
                    <span className="text-2xs font-semibold text-ae-muted uppercase tracking-wider flex items-center gap-1">
                        <Layers size={12} /> Batches:
                    </span>
                    {groupKeys.map((grpKey, idx) => (
                        <button
                            key={grpKey}
                            type="button"
                            onClick={() => setActiveGroupKey(grpKey)}
                            className={`px-2.5 py-1 rounded-full text-2xs font-medium border transition-colors ${
                                activeGroupKey === grpKey
                                    ? 'bg-ae-accent text-white border-ae-accent'
                                    : 'bg-ae-surface border-ae-border text-ae-muted hover:text-ae-text'
                            }`}
                        >
                            Batch {idx + 1} ({groupsMap[grpKey].length})
                        </button>
                    ))}
                </div>
            )}

            {/* Segments List */}
            {currentGroupTracks.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-ae-muted border border-dashed border-ae-border rounded-lg">
                    <Rows className="w-8 h-8 mb-2 opacity-30 text-ae-accent" />
                    <span className="text-xs font-semibold mb-1">No Caption Tracks Found</span>
                    <span className="text-2xs">Generate subtitles from an audio or video track using the Generate tab.</span>
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto custom-scrollbar border border-ae-border rounded-lg bg-black/30 divide-y divide-white/5">
                    {currentGroupTracks.map((track, idx) => {
                        const isSelected = selectedSegmentIds.includes(track.id)
                        const rawClip = track.clips?.[0]
                        const clip = { start: rawClip?.start || 0, duration: rawClip?.duration || 1 }
                        const textContent = track.textOptions?.text || track.captionMeta?.sourceText || track.name || ''
                        const animPreset = track.captionMeta?.animationPresetId

                        return (
                            <div
                                key={track.id}
                                onClick={() => toggleCaptionStudioSegment(track.id)}
                                className={`px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                                    isSelected
                                        ? 'bg-ae-accent/15 border-l-2 border-l-ae-accent'
                                        : 'hover:bg-ae-hover/50'
                                }`}
                            >
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <div className="shrink-0 text-ae-accent">
                                        {isSelected ? (
                                            <CheckSquare className="w-4 h-4" />
                                        ) : (
                                            <Square className="w-4 h-4 text-ae-muted opacity-60" />
                                        )}
                                    </div>

                                    <div className="text-2xs font-mono text-ae-muted shrink-0 w-6">
                                        #{(track.captionSegmentIndex !== undefined ? track.captionSegmentIndex : idx) + 1}
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <div className="text-xs font-medium text-ae-text truncate">
                                            "{textContent}"
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                    {animPreset && (
                                        <div className="flex items-center gap-1 text-[10px] bg-ae-accent/20 text-ae-accent px-2 py-0.5 rounded font-mono font-medium">
                                            <Wand2 size={10} />
                                            <span>{animPreset}</span>
                                        </div>
                                    )}

                                    <div className="text-right text-2xs font-mono text-ae-muted">
                                        <div>{formatTimecode(clip.start)}</div>
                                        <div className="text-[10px] opacity-70">+{clip.duration.toFixed(2)}s</div>
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
