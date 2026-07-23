import React from 'react'
import useStore from '../store/useStore'
import { getInterpolatedValue } from '../utils/interpolation'

const AlignBtn = ({ title, onClick, children }) => (
    <button
        title={title}
        onClick={onClick}
        className="w-7 h-7 flex items-center justify-center rounded hover:bg-ae-hover hover:text-white text-ae-muted transition-colors border border-transparent hover:border-ae-border"
    >
        {children}
    </button>
)

const IconAlignLeft = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="1" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="3" y="4" width="6" height="3" rx="0.5" />
        <rect x="3" y="9" width="9" height="3" rx="0.5" />
    </svg>
)

const IconAlignCenterH = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="7.25" y="1" width="1.5" height="14" rx="0.5" />
        <rect x="4" y="4" width="8" height="3" rx="0.5" />
        <rect x="2" y="9" width="12" height="3" rx="0.5" />
    </svg>
)

const IconAlignRight = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="13.5" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="7" y="4" width="6" height="3" rx="0.5" />
        <rect x="4" y="9" width="9" height="3" rx="0.5" />
    </svg>
)

const IconAlignTop = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="2" y="1" width="12" height="1.5" rx="0.5" />
        <rect x="4" y="3" width="3" height="6" rx="0.5" />
        <rect x="9" y="3" width="3" height="9" rx="0.5" />
    </svg>
)

const IconAlignCenterV = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="1" y="7.25" width="14" height="1.5" rx="0.5" />
        <rect x="4" y="4" width="3" height="8" rx="0.5" />
        <rect x="9" y="2" width="3" height="12" rx="0.5" />
    </svg>
)

const IconAlignBottom = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="2" y="13.5" width="12" height="1.5" rx="0.5" />
        <rect x="4" y="7" width="3" height="6" rx="0.5" />
        <rect x="9" y="4" width="3" height="9" rx="0.5" />
    </svg>
)

const IconDistLeft = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="1" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="13.5" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="5" y="5" width="3" height="6" rx="0.5" />
    </svg>
)

const IconDistTop = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="2" y="1" width="12" height="1.5" rx="0.5" />
        <rect x="2" y="13.5" width="12" height="1.5" rx="0.5" />
        <rect x="5" y="5" width="6" height="3" rx="0.5" />
    </svg>
)

export default function AlignPanel() {
    const assets = useStore(state => state.assets)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const selectedTrack = useStore(state => state.selectedTrack)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const currentTime = useStore(state => state.currentTime)
    const commitHistory = useStore(state => state.commitHistory)

    const compWidth = activeComp?.width || 1920
    const compHeight = activeComp?.height || 1080

    const alignSelected = (type) => {
        if (!activeComp || !selectedTrack) return

        // Save history for Undo
        commitHistory();

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id !== selectedTrack) return t

                // Get the current interpolated position so we only align the axis we want
                const oldProp = t.transform?.position;
                const newProp = typeof oldProp === 'number' || Array.isArray(oldProp)
                    ? { value: oldProp, keyframes: [] }
                    : { ...(oldProp || { value: [compWidth / 2, compHeight / 2], keyframes: [] }) };

                newProp.keyframes = newProp.keyframes || [];

                // Find where the element currently is at this exact frame
                const currentPos = getInterpolatedValue(newProp, currentTime) || [compWidth / 2, compHeight / 2];
                const pos = [...currentPos];

                switch (type) {
                    case 'left': pos[0] = 0; break
                    case 'centerH': pos[0] = compWidth / 2; break
                    case 'right': pos[0] = compWidth; break
                    case 'top': pos[1] = 0; break
                    case 'centerV': pos[1] = compHeight / 2; break
                    case 'bottom': pos[1] = compHeight; break
                }

                // Apply keyframe logic
                const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - currentTime) < 0.01);
                let targetObj = newProp;

                if (existingIdx >= 0) {
                    targetObj = newProp.keyframes[existingIdx];
                } else if (newProp.keyframes.length > 0) {
                    const newKf = {
                        id: 'k' + Date.now(),
                        time: currentTime,
                        value: [...currentPos], // Start from the current interpolated pos
                        easing: 'linear'
                    };
                    newProp.keyframes.push(newKf);
                    newProp.keyframes.sort((a, b) => a.time - b.time);
                    targetObj = newKf;
                }

                targetObj.value = pos;

                return {
                    ...t,
                    transform: {
                        ...t.transform,
                        position: newProp
                    }
                }
            })
        }))
    }

    const hasSelection = !!selectedTrack

    return (
        <div className="border-t border-ae-border shrink-0">
            {/* Panel Header */}
            <div className="flex items-center px-3 py-1.5 bg-ae-surface/50">
                <span className="text-[10px] font-semibold text-ae-muted tracking-widest uppercase">Align &amp; Distribute</span>
            </div>

            <div className="px-2 pb-3 pt-1.5 space-y-2.5">
                {/* Align to Composition label */}
                <div className="flex items-center gap-2">
                    <span className="text-[10px] text-ae-muted whitespace-nowrap">Align Layers to:</span>
                    <div className="text-[10px] bg-ae-hover border border-ae-border rounded px-2 py-0.5 text-ae-text select-none">
                        Composition
                    </div>
                </div>

                {/* Align buttons */}
                <div className="flex items-center gap-0.5">
                    <AlignBtn title="Align Left Edges to Comp" onClick={() => alignSelected('left')}>
                        <IconAlignLeft />
                    </AlignBtn>
                    <AlignBtn title="Align Centers Horizontally" onClick={() => alignSelected('centerH')}>
                        <IconAlignCenterH />
                    </AlignBtn>
                    <AlignBtn title="Align Right Edges to Comp" onClick={() => alignSelected('right')}>
                        <IconAlignRight />
                    </AlignBtn>

                    <div className="w-px bg-ae-border/60 mx-1 h-5" />

                    <AlignBtn title="Align Top Edges to Comp" onClick={() => alignSelected('top')}>
                        <IconAlignTop />
                    </AlignBtn>
                    <AlignBtn title="Align Centers Vertically" onClick={() => alignSelected('centerV')}>
                        <IconAlignCenterV />
                    </AlignBtn>
                    <AlignBtn title="Align Bottom Edges to Comp" onClick={() => alignSelected('bottom')}>
                        <IconAlignBottom />
                    </AlignBtn>
                </div>

                {/* Distribute */}
                <div>
                    <span className="text-[10px] text-ae-muted block mb-1">Distribute Layers:</span>
                    <div className="flex items-center gap-0.5">
                        <AlignBtn title="Distribute Left Edges" onClick={() => { }}>
                            <IconDistLeft />
                        </AlignBtn>
                        <AlignBtn title="Distribute Horizontally (Centers)" onClick={() => { }}>
                            <IconAlignCenterH />
                        </AlignBtn>
                        <AlignBtn title="Distribute Right Edges" onClick={() => { }}>
                            <IconAlignRight />
                        </AlignBtn>

                        <div className="w-px bg-ae-border/60 mx-1 h-5" />

                        <AlignBtn title="Distribute Top Edges" onClick={() => { }}>
                            <IconDistTop />
                        </AlignBtn>
                        <AlignBtn title="Distribute Vertically (Centers)" onClick={() => { }}>
                            <IconAlignCenterV />
                        </AlignBtn>
                        <AlignBtn title="Distribute Bottom Edges" onClick={() => { }}>
                            <IconAlignBottom />
                        </AlignBtn>
                    </div>
                </div>

                {!hasSelection && (
                    <p className="text-[9px] text-ae-muted/40 italic">Select a layer to enable alignment</p>
                )}
            </div>
        </div>
    )
}