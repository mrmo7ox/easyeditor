import React from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import { getInterpolatedTransform, getInterpolatedValue } from '../utils/interpolation'
import AlignPanel from './AlignPanel'
import { getAllEffects } from '../text-effects'

export default function EffectControls() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const updateTextProperty = useStore(state => state.updateTextProperty)
    const addTrackEffect = useStore(state => state.addTrackEffect)
    const removeTrackEffect = useStore(state => state.removeTrackEffect)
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

    const handleScaleChange = (axis, val) => {
        let currentScale = transform.scale ?? [100, 100];
        if (typeof currentScale === 'number') currentScale = [currentScale, currentScale];
        const sc = [...currentScale];
        sc[axis] = Number(val);
        updateTransform('scale', sc);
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
                                            value={Array.isArray(transform.scale) ? (transform.scale[0] ?? 100) : (transform.scale ?? 100)}
                                            onChange={(val) => handleScaleChange(0, val)}
                                        />
                                        <span className="text-ae-muted text-2xs">,</span>
                                        <ScrubbableInput
                                            className="w-12 bg-transparent text-ae-accent font-mono text-2xs text-right outline-none"
                                            value={Array.isArray(transform.scale) ? (transform.scale[1] ?? 100) : (transform.scale ?? 100)}
                                            onChange={(val) => handleScaleChange(1, val)}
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
            <div className="flex-1 border-t border-ae-border bg-ae-panel flex flex-col overflow-y-auto">
                <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 shrink-0 panel-header sticky top-0 z-10">
                    <span className="text-2xs font-semibold text-ae-text">Character & Effects</span>
                </div>
                {selectedTrack && selectedTrack.type === 'text' ? (
                    <div className="p-2 space-y-4 text-2xs overflow-y-auto pb-8 custom-scrollbar">
                        {/* Text Property Inputs */}
                        <div className="space-y-2">
                            <textarea 
                                className="w-full bg-black/40 text-ae-text border border-ae-border rounded p-1 outline-none focus:border-ae-accent"
                                rows="3"
                                value={selectedTrack.textOptions?.text || ''}
                                onChange={(e) => updateTextProperty(selectedTrack.id, 'text', e.target.value)}
                                placeholder="Enter text..."
                            />
                            
                            <div className="flex items-center justify-between">
                                <span className="text-ae-muted">Font Family</span>
                                <input 
                                    className="w-24 bg-black/40 border border-ae-border rounded px-1 outline-none text-right"
                                    value={selectedTrack.textOptions?.fontFamily || 'Arial'}
                                    onChange={(e) => updateTextProperty(selectedTrack.id, 'fontFamily', e.target.value)}
                                />
                            </div>
                            
                            <div className="flex items-center justify-between">
                                <span className="text-ae-muted">Size</span>
                                <ScrubbableInput 
                                    className="w-16 bg-black/40 border border-ae-border rounded px-1 outline-none text-right text-ae-accent font-mono"
                                    value={selectedTrack.textOptions?.fontSize || 100}
                                    onChange={(val) => updateTextProperty(selectedTrack.id, 'fontSize', val)}
                                />
                            </div>
                            
                            <div className="flex items-center justify-between">
                                <span className="text-ae-muted">Fill Color</span>
                                <input 
                                    type="color"
                                    className="w-16 h-5 bg-transparent border-none outline-none cursor-pointer"
                                    value={selectedTrack.textOptions?.fillColor || '#ffffff'}
                                    onChange={(e) => updateTextProperty(selectedTrack.id, 'fillColor', e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="border-t border-white/10 pt-2 mt-4 space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="font-semibold text-ae-text">Effects</span>
                            </div>
                            
                            {(selectedTrack.effects || []).map((effect, idx) => (
                                <div key={effect.instanceId || idx} className="bg-black/20 border border-white/5 p-2 rounded relative group">
                                    <button 
                                        className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 text-ae-muted hover:text-red-400"
                                        onClick={() => removeTrackEffect(selectedTrack.id, effect.instanceId)}
                                        title="Remove Effect"
                                    >✕</button>
                                    <div className="font-semibold mb-2">{effect.name}</div>
                                    <div className="space-y-1">
                                        {effect.controls.map(ctrl => (
                                            <div key={ctrl.id} className="flex justify-between items-center pl-2">
                                                <span className="text-ae-muted">{ctrl.label}</span>
                                                <ScrubbableInput 
                                                    className="w-12 bg-transparent text-ae-accent font-mono text-right outline-none"
                                                    value={transform[`effect_${effect.instanceId}_${ctrl.id}`] ?? ctrl.default}
                                                    onChange={(val) => updateTransform(`effect_${effect.instanceId}_${ctrl.id}`, val)}
                                                />
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : (
                    <div className="p-2 space-y-2 opacity-50 pointer-events-none text-2xs flex-1">
                        <div className="p-1 text-ae-muted text-center italic mt-4">Select a Text Layer to edit</div>
                    </div>
                )}
            </div>
            <AlignPanel />
        </aside>
    )
}