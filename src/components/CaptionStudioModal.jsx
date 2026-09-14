import React from 'react'
import useStore from '../store/useStore'
import GenerateTab from './caption-studio/GenerateTab'
import SegmentsTab from './caption-studio/SegmentsTab'
import AnimateTab from './caption-studio/AnimateTab'
import StyleTab from './caption-studio/StyleTab'
import PositionTab from './caption-studio/PositionTab'
import { Sparkles, Rows, Wand2, Type, Move, X } from 'lucide-react'

export default function CaptionStudioModal() {
    const showCaptionStudio = useStore(state => state.showCaptionStudio)
    const closeCaptionStudio = useStore(state => state.closeCaptionStudio)
    const activeTab = useStore(state => state.captionStudioActiveTab)
    const setTab = useStore(state => state.setCaptionStudioTab)
    const selectedSegmentIds = useStore(state => state.captionStudioSelectedSegmentIds || [])
    const lastGroupId = useStore(state => state.captionStudioLastGroupId)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)

    if (!showCaptionStudio) return null

    // Count caption tracks in active batch
    const allCaptionTracks = activeComp?.tracks?.filter(t => t.isCaption) || []
    const currentBatchTracks = allCaptionTracks.filter(t => t.captionGroupId === lastGroupId)
    const batchCount = currentBatchTracks.length > 0 ? currentBatchTracks.length : allCaptionTracks.length

    const hasCaptions = allCaptionTracks.length > 0
    const hasSelection = selectedSegmentIds.length > 0

    const TABS = [
        {
            id: 'generate',
            label: 'Generate',
            icon: <Sparkles size={15} />,
            disabled: false,
            badge: null
        },
        {
            id: 'segments',
            label: 'Segments',
            icon: <Rows size={15} />,
            disabled: !hasCaptions,
            badge: hasCaptions ? batchCount : null
        },
        {
            id: 'animate',
            label: 'Animate',
            icon: <Wand2 size={15} />,
            disabled: !hasSelection,
            tooltip: !hasSelection ? 'Select at least one caption segment' : null
        },
        {
            id: 'style',
            label: 'Style',
            icon: <Type size={15} />,
            disabled: !hasSelection,
            tooltip: !hasSelection ? 'Select at least one caption segment' : null
        },
        {
            id: 'position',
            label: 'Position',
            icon: <Move size={15} />,
            disabled: !hasSelection,
            tooltip: !hasSelection ? 'Select at least one caption segment' : null
        }
    ]

    return (
        <div className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-ae-panel border border-ae-border rounded-xl shadow-2xl w-[880px] max-w-[95vw] h-[640px] max-h-[90vh] flex flex-col overflow-hidden text-ae-text animate-in fade-in zoom-in-95 duration-150">
                {/* Header */}
                <div className="h-12 px-5 bg-ae-surface border-b border-ae-border flex items-center justify-between shrink-0 select-none">
                    <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-lg bg-ae-accent/20 border border-ae-accent/30 flex items-center justify-center text-ae-accent shadow-sm">
                            <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                            <span className="font-semibold text-xs text-ae-text">Caption Studio</span>
                            <span className="text-[10px] text-ae-muted ml-2 font-mono">Auto-Generate & Style Subtitles</span>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={closeCaptionStudio}
                        className="w-7 h-7 rounded-md flex items-center justify-center text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                        title="Close Caption Studio (Esc)"
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Body: Left Tab Rail + Right Content Pane */}
                <div className="flex-1 flex min-h-0 overflow-hidden">
                    {/* Left Tab Rail */}
                    <div className="w-44 bg-black/30 border-r border-ae-border flex flex-col py-3 px-2 gap-1 shrink-0 select-none">
                        {TABS.map((tab) => {
                            const isActive = activeTab === tab.id
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    disabled={tab.disabled}
                                    onClick={() => setTab(tab.id)}
                                    title={tab.tooltip || tab.label}
                                    className={`w-full h-9 px-3 rounded-md flex items-center justify-between text-xs font-medium transition-all ${
                                        isActive
                                            ? 'bg-ae-accent/15 text-ae-accent border-l-2 border-ae-accent font-semibold'
                                            : tab.disabled
                                            ? 'text-ae-muted/40 cursor-not-allowed opacity-50'
                                            : 'text-ae-muted hover:bg-ae-hover hover:text-ae-text'
                                    }`}
                                >
                                    <div className="flex items-center gap-2.5">
                                        <span className={isActive ? 'text-ae-accent' : 'text-ae-muted'}>
                                            {tab.icon}
                                        </span>
                                        <span>{tab.label}</span>
                                    </div>

                                    {tab.badge !== null && tab.badge !== undefined && (
                                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                                            isActive ? 'bg-ae-accent/20 text-ae-accent' : 'bg-ae-surface text-ae-muted'
                                        }`}>
                                            {tab.badge}
                                        </span>
                                    )}
                                </button>
                            )
                        })}
                    </div>

                    {/* Right Content Pane */}
                    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-ae-panel overflow-hidden">
                        {activeTab === 'generate' && <GenerateTab />}
                        {activeTab === 'segments' && <SegmentsTab />}
                        {activeTab === 'animate' && <AnimateTab />}
                        {activeTab === 'style' && <StyleTab />}
                        {activeTab === 'position' && <PositionTab />}
                    </div>
                </div>

                {/* Footer */}
                <div className="h-12 px-5 bg-ae-surface border-t border-ae-border flex items-center justify-between shrink-0 select-none">
                    <div className="text-2xs font-medium text-ae-muted">
                        {activeTab !== 'generate' && (
                            <span>
                                <strong className="text-ae-accent font-mono">{selectedSegmentIds.length}</strong> segment(s) selected
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={closeCaptionStudio}
                            className="px-4 py-1.5 text-xs bg-ae-surface hover:bg-ae-hover border border-ae-border rounded-md text-ae-text font-medium transition-colors"
                        >
                            Close
                        </button>
                        <button
                            type="button"
                            onClick={closeCaptionStudio}
                            className="px-4 py-1.5 text-xs bg-ae-accent hover:bg-ae-accent/90 text-white rounded-md font-semibold shadow transition-colors"
                        >
                            Done
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}
