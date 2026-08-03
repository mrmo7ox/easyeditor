import React, { useState } from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import { getInterpolatedTransform, getInterpolatedValue } from '../utils/interpolation'
import { Sliders, Trash2, Sparkles, Volume2, VolumeX, Move, Link, Unlink } from 'lucide-react'

export default function EffectControls() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const removeTrackEffect = useStore(state => state.removeTrackEffect)
    const selectedClip = useStore(state => state.selectedClip)
    const currentTime = useStore(state => state.currentTime)

    const [lockScaleRatio, setLockScaleRatio] = useState(true)

    let selectedTrack = null
    if (activeComp && selectedClip) {
        selectedTrack = activeComp.tracks?.find(t => t.id === selectedClip.trackId)
    }

    const transform = getInterpolatedTransform(selectedTrack?.transform, currentTime)

    const updateTransform = (key, value) => {
        if (!selectedTrack) return;
        updateActiveComposition(comp => {
            const newTracks = comp.tracks.map(t => {
                if (t.id === selectedTrack.id) {
                    const oldProp = t.transform?.[key];
                    let newProp;
                    if (typeof oldProp === 'object' && oldProp !== null && 'value' in oldProp) {
                        newProp = { ...oldProp, keyframes: [...(oldProp.keyframes || [])] };
                    } else {
                        newProp = { value: oldProp ?? value, keyframes: [] };
                    }

                    const time = currentTime;
                    const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01);

                    if (existingIdx >= 0) {
                        newProp.keyframes[existingIdx] = { ...newProp.keyframes[existingIdx], value };
                    } else if (newProp.keyframes.length > 0) {
                        const newKf = {
                            id: 'k' + Date.now() + Math.random(),
                            time: time,
                            value: Array.isArray(value) ? [...value] : value,
                            easing: 'linear'
                        };
                        newProp.keyframes.push(newKf);
                        newProp.keyframes.sort((a, b) => a.time - b.time);
                    } else {
                        newProp.value = value;
                    }

                    return {
                        ...t,
                        transform: {
                            ...t.transform,
                            [key]: newProp
                        }
                    };
                }
                return t;
            });
            return { ...comp, tracks: newTracks };
        });
    };

    const toggleKeyframe = (key) => {
        if (!selectedTrack) return;
        const val = transform[key] ?? 0;

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === selectedTrack.id) {
                    const existingProp = typeof t.transform[key] === 'object' && t.transform[key] !== null
                        ? t.transform[key]
                        : { value: val, keyframes: [] };
                    const kfs = [...(existingProp.keyframes || [])];
                    const existingIdx = kfs.findIndex(k => Math.abs(k.time - currentTime) < 0.01);

                    if (existingIdx >= 0) {
                        kfs.splice(existingIdx, 1);
                    } else {
                        kfs.push({
                            id: 'k' + Date.now(),
                            time: currentTime,
                            value: Array.isArray(val) ? [...val] : val,
                            easing: 'linear'
                        });
                        kfs.sort((a, b) => a.time - b.time);
                    }

                    return {
                        ...t,
                        transform: {
                            ...t.transform,
                            [key]: { ...existingProp, keyframes: kfs }
                        }
                    };
                }
                return t;
            })
        }));
    };

    const effects = selectedTrack?.effects || []

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col overflow-y-auto overflow-x-hidden text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0 panel-header sticky top-0 z-10">
                <Sliders className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                <span className="text-2xs font-semibold">Effect Controls</span>
            </div>

            {!selectedTrack ? (
                <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-ae-muted text-2xs opacity-70">
                    <Sliders className="w-8 h-8 mb-2 opacity-30" />
                    <span>Select a layer in the timeline to view its effects</span>
                </div>
            ) : (
                <div className="p-3 space-y-4 text-2xs overflow-y-auto custom-scrollbar flex-1">
                    <div className="text-2xs font-semibold pb-2 border-b border-ae-border flex items-center justify-between">
                        <span className="truncate">{selectedTrack.name}</span>
                        <span className="text-[10px] text-ae-muted font-mono">{effects.length} Effect{effects.length !== 1 ? 's' : ''}</span>
                    </div>

                    {selectedTrack.type === 'shape' && (() => {
                        const shapeClip = selectedTrack.clips?.[0] || {};
                        const currentFill = shapeClip.fill || '#ffab40';
                        const currentStroke = shapeClip.stroke || '#ffffff';
                        const currentStrokeWidth = shapeClip.strokeWidth ?? 0;

                        const updateShapeProp = (key, val) => {
                            updateActiveComposition(comp => ({
                                ...comp,
                                tracks: comp.tracks.map(t => {
                                    if (t.id === selectedTrack.id) {
                                        return {
                                            ...t,
                                            clips: (t.clips || []).map(c => ({ ...c, [key]: val }))
                                        };
                                    }
                                    return t;
                                })
                            }));
                        };

                        return (
                            <div className="bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-2">
                                <div className="font-semibold text-ae-text text-xs pb-1 border-b border-white/10 flex items-center gap-1.5">
                                    <span className="text-ae-accent font-bold">★</span> Shape Options
                                </div>
                                <div className="space-y-2 pt-1">
                                    <div className="flex justify-between items-center text-2xs">
                                        <span className="text-ae-muted">Fill Color</span>
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="color"
                                                className="w-5 h-5 bg-transparent rounded border border-ae-border cursor-pointer"
                                                value={currentFill}
                                                onChange={(e) => updateShapeProp('fill', e.target.value)}
                                            />
                                            <span className="font-mono text-[10px] text-ae-muted">{currentFill}</span>
                                        </div>
                                    </div>
                                    <div className="flex justify-between items-center text-2xs">
                                        <span className="text-ae-muted">Stroke Color</span>
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="color"
                                                className="w-5 h-5 bg-transparent rounded border border-ae-border cursor-pointer"
                                                value={currentStroke}
                                                onChange={(e) => updateShapeProp('stroke', e.target.value)}
                                            />
                                            <span className="font-mono text-[10px] text-ae-muted">{currentStroke}</span>
                                        </div>
                                    </div>
                                    <div className="flex justify-between items-center text-2xs">
                                        <span className="text-ae-muted">Stroke Width (px)</span>
                                        <ScrubbableInput
                                            className="w-14 bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-right outline-none focus:border-ae-accent"
                                            value={currentStrokeWidth}
                                            onChange={(val) => updateShapeProp('strokeWidth', Math.max(0, val))}
                                        />
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {/* Audio Options Section */}
                    {selectedTrack && (selectedTrack.type === 'audio' || selectedTrack.type === 'video' || selectedTrack.type === 'composition' || selectedTrack.transform?.volume !== undefined || selectedTrack.clips?.some(c => {
                        const a = assets.find(ass => ass.id === c.assetId);
                        return a && (a.type === 'audio' || a.type === 'video' || a.type === 'composition');
                    })) && (() => {
                        const volumeProp = selectedTrack?.transform?.volume;
                        const hasVolumeKf = volumeProp?.keyframes?.some(k => Math.abs(k.time - currentTime) < 0.01);
                        const isVolumeAnimated = (volumeProp?.keyframes?.length || 0) > 0;
                        const currentVolume = transform.volume ?? 100;
                        const isMuted = selectedTrack?.audioEnabled === false;

                        const toggleAudioEnabled = () => {
                            updateActiveComposition(comp => ({
                                ...comp,
                                tracks: comp.tracks.map(t => t.id === selectedTrack.id ? { ...t, audioEnabled: t.audioEnabled === false ? true : false } : t)
                            }));
                        };

                        return (
                            <div className="bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-2">
                                <div className="font-semibold text-ae-text text-xs pb-1 border-b border-white/10 flex items-center justify-between">
                                    <div className="flex items-center gap-1.5">
                                        <Volume2 className="w-3.5 h-3.5 text-green-400" />
                                        <span className="text-white font-bold">Audio Options</span>
                                    </div>
                                    <button
                                        onClick={toggleAudioEnabled}
                                        type="button"
                                        className={`px-2 py-0.5 rounded text-[10px] flex items-center gap-1 font-mono transition-colors ${
                                            isMuted ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'bg-green-500/20 text-green-400 border border-green-500/40'
                                        }`}
                                    >
                                        {isMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                                        {isMuted ? 'Muted' : 'Enabled'}
                                    </button>
                                </div>
                                <div className="space-y-2 pt-1">
                                    <div className="flex justify-between items-center text-2xs group/ctrl">
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => toggleKeyframe('volume')}
                                                title={hasVolumeKf ? "Remove Volume Keyframe" : "Add Volume Keyframe"}
                                                className={`text-[10px] transition-colors ${
                                                    hasVolumeKf ? 'text-ae-accent font-bold scale-110' : isVolumeAnimated ? 'text-blue-400 hover:text-white' : 'text-ae-muted/30 group-hover/ctrl:text-ae-muted'
                                                }`}
                                            >
                                                {hasVolumeKf || isVolumeAnimated ? '◆' : '◇'}
                                            </button>
                                            <span className="text-ae-muted">Volume (%)</span>
                                        </div>
                                        <ScrubbableInput
                                            className="w-16 bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-right outline-none focus:border-ae-accent"
                                            value={currentVolume}
                                            onChange={(val) => updateTransform('volume', Math.max(0, val))}
                                        />
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {effects.length === 0 ? (
                        <div className="p-4 text-center text-ae-muted text-2xs bg-black/20 rounded border border-ae-border/40 my-4 space-y-1">
                            <Sparkles className="w-5 h-5 mx-auto opacity-40 mb-1" />
                            <div>No effects applied to this layer</div>
                            <div className="text-[10px] opacity-60">Drag an effect from the Effects Browser onto this layer to add it</div>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {effects.map((effect, idx) => (
                                <div key={effect.instanceId || idx} className="bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-2 relative group hover:border-ae-accent/60 transition-colors">
                                    <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                                        <span className="font-semibold text-ae-text text-xs flex items-center gap-1.5">
                                            <Sparkles className="w-3 h-3 text-ae-accent" />
                                            {effect.name}
                                        </span>
                                        <button
                                            className="text-ae-muted hover:text-red-400 p-0.5 rounded transition-colors"
                                            onClick={() => removeTrackEffect(selectedTrack.id, effect.instanceId)}
                                            title="Remove Effect"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                    <div className="space-y-1.5 pt-1">
                                        {(effect.controls || []).map(ctrl => {
                                            const paramKey = `effect_${effect.instanceId}_${ctrl.id}`;
                                            const prop = selectedTrack?.transform?.[paramKey];
                                            const hasKf = prop?.keyframes?.some(k => Math.abs(k.time - currentTime) < 0.01);
                                            const isAnimated = (prop?.keyframes?.length || 0) > 0;

                                            return (
                                                <div key={ctrl.id} className="flex justify-between items-center pl-1 text-2xs group/ctrl">
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            onClick={() => toggleKeyframe(paramKey)}
                                                            title={hasKf ? "Remove Keyframe at Current Time" : "Add Keyframe at Current Time"}
                                                            className={`text-[10px] transition-colors ${
                                                                hasKf ? 'text-ae-accent font-bold scale-110' : isAnimated ? 'text-blue-400 hover:text-white' : 'text-ae-muted/30 group-hover/ctrl:text-ae-muted'
                                                            }`}
                                                        >
                                                            {hasKf || isAnimated ? '◆' : '◇'}
                                                        </button>
                                                        <span className="text-ae-muted">{ctrl.label}</span>
                                                    </div>
                                                    {ctrl.type === 'color' ? (
                                                        <div className="flex items-center gap-1">
                                                            <input
                                                                type="color"
                                                                value={transform[paramKey] ?? ctrl.default ?? '#000000'}
                                                                onChange={(e) => updateTransform(paramKey, e.target.value)}
                                                                className="w-5 h-5 rounded border border-ae-border bg-transparent cursor-pointer p-0"
                                                            />
                                                            <span className="font-mono text-[10px] text-ae-accent">{transform[paramKey] ?? ctrl.default ?? '#000000'}</span>
                                                        </div>
                                                    ) : ctrl.type === 'select' ? (
                                                        <select
                                                            className="w-20 bg-black/40 border border-ae-border rounded px-1 py-0.5 text-ae-accent font-mono text-2xs outline-none focus:border-ae-accent cursor-pointer"
                                                            value={transform[paramKey] ?? ctrl.default ?? 'out'}
                                                            onChange={(e) => updateTransform(paramKey, e.target.value)}
                                                        >
                                                            {(ctrl.options || ['out', 'in', 'in-out']).map(opt => (
                                                                <option key={opt} value={opt}>{opt}</option>
                                                            ))}
                                                        </select>
                                                    ) : ctrl.type === 'checkbox' ? (
                                                        <input
                                                            type="checkbox"
                                                            checked={!!(transform[paramKey] ?? ctrl.default)}
                                                            onChange={(e) => updateTransform(paramKey, e.target.checked ? 1 : 0)}
                                                            className="accent-ae-accent w-3.5 h-3.5 cursor-pointer"
                                                        />
                                                    ) : (
                                                        <ScrubbableInput
                                                            className="w-14 bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-right outline-none focus:border-ae-accent"
                                                            value={transform[paramKey] ?? ctrl.default}
                                                            onChange={(val) => updateTransform(paramKey, val)}
                                                        />
                                                    )}
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </aside>
    )
}