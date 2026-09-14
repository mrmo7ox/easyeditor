/**
 * TimelineTrackHeader.jsx
 * Left-side track headers: expand, visibility, lock, blur, color, blend, parent drop-down, name.
 * Also handles rendering inline properties (transform values) when expanded.
 */
import React from 'react'
import useStore from '../../store/useStore'
import ScrubbableInput from '../ScrubbableInput'
import { getInterpolatedValue } from '../../utils/interpolation'
import { ChevronRight, ChevronDown, Eye, EyeOff, Volume2, VolumeX, Lock, Unlock, TrendingUp, Diamond, Sparkles } from 'lucide-react'
import { isTrackInActiveCaptionBatch } from '../../utils/captionBatch'

export default function TimelineTrackHeader({
    activeComp, selectedTrack, headersRef,
    handleTrackContextMenu
}) {
    const accentColor = useStore(s => s.accentColor)
    const collapsedGroups = useStore(s => s.collapsedGroups || {})
    const toggleTrackGroup = useStore(s => s.toggleTrackGroup)
    const setSelectedTrack = useStore(s => s.setSelectedTrack)
    const selectedTrackIds = useStore(s => s.selectedTrackIds || [])
    const setSelectedTrackIds = useStore(s => s.setSelectedTrackIds)
    const toggleTrackSelection = useStore(s => s.toggleTrackSelection)
    const selectTrackRange = useStore(s => s.selectTrackRange)
    const trackRowHeight = useStore(s => s.trackRowHeight || 40)
    const toggleTrackProperty = useStore(s => s.toggleTrackProperty)
    const updateTrackProperty = useStore(s => s.updateTrackProperty)
    const reorderTrack = useStore(s => s.reorderTrack)
    const setTrackParent = useStore(s => s.setTrackParent)
    const assets = useStore(s => s.assets)
    const showCaptionStudio = useStore(s => s.showCaptionStudio)
    const captionStudioLastGroupId = useStore(s => s.captionStudioLastGroupId)

    // Specialized component to prevent full header re-render on playback
    const CurrentValue = ({ propData, isArray, idx, trackId, propKey, locked }) => {
        const currentTime = useStore(s => s.currentTime)
        let currentValue = getInterpolatedValue(propData, currentTime)
        
        // Handle backwards compatibility for scale (number -> array)
        if (isArray && typeof currentValue === 'number') {
            currentValue = [currentValue, currentValue]
        }
        
        const displayValue = isArray ? (currentValue?.[idx] ?? 0) : (currentValue ?? 0)
        
        return (
            <ScrubbableInput
                className={`font-mono min-w-[32px] text-right ${propData?.keyframes?.length > 0 ? 'text-red-400' : 'text-ae-accent'}`}
                value={displayValue}
                onDragStart={() => {
                    const label = propKey === 'opacity' ? 'Change Opacity'
                        : propKey === 'position' ? 'Change Position'
                        : propKey === 'scale' ? 'Change Scale'
                        : propKey === 'rotation' ? 'Change Rotation'
                        : propKey === 'anchorPoint' ? 'Change Anchor Point'
                        : propKey === 'volume' ? 'Change Volume'
                        : `Change ${propKey ? propKey.charAt(0).toUpperCase() + propKey.slice(1) : 'Transform'}`;
                    useStore.getState().commitHistory(label);
                }}
                onChange={(val) => {
                    const time = useStore.getState().currentTime;
                    const state = useStore.getState();
                    
                    state.updateActiveComposition(comp => ({
                        ...comp,
                        tracks: comp.tracks.map(t => {
                            if (t.id === trackId) {
                                const newProp = { ...t.transform[propKey] }
                                if (!newProp.keyframes?.length) {
                                    if (isArray) {
                                        const prevVals = [...(newProp.value || [0, 0, 0])]
                                        const oldVal = prevVals[idx] || 1
                                        newProp.value = prevVals
                                        newProp.value[idx] = val
                                        if (locked && oldVal !== 0) {
                                            const otherIdx = idx === 0 ? 1 : 0
                                            newProp.value[otherIdx] *= (val / oldVal)
                                        }
                                    } else {
                                        newProp.value = val
                                    }
                                } else {
                                    const kfIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01)
                                    if (kfIdx >= 0) {
                                        if (isArray) {
                                            const prevVals = [...newProp.keyframes[kfIdx].value]
                                            const oldVal = prevVals[idx] || 1
                                            newProp.keyframes[kfIdx].value = prevVals
                                            newProp.keyframes[kfIdx].value[idx] = val
                                            if (locked && oldVal !== 0) {
                                                const otherIdx = idx === 0 ? 1 : 0
                                                newProp.keyframes[kfIdx].value[otherIdx] *= (val / oldVal)
                                            }
                                        } else {
                                            newProp.keyframes[kfIdx].value = val
                                        }
                                    } else {
                                        // Auto-keyframe: Insert a new keyframe at current time
                                        const interpolated = getInterpolatedValue(newProp, time)
                                        let newKfValue = val
                                        if (isArray) {
                                            newKfValue = [...(interpolated || [0, 0, 0])]
                                            const oldVal = newKfValue[idx] || 1
                                            newKfValue[idx] = val
                                            if (locked && oldVal !== 0) {
                                                const otherIdx = idx === 0 ? 1 : 0
                                                newKfValue[otherIdx] *= (val / oldVal)
                                            }
                                        }
                                        const newKf = { id: 'k' + Date.now() + Math.random(), time: time, value: newKfValue, easing: 'linear' }
                                        newProp.keyframes = [...newProp.keyframes, newKf].sort((a, b) => a.time - b.time)
                                    }
                                }
                                return { ...t, transform: { ...t.transform, [propKey]: newProp } }
                            }
                            return t
                        })
                    }))
                }}
            />
        )
    }

    const [propLocks, setPropLocks] = React.useState({});

    // Helper for rendering expanded transform properties
    const renderInlineProperty = (trackId, transform, propName, propKey, isArray = false, idx = null, suffix = '') => {
        const propData = transform[propKey]
        const hasKeyframes = propData?.keyframes?.length > 0
        const expandedGraphProps = useStore.getState().expandedGraphProps
        const toggleKeyframe = useStore.getState().toggleKeyframe
        const toggleGraphProp = useStore.getState().toggleGraphProp

        return (
            <div className="h-5 flex items-center pl-10 pr-2 border-b border-white/5 text-2xs text-ae-muted group overflow-hidden shrink-0">
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 shrink-0 rounded hover:text-ae-accent hover:bg-white/10 ${hasKeyframes ? 'text-ae-accent opacity-100' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleKeyframe(trackId, propKey)}
                >
                    <Diamond size={10} className={hasKeyframes ? 'fill-current' : ''} />
                </button>
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 shrink-0 rounded hover:text-ae-accent hover:bg-white/10 ${expandedGraphProps.includes(`${trackId}-${propKey}-${idx}`) ? 'text-ae-accent' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleGraphProp(trackId, propKey, idx)}
                    title="Toggle Graph Mode"
                >
                    <TrendingUp size={10} />
                </button>
                <span className="flex-1 min-w-0 truncate text-left cursor-pointer hover:text-white transition-colors select-none text-[11px]" title={propName} onClick={() => useStore.getState().handlePropertyClick?.(trackId, propKey, propData)}>{propName}</span>
                <div className="shrink-0 flex gap-1 items-center justify-end ml-2 mr-2">
                    <CurrentValue propData={propData} isArray={isArray} idx={idx} trackId={trackId} propKey={propKey} />
                    <span className="text-ae-muted/50 text-[10px] w-3 text-left">{suffix}</span>
                </div>
            </div>
        )
    }

    const renderVectorProperty = (trackId, transform, propName, propKey, hasLock = false, suffix = '') => {
        const propData = transform[propKey]
        const hasKeyframes = propData?.keyframes?.length > 0
        const toggleKeyframe = useStore.getState().toggleKeyframe
        const toggleGraphProp = useStore.getState().toggleGraphProp
        const expandedGraphProps = useStore.getState().expandedGraphProps
        const isLocked = propLocks[`${trackId}-${propKey}`] ?? hasLock

        return (
            <div className="h-5 flex items-center pl-10 pr-2 border-b border-white/5 text-2xs text-ae-muted group overflow-hidden shrink-0">
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 shrink-0 rounded hover:text-ae-accent hover:bg-white/10 ${hasKeyframes ? 'text-ae-accent opacity-100' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleKeyframe(trackId, propKey)}
                >
                    <Diamond size={10} className={hasKeyframes ? 'fill-current' : ''} />
                </button>
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 shrink-0 rounded hover:text-ae-accent hover:bg-white/10 ${expandedGraphProps.includes(`${trackId}-${propKey}-null`) ? 'text-ae-accent' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleGraphProp(trackId, propKey, null)}
                    title="Toggle Graph Mode"
                >
                    <TrendingUp size={10} />
                </button>
                <span className="flex-1 min-w-0 truncate text-left cursor-pointer hover:text-white transition-colors select-none text-[11px]" title={propName} onClick={() => useStore.getState().handlePropertyClick?.(trackId, propKey, propData)}>{propName}</span>
                <div className="shrink-0 flex gap-2 items-center justify-end ml-2 mr-2">
                    <div className="flex items-center">
                        <span className="text-ae-muted/30 mr-1">X</span>
                        <CurrentValue propData={propData} isArray={true} idx={0} trackId={trackId} propKey={propKey} locked={isLocked} />
                    </div>
                    <div className="flex items-center">
                        <span className="text-ae-muted/30 mr-1">Y</span>
                        <CurrentValue propData={propData} isArray={true} idx={1} trackId={trackId} propKey={propKey} locked={isLocked} />
                    </div>
                </div>
            </div>
        )
    }

    const getContrastColor = (hex) => {
        try {
            const r = parseInt(hex.slice(1, 3), 16)
            const g = parseInt(hex.slice(3, 5), 16)
            const b = parseInt(hex.slice(5, 7), 16)
            const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
            return luminance > 0.55 ? '#111111' : '#ffffff'
        } catch { return '#ffffff' }
    }

    if (!activeComp) {
        return (
            <div ref={headersRef} className="w-[380px] bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative">
                <div className="p-2 text-2xs text-ae-muted text-center mt-8">No Composition</div>
            </div>
        )
    }

    return (
        <div ref={headersRef} className="w-[380px] bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative flex flex-col" onClick={() => { toggleTrackSelection(null, false); useStore.getState().setSelectedClip(null); }}>
            {activeComp.tracks?.map((track, i) => {
                const isSelected = selectedTrack === track.id || selectedTrackIds.includes(track.id)
                const isCaptionBatch = isTrackInActiveCaptionBatch(track, showCaptionStudio, captionStudioLastGroupId)
                const rowTextColor = isSelected ? getContrastColor(accentColor) : undefined
                
                // Exclude current track from parent options to prevent circular dependency
                const parentOptions = activeComp.tracks.filter(t => t.id !== track.id)
                
                // Dynamically determine track audio/video capabilities
                const isPureAudioTrack = track.type === 'audio' || (track.clips && track.clips.length > 0 && track.clips.every(c => {
                    const a = assets.find(ass => ass.id === c.assetId);
                    return a && a.type === 'audio';
                }));

                const hasAudio = track.type === 'audio' || track.type === 'video' || track.type === 'composition' || (track.clips && track.clips.some(c => {
                    const a = assets.find(ass => ass.id === c.assetId);
                    return a && (a.type === 'audio' || a.type === 'video' || a.type === 'composition');
                }));

                return (
                    <div key={track.id} className="flex flex-col">
                        <div
                            draggable
                            onDragStart={(e) => e.dataTransfer.setData('trackIndex', i.toString())}
                            onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('bg-white/10') }}
                            onDragLeave={(e) => e.currentTarget.classList.remove('bg-white/10')}
                            onDrop={(e) => {
                                e.preventDefault()
                                e.currentTarget.classList.remove('bg-white/10')
                                const dragIndex = parseInt(e.dataTransfer.getData('trackIndex'))
                                if (!isNaN(dragIndex) && dragIndex !== i) reorderTrack(dragIndex, i)
                            }}
                            className={`border-b border-ae-border flex items-center px-2 text-2xs cursor-pointer select-none group transition-colors shrink-0 ${
                                isSelected
                                    ? 'bg-ae-accent'
                                    : isCaptionBatch
                                    ? 'bg-ae-accent/10 border-l-2 border-l-ae-accent'
                                    : (i % 2 === 0 ? 'bg-ae-track' : 'bg-ae-trackAlt')
                            }`}
                            style={isSelected ? { backgroundColor: accentColor, height: `${trackRowHeight}px` } : { height: `${trackRowHeight}px` }}
                            onClick={(e) => {
                                e.stopPropagation();
                                if (e.shiftKey) {
                                    selectTrackRange(track.id);
                                } else if (e.ctrlKey || e.metaKey) {
                                    toggleTrackSelection(track.id, true);
                                } else {
                                    toggleTrackSelection(track.id, false);
                                }
                            }}
                            onContextMenu={(e) => handleTrackContextMenu(e, track)}
                        >
                            {/* Expand */}
                            <button
                                className={`w-4 flex justify-center items-center text-center mr-1 hover:opacity-100 transition-transform ${track.expanded ? 'rotate-90' : ''}`}
                                style={{ color: rowTextColor || '' }}
                                onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'expanded') }}
                            >
                                <ChevronRight size={12} />
                            </button>

                            {/* Visibility */}
                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button style={{ color: rowTextColor || '' }} className="hover:opacity-100 opacity-70" onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'visible') }}>
                                    {track.visible !== false ? (
                                        <Eye size={12} />
                                    ) : (
                                        <EyeOff size={12} className="opacity-50" />
                                    )}
                                </button>
                            </div>

                            {/* Audio Toggle */}
                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button
                                    style={{ color: rowTextColor || '' }}
                                    className={`hover:opacity-100 flex items-center justify-center ${track.audioEnabled !== false ? 'opacity-90' : 'opacity-30'}`}
                                    onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'audioEnabled') }}
                                >
                                    {track.audioEnabled !== false ? (
                                        <Volume2 size={12} />
                                    ) : (
                                        <VolumeX size={12} />
                                    )}
                                </button>
                            </div>

                            {/* Solo Toggle */}
                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button
                                    style={{ color: track.solo ? '#fbbf24' : (rowTextColor || '') }}
                                    className={`hover:opacity-100 flex items-center justify-center font-bold font-mono text-[10px] w-4 h-4 rounded transition-colors ${
                                        track.solo ? 'bg-amber-500/30 text-amber-400 border border-amber-400/50' : 'opacity-40 hover:opacity-100'
                                    }`}
                                    onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'solo'); }}
                                    title="Solo Layer"
                                >
                                    S
                                </button>
                            </div>

                            {/* Lock */}
                            <div className="w-5 text-center flex items-center justify-center mr-1.5">
                                <button
                                    style={{ color: rowTextColor || '' }}
                                    className={`hover:opacity-100 flex items-center justify-center ${track.locked ? 'opacity-90' : 'opacity-30'}`}
                                    onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'locked') }}
                                >
                                    {track.locked ? (
                                        <Lock size={12} />
                                    ) : (
                                        <Unlock size={12} />
                                    )}
                                </button>
                            </div>

                            {/* Motion Blur */}
                            {!isPureAudioTrack && (
                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button
                                    className={`w-5 h-5 flex items-center justify-center rounded hover:bg-black/10 ${track.motionBlur ? '' : 'opacity-30'}`}
                                    style={{ color: isSelected ? rowTextColor : (track.motionBlur ? accentColor : '') }}
                                    onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'motionBlur') }}
                                    title="Motion Blur"
                                >
                                    <svg width="12" height="12" viewBox="0 0 24 24"><circle cx="8" cy="12" r="4" fill="currentColor" opacity="0.5" /><circle cx="12" cy="12" r="4" fill="currentColor" opacity="0.7" /><circle cx="16" cy="12" r="4" fill="currentColor" /></svg>
                                </button>
                            </div>
                            )}

                            {/* Blend Mode */}
                            {!isPureAudioTrack && (
                            <select
                                className="w-[65px] bg-[#1a1a1a] text-white text-[9px] border border-[#333] rounded outline-none mr-2 cursor-pointer hover:border-[#858585] py-0.5 px-1 shrink-0"
                                onFocus={e => e.target.style.borderColor = accentColor}
                                onBlur={e => e.target.style.borderColor = ''}
                                value={track.blendMode || 'source-over'}
                                onChange={(e) => updateTrackProperty(track.id, 'blendMode', e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                            >
                                <option value="source-over">Normal</option>
                                <option value="multiply">Multiply</option>
                                <option value="screen">Screen</option>
                                <option value="overlay">Overlay</option>
                                <option value="color-dodge">Color Dodge</option>
                                <option value="difference">Difference</option>
                            </select>
                            )}

                            {/* Color Label */}
                            <div className="w-3 h-3 rounded-sm mr-1.5 shrink-0 overflow-hidden border border-white/20 relative cursor-pointer" title="Change layer color">
                                <input
                                    type="color"
                                    value={track.color || '#2D8CFF'}
                                    onChange={(e) => updateTrackProperty(track.id, 'color', e.target.value)}
                                    className="absolute -inset-2 w-8 h-8 cursor-pointer opacity-0"
                                />
                                <div className="w-full h-full pointer-events-none" style={{ backgroundColor: track.color || '#2D8CFF' }} />
                            </div>

                            {/* Track Name & Caption Badge */}
                            <div className="flex items-center gap-1 w-28 mr-2 shrink-0 overflow-hidden">
                                {track.isCaption && (
                                    <span title="Auto-Generated Caption Layer" className="shrink-0 text-ae-accent">
                                        <Sparkles size={10} className="fill-ae-accent/30" />
                                    </span>
                                )}
                                <span className="truncate font-bold text-xs text-white tracking-wide flex-1" style={{ color: rowTextColor || '#ffffff' }} title={track.name}>
                                    {track.name}
                                </span>
                            </div>

                            {/* 🔗 PARENT DROPDOWN */}
                            {!isPureAudioTrack && (
                            <div className="flex-1 flex justify-end">
                                <div className="flex items-center gap-1 group/parent" title="Link to Parent Layer">
                                    <svg className={`w-3 h-3 ${track.parentId ? 'opacity-100' : 'opacity-20'} transition-opacity`} style={{ color: rowTextColor || 'var(--ae-muted)' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" strokeLinecap="round" strokeLinejoin="round"/>
                                        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" strokeLinecap="round" strokeLinejoin="round"/>
                                    </svg>
                                    <select
                                        className="w-[70px] bg-[#1a1a1a] text-white text-[9px] border border-[#333] rounded outline-none cursor-pointer hover:border-[#858585] py-0.5 px-1 truncate"
                                        onFocus={e => e.target.style.borderColor = accentColor}
                                        onBlur={e => e.target.style.borderColor = ''}
                                        value={track.parentId || ''}
                                        onChange={(e) => setTrackParent(track.id, e.target.value)}
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <option value="">None</option>
                                        {parentOptions.map(t => (
                                            <option key={t.id} value={t.id}>
                                                {t.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                            )}
                        </div>
                        
                        {/* Expanded properties */}
                        {track.expanded && (() => {
                            const isGroupOpen = (trackId, groupName, defaultOpen = false) => {
                                const key = `${trackId}-${groupName}`;
                                return collapsedGroups[key] !== undefined ? collapsedGroups[key] === true : defaultOpen;
                            };

                            const hasVisiblePropsFilter = track.visibleProps && track.visibleProps.length > 0;

                            if (hasVisiblePropsFilter) {
                                return (
                                    <div className="flex flex-col bg-ae-surface/30 border-b border-ae-border">
                                        {track.visibleProps.map(propKey => {
                                            if (propKey === 'position') return <React.Fragment key={propKey}>{renderVectorProperty(track.id, track.transform, 'Position', 'position', false, 'px')}</React.Fragment>;
                                            if (propKey === 'scale') return <React.Fragment key={propKey}>{renderVectorProperty(track.id, track.transform, 'Scale', 'scale', true, '%')}</React.Fragment>;
                                            if (propKey === 'rotation') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Rotation', 'rotation', false, null, '°')}</React.Fragment>;
                                            if (propKey === 'opacity') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Opacity', 'opacity', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'fontSize') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Font Size', 'fontSize', false, null, 'px')}</React.Fragment>;
                                            if (propKey === 'tracking') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Tracking', 'tracking', false, null, 'px')}</React.Fragment>;
                                            if (propKey === 'lineHeight') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Line Height', 'lineHeight', false, null, '')}</React.Fragment>;
                                            if (propKey === 'strokeWidth') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Stroke Width', 'strokeWidth', false, null, 'px')}</React.Fragment>;
                                            if (propKey === 'textSkew') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Text Skew', 'textSkew', false, null, '°')}</React.Fragment>;
                                            if (propKey === 'textSkewAxis') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Skew Axis', 'textSkewAxis', false, null, '°')}</React.Fragment>;
                                            if (propKey === 'textBlur') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Text Blur', 'textBlur', false, null, 'px')}</React.Fragment>;
                                            if (propKey === 'rangeStart') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Range Start', 'rangeStart', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'rangeEnd') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Range End', 'rangeEnd', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'rangeOffset') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Range Offset', 'rangeOffset', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'rangeSmoothness') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Smoothness', 'rangeSmoothness', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'charOffsetX') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Char Offset X', 'charOffsetX', false, null, 'px')}</React.Fragment>;
                                            if (propKey === 'charOffsetY') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Char Offset Y', 'charOffsetY', false, null, 'px')}</React.Fragment>;
                                            if (propKey === 'charScaleX') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Char Scale X', 'charScaleX', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'charScaleY') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Char Scale Y', 'charScaleY', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'charRotation') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Char Rotation', 'charRotation', false, null, '°')}</React.Fragment>;
                                            if (propKey === 'charOpacity') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Char Opacity', 'charOpacity', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'volume') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Volume', 'volume', false, null, '%')}</React.Fragment>;
                                            if (propKey === 'fov') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'FOV', 'fov', false, null, '°')}</React.Fragment>;
                                            if (propKey === 'zoom') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Zoom', 'zoom', false, null, '%')}</React.Fragment>;

                                            if (propKey.startsWith('effect_') && track.effects) {
                                                for (const fx of track.effects) {
                                                    for (const ctrl of fx.controls) {
                                                        const k = `effect_${fx.instanceId}_${ctrl.id}`;
                                                        if (k === propKey) {
                                                            return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, `${fx.name}: ${ctrl.label}`, propKey, false, null, '')}</React.Fragment>;
                                                        }
                                                    }
                                                }
                                            }
                                            return null;
                                        })}
                                    </div>
                                );
                            }

                            return (
                                <div className="flex flex-col bg-ae-surface/30 border-b border-ae-border">
                                    {/* TEXT GROUP (for Text Layers) - Collapsed by default */}
                                    {track.type === 'text' && (
                                        <>
                                            <div
                                                onClick={() => toggleTrackGroup(track.id, 'Text', false)}
                                                className="pl-6 pr-2 h-5 bg-black/40 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                            >
                                                {isGroupOpen(track.id, 'Text', false) ? (
                                                    <ChevronDown className="w-3 h-3 text-ae-accent" />
                                                ) : (
                                                    <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                )}
                                                <span className="uppercase tracking-wider text-ae-accent">Text Settings</span>
                                            </div>

                                            {isGroupOpen(track.id, 'Text', false) && (
                                                <>
                                                    {renderInlineProperty(track.id, track.transform, 'Font Size', 'fontSize', false, null, 'px')}
                                                    {renderInlineProperty(track.id, track.transform, 'Tracking', 'tracking', false, null, 'px')}
                                                    {renderInlineProperty(track.id, track.transform, 'Line Height', 'lineHeight', false, null, '')}
                                                    {renderInlineProperty(track.id, track.transform, 'Stroke Width', 'strokeWidth', false, null, 'px')}
                                                    {renderInlineProperty(track.id, track.transform, 'Text Skew', 'textSkew', false, null, '°')}
                                                    {renderInlineProperty(track.id, track.transform, 'Skew Axis', 'textSkewAxis', false, null, '°')}
                                                    {renderInlineProperty(track.id, track.transform, 'Text Blur', 'textBlur', false, null, 'px')}

                                                    {/* Range Selector Sub-Group */}
                                                    <div
                                                        onClick={() => toggleTrackGroup(track.id, 'RangeSelector', true)}
                                                        className="pl-8 pr-2 h-5 bg-black/30 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                                    >
                                                        {isGroupOpen(track.id, 'RangeSelector', true) ? (
                                                            <ChevronDown className="w-3 h-3 text-cyan-400" />
                                                        ) : (
                                                            <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                        )}
                                                        <span className="uppercase tracking-wider text-cyan-400 font-mono text-[9px]">Range Selector (Line Sweeper)</span>
                                                    </div>

                                                    {isGroupOpen(track.id, 'RangeSelector', true) && (
                                                        <>
                                                            {renderInlineProperty(track.id, track.transform, 'Range Start', 'rangeStart', false, null, '%')}
                                                            {renderInlineProperty(track.id, track.transform, 'Range End', 'rangeEnd', false, null, '%')}
                                                            {renderInlineProperty(track.id, track.transform, 'Range Offset', 'rangeOffset', false, null, '%')}
                                                            {renderInlineProperty(track.id, track.transform, 'Smoothness', 'rangeSmoothness', false, null, '%')}
                                                        </>
                                                    )}

                                                    {/* Character Animators Sub-Group */}
                                                    <div
                                                        onClick={() => toggleTrackGroup(track.id, 'CharAnimators', true)}
                                                        className="pl-8 pr-2 h-5 bg-black/30 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                                    >
                                                        {isGroupOpen(track.id, 'CharAnimators', true) ? (
                                                            <ChevronDown className="w-3 h-3 text-amber-400" />
                                                        ) : (
                                                            <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                        )}
                                                        <span className="uppercase tracking-wider text-amber-400 font-mono text-[9px]">Character Animators</span>
                                                    </div>

                                                    {isGroupOpen(track.id, 'CharAnimators', true) && (
                                                        <>
                                                            {renderInlineProperty(track.id, track.transform, 'Char Offset X', 'charOffsetX', false, null, 'px')}
                                                            {renderInlineProperty(track.id, track.transform, 'Char Offset Y', 'charOffsetY', false, null, 'px')}
                                                            {renderInlineProperty(track.id, track.transform, 'Char Scale X', 'charScaleX', false, null, '%')}
                                                            {renderInlineProperty(track.id, track.transform, 'Char Scale Y', 'charScaleY', false, null, '%')}
                                                            {renderInlineProperty(track.id, track.transform, 'Char Rotation', 'charRotation', false, null, '°')}
                                                            {renderInlineProperty(track.id, track.transform, 'Char Opacity', 'charOpacity', false, null, '%')}
                                                        </>
                                                    )}
                                                </>
                                            )}
                                        </>
                                    )}

                                    {/* TRANSFORM GROUP - OPEN BY DEFAULT */}
                                    {!isPureAudioTrack && (
                                        <>
                                            <div
                                                onClick={() => toggleTrackGroup(track.id, 'Transform', true)}
                                                className="pl-6 pr-2 h-5 bg-black/40 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                            >
                                                {isGroupOpen(track.id, 'Transform', true) ? (
                                                    <ChevronDown className="w-3 h-3 text-ae-accent" />
                                                ) : (
                                                    <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                )}
                                                <span className="uppercase tracking-wider text-ae-accent">Transform</span>
                                            </div>

                                            {isGroupOpen(track.id, 'Transform', true) && (
                                                <>
                                                    {renderVectorProperty(track.id, track.transform, 'Position', 'position', false, 'px')}
                                                    {renderVectorProperty(track.id, track.transform, 'Scale', 'scale', true, '%')}
                                                    {renderInlineProperty(track.id, track.transform, 'Rotation', 'rotation', false, null, '°')}
                                                    {renderInlineProperty(track.id, track.transform, 'Opacity', 'opacity', false, null, '%')}
                                                </>
                                            )}
                                        </>
                                    )}
                                    {/* Camera Specific */}
                                    {track.transform.fov && renderInlineProperty(track.id, track.transform, 'FOV', 'fov', false, null, '°')}
                                    {track.transform.zoom && renderInlineProperty(track.id, track.transform, 'Zoom', 'zoom', false, null, '%')}
                                    {/* AUDIO GROUP */}
                                    {hasAudio && (
                                        <>
                                            <div
                                                onClick={() => toggleTrackGroup(track.id, 'Audio', true)}
                                                className="pl-6 pr-2 h-5 bg-black/40 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                            >
                                                {isGroupOpen(track.id, 'Audio', true) ? (
                                                    <ChevronDown className="w-3 h-3 text-green-400" />
                                                ) : (
                                                    <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                )}
                                                <span className="uppercase tracking-wider text-green-400 font-mono text-[9px]">Audio</span>
                                            </div>

                                            {isGroupOpen(track.id, 'Audio', true) && (
                                                renderInlineProperty(track.id, track.transform.volume ? track.transform : { ...track.transform, volume: { value: 100, keyframes: [] } }, 'Volume', 'volume', false, null, '%')
                                            )}
                                        </>
                                    )}
                                    {/* Effects Properties Sub-Group - Collapsed by default */}
                                    {track.effects && track.effects.length > 0 && (
                                        <>
                                            <div
                                                onClick={() => toggleTrackGroup(track.id, 'Effects', false)}
                                                className="pl-6 pr-2 h-5 bg-black/40 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                            >
                                                {isGroupOpen(track.id, 'Effects', false) ? (
                                                    <ChevronDown className="w-3 h-3 text-purple-400" />
                                                ) : (
                                                    <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                )}
                                                <span className="uppercase tracking-wider text-purple-400 font-mono text-[9px]">Effects</span>
                                            </div>

                                            {isGroupOpen(track.id, 'Effects', false) && track.effects.map(effect => (
                                                <React.Fragment key={effect.instanceId}>
                                                    {/* Sub-header for each individual effect */}
                                                    <div
                                                        onClick={() => toggleTrackGroup(track.id, `Effect-${effect.instanceId}`, true)}
                                                        className="pl-8 pr-2 h-5 bg-black/30 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                                    >
                                                        {isGroupOpen(track.id, `Effect-${effect.instanceId}`, true) ? (
                                                            <ChevronDown className="w-3 h-3 text-purple-300" />
                                                        ) : (
                                                            <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                        )}
                                                        <span className="uppercase tracking-wider text-purple-300 font-mono text-[9px] truncate">{effect.name}</span>
                                                    </div>

                                                    {isGroupOpen(track.id, `Effect-${effect.instanceId}`, true) && effect.controls.map(ctrl => {
                                                        const propKey = `effect_${effect.instanceId}_${ctrl.id}`;
                                                        return renderInlineProperty(track.id, track.transform, ctrl.label, propKey, false, null, '');
                                                    })}
                                                </React.Fragment>
                                            ))}
                                        </>
                                    )}

                                    {/* Masks Properties Sub-Group */}
                                    {track.masks && track.masks.length > 0 && (
                                        <>
                                            <div
                                                onClick={() => toggleTrackGroup(track.id, 'Masks', true)}
                                                className="pl-6 pr-2 h-5 bg-black/40 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                            >
                                                {isGroupOpen(track.id, 'Masks', true) ? (
                                                    <ChevronDown className="w-3 h-3 text-amber-400" />
                                                ) : (
                                                    <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                )}
                                                <span className="uppercase tracking-wider text-amber-400 font-mono text-[9px]">Masks</span>
                                            </div>

                                            {isGroupOpen(track.id, 'Masks', true) && track.masks.map((mask, mIdx) => (
                                                <React.Fragment key={mask.id || mIdx}>
                                                    <div
                                                        onClick={() => toggleTrackGroup(track.id, `Mask-${mask.id || mIdx}`, true)}
                                                        className="pl-8 pr-2 h-5 bg-black/30 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                                    >
                                                        {isGroupOpen(track.id, `Mask-${mask.id || mIdx}`, true) ? (
                                                            <ChevronDown className="w-3 h-3 text-amber-300" />
                                                        ) : (
                                                            <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                        )}
                                                        <div className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0 ml-0.5" style={{ backgroundColor: mask.color || '#ffab40' }} />
                                                        <span className="uppercase tracking-wider text-amber-300 font-mono text-[9px] truncate">Mask {mIdx + 1} ({mask.type})</span>
                                                    </div>

                                                    {isGroupOpen(track.id, `Mask-${mask.id || mIdx}`, true) && (
                                                        <>
                                                            {renderInlineProperty(track.id, track.transform, 'Position X', `mask_${mask.id}_x`, false, null, 'px')}
                                                            {renderInlineProperty(track.id, track.transform, 'Position Y', `mask_${mask.id}_y`, false, null, 'px')}
                                                            {renderInlineProperty(track.id, track.transform, 'Width', `mask_${mask.id}_width`, false, null, 'px')}
                                                            {renderInlineProperty(track.id, track.transform, 'Height', `mask_${mask.id}_height`, false, null, 'px')}
                                                            {renderInlineProperty(track.id, track.transform, 'Expansion', `mask_${mask.id}_expansion`, false, null, '%')}
                                                        </>
                                                    )}
                                                </React.Fragment>
                                            ))}
                                        </>
                                    )}
                                </div>
                            );
                        })()}
                    </div>
                )
            })}
        </div>
    )
}
