import React from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import { getInterpolatedTransform, getInterpolatedValue } from '../utils/interpolation'
import AlignPanel from './AlignPanel'

export default function RightInspector() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const selectedClip = useStore(state => state.selectedClip)
    const currentTime = useStore(state => state.currentTime)

    let selectedTrack = null
    let selectedClipData = null

    if (activeComp && selectedClip) {
        selectedTrack = activeComp.tracks?.find(t => t.id === selectedClip.trackId)
        if (selectedTrack) {
            selectedClipData = selectedTrack.clips?.find(c => c.id === selectedClip.clipId)
        }
    }

    const transform = getInterpolatedTransform(selectedTrack?.transform, currentTime)

    const updateTransform = (key, value) => {
        if (!selectedTrack) return;
        updateActiveComposition(comp => {
            const newTracks = comp.tracks.map(t => {
                if (t.id === selectedTrack.id) {
                    const oldProp = t.transform[key];
                    const newProp = typeof oldProp === 'number' || Array.isArray(oldProp)
                        ? { value: oldProp, keyframes: [] }
                        : { ...oldProp };

                    newProp.keyframes = newProp.keyframes || [];
                    const time = currentTime;
                    const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01);
                    let targetObj = newProp;

                    if (existingIdx >= 0) {
                        targetObj = newProp.keyframes[existingIdx];
                    } else if (newProp.keyframes.length > 0) {
                        const interpolated = getInterpolatedValue(newProp, time);
                        const newKf = {
                            id: 'k' + Date.now(),
                            time: time,
                            value: Array.isArray(interpolated) ? [...interpolated] : interpolated,
                            easing: 'linear'
                        };
                        newProp.keyframes.push(newKf);
                        newProp.keyframes.sort((a, b) => a.time - b.time);
                        targetObj = newKf;
                    }

                    targetObj.value = value;
                    return {
                        ...t,
                        transform: {
                            ...t.transform,
                            [key]: newProp
                        }
                    }
                }
                return t;
            })
            return { ...comp, tracks: newTracks }
        })
    }

    const handlePositionChange = (axis, val) => {
        const pos = [...(transform.position || [0, 0])];
        pos[axis] = Number(val);
        updateTransform('position', pos);
    }

    return (
        <aside className="w-full h-full border-l border-ae-border bg-ae-panel flex flex-col overflow-y-auto overflow-x-hidden">
            <div className="flex-1 overflow-y-auto">
                {!selectedTrack ? (
                    <div className="p-4 text-center text-ae-muted text-2xs">
                        Select a layer in the timeline to view properties.
                    </div>
                ) : (
                    <div className="p-2 space-y-4">
                        <div className="text-2xs text-ae-text font-semibold mb-2 pb-2 border-b border-ae-border">
                            {selectedTrack.name}
                        </div>
                        <div className="space-y-2">
                            <div className="flex items-center gap-1 cursor-pointer">
                                <span className="text-2xs text-ae-muted w-4 rotate-90"> </span>
                                <span className="text-2xs font-semibold text-ae-text">Transform</span>
                            </div>

                            <div className="pl-5 space-y-2">
                                <div className="flex items-center justify-between group">
                                    <span className="text-2xs text-ae-muted">Position</span>
                                    <div className="flex gap-1">
                                        <ScrubbableInput
                                            className="w-12 bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                            value={transform.position?.[0] ?? 960}
                                            onChange={(val) => handlePositionChange(0, val)}
                                        />
                                        <span className="text-ae-muted text-2xs">,</span>
                                        <ScrubbableInput
                                            className="w-12 bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                            value={transform.position?.[1] ?? 540}
                                            onChange={(val) => handlePositionChange(1, val)}
                                        />
                                    </div>
                                </div>

                                <div className="flex items-center justify-between group">
                                    <span className="text-2xs text-ae-muted flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 bg-ae-muted rounded-sm inline-block"></span>
                                        Scale
                                    </span>
                                    <div className="flex gap-1 items-center">
                                        <ScrubbableInput
                                            className="w-12 bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                            value={transform.scale ?? 100}
                                            onChange={(val) => updateTransform('scale', val)}
                                        />
                                        <span className="text-ae-muted text-2xs">%</span>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between group">
                                    <span className="text-2xs text-ae-muted flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 bg-ae-muted rounded-sm inline-block"></span>
                                        Rotation
                                    </span>
                                    <div className="flex gap-1 items-center">
                                        <span className="text-ae-muted text-2xs rotate-45 mr-1"> </span>
                                        <ScrubbableInput
                                            className="w-12 bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                            value={transform.rotation ?? 0}
                                            onChange={(val) => updateTransform('rotation', val)}
                                        />
                                        <span className="text-ae-muted text-2xs"> </span>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between group">
                                    <span className="text-2xs text-ae-muted flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 bg-ae-muted rounded-sm inline-block"></span>
                                        Opacity
                                    </span>
                                    <div className="flex gap-1 items-center">
                                        <ScrubbableInput
                                            className="w-12 bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                            value={transform.opacity ?? 100}
                                            onChange={(val) => updateTransform('opacity', val)}
                                        />
                                        <span className="text-ae-muted text-2xs">%</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            <div className="h-1/2 border-t border-ae-border bg-ae-panel flex flex-col">
                <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 shrink-0 panel-header">
                    <span className="text-2xs font-semibold text-ae-text">Character</span>
                </div>
                <div className="p-2 space-y-2 opacity-50 pointer-events-none text-2xs">
                    <div className="p-1 text-ae-muted text-center italic mt-4">Select a Text Layer to edit</div>
                </div>
            </div>
            <AlignPanel />
        </aside>
    )
}