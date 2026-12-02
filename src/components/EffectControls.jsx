import React, { useState } from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import ModelControls from './ModelControls'
import LayerSourcePicker from './LayerSourcePicker'
import { getEffectControls } from '../effects/effectControls'
import { isParticleSourceCandidate } from '../engine/particleSources'
import { getInterpolatedTransform, findKeyframeIndexAtTime } from '../utils/interpolation'
import { Sliders, Trash2, Sparkles, Volume2, VolumeX, ChevronDown, ChevronRight, Gauge, Rewind, Copy, Clipboard, RotateCcw } from 'lucide-react'

export default function EffectControls() {
    const commitHistory = useStore(state => state.commitHistory)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const removeTrackEffect = useStore(state => state.removeTrackEffect)
    const selectedClip = useStore(state => state.selectedClip)
    const selectedTrackId = useStore(state => state.selectedTrack)
    const selectedTrackIds = useStore(state => state.selectedTrackIds || [])
    const currentTime = useStore(state => state.currentTime)
    const selectedEffect = useStore(state => state.selectedEffect)
    const clipboardEffects = useStore(state => state.clipboardEffects)
    const selectEffect = useStore(state => state.selectEffect)
    const copyTrackEffects = useStore(state => state.copyTrackEffects)
    const pasteTrackEffects = useStore(state => state.pasteTrackEffects)
    const resetLayerEffects = useStore(state => state.resetLayerEffects)

    const [expandedEffects, setExpandedEffects] = useState({})

    const toggleEffectExpand = (effectName) => {
        setExpandedEffects(prev => ({
            ...prev,
            [effectName]: !prev[effectName]
        }))
    }

    let selectedTracks = []
    if (activeComp && activeComp.tracks) {
        if (selectedTrackIds.length > 1) {
            selectedTracks = activeComp.tracks.filter(t => selectedTrackIds.includes(t.id))
        } else if (selectedTrackIds.length === 1) {
            const single = activeComp.tracks.find(t => t.id === selectedTrackIds[0])
            if (single) selectedTracks = [single]
        } else if (selectedClip) {
            const clipTrack = activeComp.tracks.find(t => t.id === selectedClip.trackId)
            if (clipTrack) selectedTracks = [clipTrack]
        } else if (selectedTrackId) {
            const single = activeComp.tracks.find(t => t.id === selectedTrackId)
            if (single) selectedTracks = [single]
        }
    }

    const updateTracksTransformProperty = useStore(state => state.updateTracksTransformProperty)

    const updateTrackTransform = (targetTrack, key, value, skipCommit = false) => {
        if (!targetTrack) return;
        const label = !skipCommit ? (
            key === 'opacity' ? 'Change Opacity'
            : key === 'position' ? 'Change Position'
            : key === 'scale' ? 'Change Scale'
            : key === 'rotation' ? 'Change Rotation'
            : key === 'volume' ? 'Change Volume'
            : key === 'anchorPoint' ? 'Change Anchor Point'
            : key && key.startsWith('effect_') ? 'Change Effect Parameter'
            : `Change ${key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Transform'}`
        ) : null;
        updateTracksTransformProperty([targetTrack.id], key, value, { commitLabel: label });
    };

    const toggleTrackKeyframe = (targetTrack, key) => {
        if (!targetTrack) return;
        commitHistory('Toggle Keyframe');
        const transformValues = getInterpolatedTransform(targetTrack.transform, currentTime);
        const val = transformValues[key] ?? 0;

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === targetTrack.id) {
                    const existingProp = typeof t.transform[key] === 'object' && t.transform[key] !== null
                        ? t.transform[key]
                        : { value: val, keyframes: [] };
                    const kfs = [...(existingProp.keyframes || [])];
                    const existingIdx = findKeyframeIndexAtTime(kfs, currentTime);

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

    const renderShapeOptions = (track) => {
        if (track.type !== 'shape') return null;
        const shapeClip = track.clips?.[0] || {};
        const currentFill = shapeClip.fill || '#ffab40';
        const currentStroke = shapeClip.stroke || '#ffffff';
        const currentStrokeWidth = shapeClip.strokeWidth ?? 0;

        const updateShapeProp = (key, val, skipCommit = false) => {
            if (!skipCommit) {
                commitHistory('Edit Shape Style');
            }
            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    if (t.id === track.id) {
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
            <div className="bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-2 mb-3">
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
                                onFocus={() => commitHistory('Edit Shape Fill')}
                                onChange={(e) => updateShapeProp('fill', e.target.value, true)}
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
                                onFocus={() => commitHistory('Edit Shape Stroke')}
                                onChange={(e) => updateShapeProp('stroke', e.target.value, true)}
                            />
                            <span className="font-mono text-[10px] text-ae-muted">{currentStroke}</span>
                        </div>
                    </div>
                    <div className="flex justify-between items-center text-2xs">
                        <span className="text-ae-muted">Stroke Width (px)</span>
                        <ScrubbableInput
                            className="w-14 bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-right outline-none focus:border-ae-accent"
                            value={currentStrokeWidth}
                            onDragStart={() => commitHistory('Edit Shape Style')}
                            onChange={(val) => updateShapeProp('strokeWidth', Math.max(0, val), true)}
                        />
                    </div>
                </div>
            </div>
        );
    };

    const renderAudioOptions = (track) => {
        const hasAudioCapability = track.type === 'audio' || track.type === 'video' || track.type === 'composition' || track.clips?.some(c => {
            const a = assets.find(ass => ass.id === c.assetId);
            return a && (a.type === 'audio' || a.type === 'video' || a.type === 'composition');
        });

        if (!hasAudioCapability) return null;

        const transformValues = getInterpolatedTransform(track.transform, currentTime);
        const volumeProp = track.transform?.volume;
        const hasVolumeKf = findKeyframeIndexAtTime(volumeProp?.keyframes, currentTime) >= 0;
        const isVolumeAnimated = (volumeProp?.keyframes?.length || 0) > 0;
        const currentVolume = transformValues.volume ?? 100;
        const isMuted = track.audioEnabled === false;

        const toggleAudioEnabled = () => {
                commitHistory('Toggle Mute');
                updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => t.id === track.id ? { ...t, audioEnabled: t.audioEnabled === false ? true : false } : t)
            }));
        };

        return (
            <div className="bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-2 mb-3">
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
                                onClick={() => toggleTrackKeyframe(track, 'volume')}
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
                            onDragStart={() => commitHistory('Change Volume')}
                            onChange={(val) => updateTrackTransform(track, 'volume', Math.max(0, val), true)}
                        />
                    </div>
                </div>
            </div>
        );
    };

    const renderSpeedOptions = (track) => {
        const hasTimeCapability = track.type === 'audio' || track.type === 'video' || track.type === 'composition' || track.clips?.some(c => {
            const a = assets.find(ass => ass.id === c.assetId);
            return a && (a.type === 'audio' || a.type === 'video' || a.type === 'composition');
        });

        if (!hasTimeCapability) return null;

        const transformValues = getInterpolatedTransform(track.transform, currentTime);
        const speedProp = track.transform?.speed;
        const hasSpeedKf = findKeyframeIndexAtTime(speedProp?.keyframes, currentTime) >= 0;
        const isSpeedAnimated = (speedProp?.keyframes?.length || 0) > 0;
        const currentSpeed = transformValues.speed ?? 100;
        const isReversed = track.reverse === true;

        const toggleReverse = () => {
            commitHistory('Toggle Reverse');
            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => t.id === track.id ? { ...t, reverse: !t.reverse } : t)
            }));
        };

        return (
            <div className="bg-black/30 border border-ae-border/60 rounded p-2.5 space-y-2 mb-3">
                <div className="font-semibold text-ae-text text-xs pb-1 border-b border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                        <Gauge className="w-3.5 h-3.5 text-purple-400" />
                        <span className="text-white font-bold">Speed & Time</span>
                    </div>
                    <button
                        onClick={toggleReverse}
                        type="button"
                        title={isReversed ? "Playing in Reverse" : "Play Forward"}
                        className={`px-2 py-0.5 rounded text-[10px] flex items-center gap-1 font-mono transition-colors ${
                            isReversed ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-ae-surface text-ae-muted border border-ae-border'
                        }`}
                    >
                        <Rewind className="w-3 h-3" />
                        {isReversed ? 'Reversed' : 'Reverse'}
                    </button>
                </div>
                <div className="space-y-2 pt-1">
                    <div className="flex justify-between items-center text-2xs group/ctrl">
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => toggleTrackKeyframe(track, 'speed')}
                                title={hasSpeedKf ? "Remove Speed Keyframe" : "Add Speed Keyframe"}
                                className={`text-[10px] transition-colors ${
                                    hasSpeedKf ? 'text-ae-accent font-bold scale-110' : isSpeedAnimated ? 'text-blue-400 hover:text-white' : 'text-ae-muted/30 group-hover/ctrl:text-ae-muted'
                                }`}
                            >
                                {hasSpeedKf || isSpeedAnimated ? '◆' : '◇'}
                            </button>
                            <span className="text-ae-muted">Speed (%)</span>
                        </div>
                        <ScrubbableInput
                            className="w-16 bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-right outline-none focus:border-ae-accent"
                            value={currentSpeed}
                            onDragStart={() => commitHistory('Change Speed')}
                            onChange={(val) => updateTrackTransform(track, 'speed', Math.max(1, val), true)}
                        />
                    </div>
                    {(currentSpeed !== 100 || isReversed) && (
                        <div className="text-[10px] text-ae-muted/70 italic pt-0.5">
                            Audio is muted on this layer while sped up or reversed.
                        </div>
                    )}
                </div>
            </div>
        );
    };

    const renderEffectsList = (track) => {
        const effects = track.effects || [];
        const transformValues = getInterpolatedTransform(track.transform, currentTime);

        if (effects.length === 0) {
            return (
                <div className="p-3 text-center text-ae-muted text-2xs bg-black/20 rounded border border-ae-border/40 my-2 space-y-1">
                    <Sparkles className="w-4 h-4 mx-auto opacity-40 mb-1" />
                    <div>No effects applied to this layer</div>
                </div>
            );
        }

        return (
            <div className="space-y-3">
                {effects.map((effect, idx) => {
                    const isExpanded = !!expandedEffects[effect.name];
                    const isSelected = selectedEffect?.trackId === track.id && selectedEffect?.instanceId === String(effect.instanceId);
                    return (
                        <div key={effect.instanceId || idx} className={`bg-black/30 border rounded p-2.5 relative group hover:border-ae-accent/60 transition-colors ${isSelected ? 'border-ae-accent' : 'border-ae-border/60'}`}>
                            <div className={`flex items-center justify-between ${isExpanded ? 'pb-1.5 border-b border-white/10' : ''}`}>
                                <button
                                    type="button"
                                    onClick={() => { toggleEffectExpand(effect.name); selectEffect(track.id, effect.instanceId); }}
                                    title="Click to select (Ctrl+C copies the selected effect)"
                                    className="font-semibold text-ae-text text-xs flex items-center gap-1.5 text-left hover:text-white transition-colors flex-1 min-w-0"
                                >
                                    {isExpanded ? (
                                        <ChevronDown className="w-3.5 h-3.5 text-ae-accent shrink-0" />
                                    ) : (
                                        <ChevronRight className="w-3.5 h-3.5 text-ae-muted shrink-0" />
                                    )}
                                    <Sparkles className="w-3 h-3 text-ae-accent shrink-0" />
                                    <span className="truncate">{effect.name}</span>
                                </button>
                                <button
                                    className="text-ae-muted hover:text-ae-accent p-0.5 rounded transition-colors ml-2 shrink-0"
                                    onClick={() => resetLayerEffects([track.id], [effect.instanceId])}
                                    title="Reset Effect to default values"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    className="text-ae-muted hover:text-ae-accent p-0.5 rounded transition-colors ml-1 shrink-0"
                                    onClick={() => copyTrackEffects(track.id, [effect.instanceId])}
                                    title="Copy Effect"
                                >
                                    <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    className="text-ae-muted hover:text-red-400 p-0.5 rounded transition-colors ml-1 shrink-0"
                                    onClick={() => removeTrackEffect(track.id, effect.instanceId)}
                                    title="Remove Effect"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            {isExpanded && (
                                <div className="space-y-1.5 pt-1">
                                    {getEffectControls(effect).map(ctrl => {
                                        const paramKey = `effect_${effect.instanceId}_${ctrl.id}`;
                                        const prop = track.transform?.[paramKey];
                                        const hasKf = findKeyframeIndexAtTime(prop?.keyframes, currentTime) >= 0;
                                        const isAnimated = (prop?.keyframes?.length || 0) > 0;

                                        return (
                                            <div key={ctrl.id} className="flex justify-between items-center pl-1 text-2xs group/ctrl">
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        onClick={() => toggleTrackKeyframe(track, paramKey)}
                                                        title={hasKf ? "Remove Keyframe at Current Time" : "Add Keyframe at Current Time"}
                                                        className={`text-[10px] transition-colors ${
                                                            hasKf ? 'text-ae-accent font-bold scale-110' : isAnimated ? 'text-blue-400 hover:text-white' : 'text-ae-muted/30 group-hover/ctrl:text-ae-muted'
                                                        }`}
                                                    >
                                                        {hasKf ? '◆' : '◇'}
                                                    </button>
                                                    <span className="text-ae-muted">{ctrl.label}</span>
                                                </div>
                                                {ctrl.type === 'color' ? (
                                                    <div className="flex items-center gap-1">
                                                        <input
                                                            type="color"
                                                            value={transformValues[paramKey] ?? ctrl.default ?? '#000000'}
                                                            onFocus={() => commitHistory('Change Effect Color')}
                                                            onChange={(e) => updateTrackTransform(track, paramKey, e.target.value, true)}
                                                            className="w-5 h-5 rounded border border-ae-border bg-transparent cursor-pointer p-0"
                                                        />
                                                        <span className="font-mono text-[10px] text-ae-accent">{transformValues[paramKey] ?? ctrl.default ?? '#000000'}</span>
                                                    </div>
                                                ) : ctrl.type === 'select' ? (
                                                    <select
                                                        className="w-20 bg-black/40 border border-ae-border rounded px-1 py-0.5 text-ae-accent font-mono text-2xs outline-none focus:border-ae-accent cursor-pointer"
                                                        value={transformValues[paramKey] ?? ctrl.default ?? 'out'}
                                                        onChange={(e) => updateTrackTransform(track, paramKey, e.target.value)}
                                                    >
                                                        {(ctrl.options || ['out', 'in', 'in-out']).map(opt => (
                                                            <option key={opt} value={opt}>{opt}</option>
                                                        ))}
                                                    </select>
                                                ) : ctrl.type === 'layers' ? (
                                                    <LayerSourcePicker
                                                        value={transformValues[paramKey] ?? ctrl.default ?? ''}
                                                        layers={(activeComp?.tracks || []).filter(t => t.id !== track.id && isParticleSourceCandidate(t))}
                                                        onChange={(next) => updateTrackTransform(track, paramKey, next)}
                                                    />
                                                ) : ctrl.type === 'checkbox' ? (
                                                    <input
                                                        type="checkbox"
                                                        checked={!!(transformValues[paramKey] ?? ctrl.default)}
                                                        onChange={(e) => updateTrackTransform(track, paramKey, e.target.checked ? 1 : 0)}
                                                        className="accent-ae-accent w-3.5 h-3.5 cursor-pointer"
                                                    />
                                                ) : (
                                                    <ScrubbableInput
                                                        className="w-14 bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-right outline-none focus:border-ae-accent"
                                                        value={transformValues[paramKey] ?? ctrl.default}
                                                        onDragStart={() => commitHistory('Change Effect Parameter')}
                                                        onChange={(val) => updateTrackTransform(track, paramKey, val, true)}
                                                    />
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        );
    };

    const isMultiSelect = selectedTracks.length > 1;

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col overflow-y-auto overflow-x-hidden text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center justify-between px-3 shrink-0 panel-header sticky top-0 z-10">
                <div className="flex items-center">
                    <Sliders className="w-3.5 h-3.5 mr-1.5 text-ae-accent" />
                    <span className="text-2xs font-semibold">Effect Controls</span>
                </div>
                {isMultiSelect && (
                    <span className="text-[10px] bg-ae-accent/20 text-ae-accent px-1.5 py-0.5 rounded font-mono font-semibold">
                        {selectedTracks.length} Layers
                    </span>
                )}
            </div>

            {selectedTracks.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-ae-muted text-2xs opacity-70">
                    <Sliders className="w-8 h-8 mb-2 opacity-30" />
                    <span>Select a layer in the timeline to view its effects</span>
                </div>
            ) : (
                <div className="p-3 space-y-5 overflow-y-auto custom-scrollbar flex-1">
                    {selectedTracks.map((track) => (
                        <div key={track.id} className="space-y-2 pb-3 border-b border-ae-border/40 last:border-b-0">
                            <div className="text-2xs font-semibold pb-1.5 border-b border-ae-border flex items-center justify-between">
                                <span className="truncate text-white font-bold">{track.name}</span>
                                <span className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[10px] text-ae-muted font-mono">
                                        {(track.effects || []).length} Effect{(track.effects || []).length !== 1 ? 's' : ''}
                                    </span>
                                    {(track.effects || []).length > 0 && (
                                        <button
                                            className="text-ae-muted hover:text-ae-accent p-0.5 rounded transition-colors"
                                            onClick={() => resetLayerEffects([track.id])}
                                            title="Reset All Effects to default values"
                                        >
                                            <RotateCcw className="w-3 h-3" />
                                        </button>
                                    )}
                                    {(track.effects || []).length > 0 && (
                                        <button
                                            className="text-ae-muted hover:text-ae-accent p-0.5 rounded transition-colors"
                                            onClick={() => copyTrackEffects(track.id)}
                                            title="Copy All Effects"
                                        >
                                            <Copy className="w-3 h-3" />
                                        </button>
                                    )}
                                    {clipboardEffects?.effects?.length > 0 && (
                                        <button
                                            className="text-ae-muted hover:text-ae-accent p-0.5 rounded transition-colors"
                                            onClick={() => pasteTrackEffects(track.id, { onlyTarget: true })}
                                            title={`Paste ${clipboardEffects.effects.length > 1 ? `${clipboardEffects.effects.length} Effects` : `Effect: ${clipboardEffects.effects[0].name}`} (Ctrl+V)`}
                                        >
                                            <Clipboard className="w-3 h-3" />
                                        </button>
                                    )}
                                </span>
                            </div>

                            {renderShapeOptions(track)}
                            <ModelControls
                                track={track}
                                asset={assets.find(a => a.id === track.clips?.[0]?.assetId)}
                                currentTime={currentTime}
                                commitHistory={commitHistory}
                                updateActiveComposition={updateActiveComposition}
                                updateTrackTransform={updateTrackTransform}
                                toggleTrackKeyframe={toggleTrackKeyframe}
                            />
                            {renderAudioOptions(track)}
                            {renderSpeedOptions(track)}
                            {renderEffectsList(track)}
                        </div>
                    ))}
                </div>
            )}
        </aside>
    )
}