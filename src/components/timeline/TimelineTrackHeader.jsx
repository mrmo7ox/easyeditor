/**
 * TimelineTrackHeader.jsx
 * Left-side track headers: expand, visibility, lock, blur, color, blend, parent drop-down, name.
 * Also handles rendering inline properties (transform values) when expanded.
 */
import React from 'react'
import useStore from '../../store/useStore'
import ScrubbableInput from '../ScrubbableInput'
import { getInterpolatedValue } from '../../utils/interpolation'

export default function TimelineTrackHeader({
    activeComp, selectedTrack, headersRef,
    handleTrackContextMenu
}) {
    const accentColor = useStore(s => s.accentColor)
    const setSelectedTrack = useStore(s => s.setSelectedTrack)
    const toggleTrackProperty = useStore(s => s.toggleTrackProperty)
    const updateTrackProperty = useStore(s => s.updateTrackProperty)
    const reorderTrack = useStore(s => s.reorderTrack)
    const setTrackParent = useStore(s => s.setTrackParent)

    // Specialized component to prevent full header re-render on playback
    const CurrentValue = ({ propData, isArray, idx, trackId, propKey }) => {
        const currentTime = useStore(s => s.currentTime)
        const currentValue = getInterpolatedValue(propData, currentTime)
        const displayValue = isArray ? (currentValue?.[idx] ?? 0) : (currentValue ?? 0)
        
        return (
            <ScrubbableInput
                className={`font-mono min-w-[32px] text-right ${propData?.keyframes?.length > 0 ? 'text-red-400' : 'text-ae-accent'}`}
                value={displayValue}
                onChange={(val) => {
                    const time = useStore.getState().currentTime;
                    const state = useStore.getState();
                    state.commitHistory();
                    
                    state.updateActiveComposition(comp => ({
                        ...comp,
                        tracks: comp.tracks.map(t => {
                            if (t.id === trackId) {
                                const newProp = { ...t.transform[propKey] }
                                if (!newProp.keyframes?.length) {
                                    if (isArray) {
                                        newProp.value = [...(newProp.value || [0, 0, 0])]
                                        newProp.value[idx] = val
                                    } else {
                                        newProp.value = val
                                    }
                                } else {
                                    const kfIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01)
                                    if (kfIdx >= 0) {
                                        if (isArray) {
                                            newProp.keyframes[kfIdx].value = [...newProp.keyframes[kfIdx].value]
                                            newProp.keyframes[kfIdx].value[idx] = val
                                        } else {
                                            newProp.keyframes[kfIdx].value = val
                                        }
                                    } else {
                                        // Auto-keyframe: Insert a new keyframe at current time
                                        const interpolated = getInterpolatedValue(newProp, time)
                                        let newKfValue = val
                                        if (isArray) {
                                            newKfValue = [...(interpolated || [0, 0, 0])]
                                            newKfValue[idx] = val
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

    // Helper for rendering expanded transform properties
    const renderInlineProperty = (trackId, transform, propName, propKey, isArray = false, idx = null, suffix = '') => {
        const propData = transform[propKey]
        const hasKeyframes = propData?.keyframes?.length > 0
        const expandedGraphProps = useStore.getState().expandedGraphProps
        const toggleKeyframe = useStore.getState().toggleKeyframe
        const toggleGraphProp = useStore.getState().toggleGraphProp

        return (
            <div className="h-6 flex items-center pl-10 pr-2 border-b border-white/5 text-2xs text-ae-muted group">
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 rounded hover:text-ae-accent hover:bg-white/10 ${hasKeyframes ? 'text-ae-accent opacity-100' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleKeyframe(trackId, propKey)}
                >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L2 12l10 10 10-10L12 2zm0 14.5c-2.48 0-4.5-2.02-4.5-4.5S9.52 7.5 12 7.5s4.5 2.02 4.5 4.5-2.02 4.5-4.5 4.5z" /></svg>
                </button>
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 rounded hover:text-ae-accent hover:bg-white/10 ${expandedGraphProps.includes(`${trackId}-${propKey}-${idx}`) ? 'text-ae-accent' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleGraphProp(trackId, propKey, idx)}
                    title="Toggle Graph Mode"
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M3.5 18.49l6-6.01 4 4L22 6.92l-1.41-1.41-7.09 7.97-4-4L2 16.99z" /></svg>
                </button>
                <span className="w-16 cursor-pointer hover:text-white transition-colors" onClick={() => useStore.getState().handlePropertyClick?.(trackId, propKey, propData)}>{propName}</span>
                <div className="flex-1 flex gap-1 items-center justify-end mr-2">
                    <CurrentValue propData={propData} isArray={isArray} idx={idx} trackId={trackId} propKey={propKey} />
                    <span className="text-ae-muted/50 w-3 text-left">{suffix}</span>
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
            <div ref={headersRef} className="w-[320px] bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative">
                <div className="p-2 text-2xs text-ae-muted text-center mt-8">No Composition</div>
            </div>
        )
    }

    return (
        <div ref={headersRef} className="w-[380px] bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative flex flex-col">
            {activeComp.tracks?.map((track, i) => {
                const isSelected = selectedTrack === track.id
                const rowTextColor = isSelected ? getContrastColor(accentColor) : undefined
                
                // Exclude current track from parent options to prevent circular dependency
                const parentOptions = activeComp.tracks.filter(t => t.id !== track.id)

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
                            className={`h-7 border-b border-ae-border flex items-center px-2 text-2xs cursor-pointer select-none group transition-colors ${isSelected ? 'bg-ae-accent' : (i % 2 === 0 ? 'bg-ae-track' : 'bg-ae-trackAlt')}`}
                            style={isSelected ? { backgroundColor: accentColor } : {}}
                            onClick={() => setSelectedTrack(track.id)}
                            onContextMenu={(e) => handleTrackContextMenu(e, track)}
                        >
                            {/* Expand */}
                            <button
                                className={`w-4 flex justify-center items-center text-center mr-1 hover:opacity-100 transition-transform ${track.expanded ? 'rotate-90' : ''}`}
                                style={{ color: rowTextColor || '' }}
                                onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'expanded') }}
                            >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6z" /></svg>
                            </button>

                            {/* Visibility */}
                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button style={{ color: rowTextColor || '' }} className="hover:opacity-100 opacity-70" onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'visible') }}>
                                    {track.visible !== false ? (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5 5zM12 9c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" /></svg>
                                    ) : (
                                        <div className="w-1.5 h-1.5 rounded-full bg-current opacity-50 mx-auto" />
                                    )}
                                </button>
                            </div>

                            {/* Unused empty spot (originally audio/solo) */}
                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button style={{ color: rowTextColor || '' }} className="opacity-60 hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" /></svg>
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
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm9 14H6V10h12v10zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" /></svg>
                                    ) : (
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z" /></svg>
                                    )}
                                </button>
                            </div>

                            {/* Motion Blur */}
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

                            {/* Blend Mode */}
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

                            {/* Track Name */}
                            <span className="truncate w-24 mr-2 font-medium shrink-0" style={{ color: rowTextColor || '' }} title={track.name}>
                                {track.name}
                            </span>

                            {/* 🔗 PARENT DROPDOWN */}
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
                        </div>
                        
                        {/* Expanded properties */}
                        {track.expanded && (
                            <div className="flex flex-col bg-ae-surface/30 border-b border-ae-border">
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('position')) && renderInlineProperty(track.id, track.transform, 'Position X', 'position', true, 0, 'px')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('position')) && renderInlineProperty(track.id, track.transform, 'Position Y', 'position', true, 1, 'px')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('scale')) && renderInlineProperty(track.id, track.transform, 'Scale', 'scale', false, null, '%')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('rotation')) && renderInlineProperty(track.id, track.transform, 'Rotation', 'rotation', false, null, '°')}
                                {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('opacity')) && renderInlineProperty(track.id, track.transform, 'Opacity', 'opacity', false, null, '%')}
                                {/* Camera Specific */}
                                {track.transform.fov && renderInlineProperty(track.id, track.transform, 'FOV', 'fov', false, null, '°')}
                                {track.transform.zoom && renderInlineProperty(track.id, track.transform, 'Zoom', 'zoom', false, null, '%')}
                            </div>
                        )}
                    </div>
                )
            })}
        </div>
    )
}
