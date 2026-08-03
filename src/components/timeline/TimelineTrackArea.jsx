/**
 * TimelineTrackArea.jsx
 * Right-side track area: clips, keyframes, scrollable timeline body, marquee selection.
 * Also renders the special layer clip displays (Adjustment, Null, Camera).
 */
import React from 'react'
import useStore from '../../store/useStore'
import InlineGraphEditor from '../GraphEditor'
import AudioWaveform from './AudioWaveform'
import { LAYER_TYPES, LAYER_META } from '../../layers/LayerTypes'
import { Trash2 } from 'lucide-react'

export default function TimelineTrackArea({
    activeComp, zoom, currentTime, selectedClip, selectedTrack,
    selectedKeyframes, trackAreaRef, trackRefs,
    handleAssetDrop, handleScroll, handleWheel, handleMarqueeStart,
    handleClipInteraction, handleKeyframeInteraction, handleEmptyAreaContextMenu
}) {
    const accentColor = useStore(s => s.accentColor)
    const expandedGraphProps = useStore(s => s.expandedGraphProps || [])
    const collapsedGroups = useStore(s => s.collapsedGroups || {})
    const setKeyframeEasing = useStore(s => s.setKeyframeEasing)
    const assets = useStore(s => s.assets)

    const renderKeyframes = (track, propName, propData, idx = null) => {
        if (!propData?.keyframes || propData.keyframes.length === 0) return null
        return propData.keyframes.map(kf => {
            const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id)
            return (
                <div
                    key={kf.id}
                    data-track={track.id}
                    data-prop={propName}
                    data-id={kf.id}
                    className="kf-diamond absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 cursor-move z-30 transition-transform hover:scale-125"
                    style={{
                        left: `${kf.time * zoom}px`,
                        backgroundColor: isSelected ? accentColor : '#9ca3af',
                        boxShadow: isSelected ? `0 0 4px ${accentColor}` : 'none'
                    }}
                    onMouseDown={(e) => handleKeyframeInteraction(e, track, propName, kf)}
                    onContextMenu={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        // First select this keyframe so setKeyframeEasing / deleteSelectedKeyframes targets it
                        const store = useStore.getState();
                        if (!store.selectedKeyframes.some(sk => sk.keyframeId === kf.id)) {
                            store.setSelectedKeyframes([{ trackId: track.id, propKey: propName, keyframeId: kf.id }]);
                        }
                        store.setContextMenu({
                            x: e.clientX, y: e.clientY,
                            options: [
                                {
                                    label: 'Remove Keyframe',
                                    icon: <Trash2 className="w-3.5 h-3.5 text-red-400" />,
                                    onClick: () => useStore.getState().deleteSelectedKeyframes()
                                },
                                { label: 'Linear',      onClick: () => useStore.getState().setKeyframeEasing('linear') },
                                { label: 'Ease In',      onClick: () => useStore.getState().setKeyframeEasing('ease-in') },
                                { label: 'Ease Out',     onClick: () => useStore.getState().setKeyframeEasing('ease-out') },
                                { label: 'Ease In/Out',  onClick: () => useStore.getState().setKeyframeEasing('ease-in-out') },
                                { label: 'Bezier (F9)',  onClick: () => useStore.getState().setKeyframeEasing('bezier') },
                                { label: 'Hold',         onClick: () => useStore.getState().setKeyframeEasing('hold') }
                            ]
                        })
                    }}
                />
            )
        })
    }

    const renderGraphEditor = (track, propName, propData, idx = null) => {
        const id = `${track.id}-${propName}-${idx}`
        if (!expandedGraphProps.includes(id)) return null
        return (
            <div className="h-[120px] w-full relative border-b border-white/5 bg-[#141414]">
                <InlineGraphEditor track={track} propKey={propName} idx={idx} activeComp={activeComp} />
            </div>
        )
    }

    const renderExpandedPropRow = (track, propName, isArray = false, idx = null) => {
        const propData = track.transform[propName]
        const hasGraph = expandedGraphProps.includes(`${track.id}-${propName}-${idx}`)
        return (
            <React.Fragment key={`${propName}-${idx}`}>
                <div className="h-6 w-full relative border-b border-white/5 bg-ae-panel/20">
                    <div className="absolute inset-0 bg-white/5 opacity-0 hover:opacity-100 pointer-events-none transition-opacity" />
                    {renderKeyframes(track, propName, propData, idx)}
                </div>
                {hasGraph && renderGraphEditor(track, propName, propData, idx)}
            </React.Fragment>
        )
    }

    // Special rendering for synthetic layers (Adjustment, Null, Camera)
    const getClipRenderStyle = (clip, track) => {
        if (clip.isAdjustment) return { bg: `${LAYER_META[LAYER_TYPES.ADJUSTMENT].color}40`, border: LAYER_META[LAYER_TYPES.ADJUSTMENT].color }
        if (clip.isNull) return { bg: `repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(255,255,255,0.1) 5px, rgba(255,255,255,0.1) 10px)`, border: LAYER_META[LAYER_TYPES.NULL].color }
        if (clip.isCamera) return { bg: `${LAYER_META[LAYER_TYPES.CAMERA].color}40`, border: LAYER_META[LAYER_TYPES.CAMERA].color }
        
        return { bg: track.color || '#2D8CFF', border: track.color || '#2D8CFF' }
    }

    const getClipLabel = (clip, track) => {
        if (clip.isAdjustment) return '🎛 Adjustment'
        if (clip.isNull) return '⬚ Null Object'
        if (clip.isCamera) return '📷 Camera'
        if (clip.isSolid || track.type === 'solid') return '⬜ Solid'
        return useStore.getState().assets.find(a => a.id === clip.assetId)?.name || 'Unknown'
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

    return (
        <div
            ref={trackAreaRef}
            className="flex-1 bg-ae-timeline relative overflow-x-auto overflow-y-auto pb-10 custom-scrollbar"
            onDragOver={e => e.preventDefault()}
            onDrop={(e) => handleAssetDrop(e, null)}
            onScroll={handleScroll}
            onMouseDown={handleMarqueeStart}
            onContextMenu={handleEmptyAreaContextMenu} // Right click for New Layer menu
        >
            <div className="min-h-full relative" style={{ width: `${activeComp ? activeComp.duration * zoom : 0}px` }}>
                {/* Vertical grid lines mapping to major ticks */}
                {activeComp && Array.from({ length: Math.ceil(activeComp.duration) + 1 }).map((_, i) => (
                    <div key={i} className="absolute top-0 bottom-0 w-px bg-white/[0.03] pointer-events-none" style={{ left: `${i * zoom}px` }} />
                ))}

                {activeComp?.tracks?.map((track, i) => {
                    const isSelected = selectedTrack === track.id
                    
                    const isPureAudioTrack = track.type === 'audio' || (track.clips && track.clips.length > 0 && track.clips.every(c => {
                        const a = assets.find(ass => ass.id === c.assetId);
                        return a && a.type === 'audio';
                    }));

                    const hasAudio = track.type === 'audio' || track.type === 'video' || track.type === 'composition' || track.transform?.volume !== undefined || (track.clips && track.clips.some(c => {
                        const a = assets.find(ass => ass.id === c.assetId);
                        return a && (a.type === 'audio' || a.type === 'video' || a.type === 'composition');
                    }));

                    return (
                        <div
                            key={track.id}
                            ref={el => { if (el) trackRefs.current[track.id] = el }}
                            className="flex flex-col relative"
                        >
                            <div
                                className={`h-7 border-b border-ae-border relative ${i % 2 === 0 ? 'bg-black/10' : 'bg-transparent'}`}
                                onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('bg-white/10') }}
                                onDragLeave={e => e.currentTarget.classList.remove('bg-white/10')}
                                onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('bg-white/10'); handleAssetDrop(e, track.id) }}
                            >
                                {/* Selection Highlight Row */}
                                {isSelected && <div className="absolute inset-0 pointer-events-none opacity-10" style={{ backgroundColor: accentColor }} />}
                                
                                {track.clips?.map(clip => {
                                    const isClipSelected = selectedClip?.clipId === clip.id
                                    const styles = getClipRenderStyle(clip, track)
                                    const label = getClipLabel(clip, track)
                                    const textColor = clip.isNull ? '#fff' : getContrastColor(styles.border)
                                    const asset = assets.find(a => a.id === clip.assetId)

                                    return (
                                        <div
                                            key={clip.id}
                                            className="absolute top-[3px] bottom-[3px] rounded-sm group overflow-hidden border transition-shadow cursor-grab active:cursor-grabbing hover:brightness-110"
                                            style={{
                                                left: `${clip.start * zoom}px`,
                                                width: `${clip.duration * zoom}px`,
                                                background: styles.bg,
                                                borderColor: styles.border,
                                                boxShadow: isClipSelected ? `0 0 0 1px white, 0 0 8px ${styles.border}` : 'none',
                                                zIndex: isClipSelected ? 10 : 1
                                            }}
                                            onMouseDown={(e) => handleClipInteraction(e, track, clip, 'move')}
                                            onDoubleClick={(e) => {
                                                e.stopPropagation();
                                                if (asset && asset.type === 'composition') {
                                                    useStore.getState().setActiveCompositionId(asset.id);
                                                }
                                            }}
                                        >
                                            {/* Audio Waveform visualizer */}
                                            {asset && (asset.type === 'audio' || asset.type === 'video') && asset.url && (
                                                <AudioWaveform 
                                                    url={asset.url}
                                                    duration={clip.duration}
                                                    sourceOffset={clip.sourceOffset || 0}
                                                    zoom={zoom}
                                                    color={asset.type === 'video' ? 'rgba(255, 255, 255, 0.45)' : (track.color || '#2D8CFF')}
                                                />
                                            )}
                                            
                                            <div
                                                className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 opacity-0 group-hover:opacity-100 transition-opacity z-10"
                                                onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeLeft')}
                                            />
                                            <span 
                                                className="absolute left-1.5 top-1/2 -translate-y-1/2 text-2xs truncate select-none drop-shadow-md font-medium z-10 pointer-events-none" 
                                                style={{ color: textColor, width: 'calc(100% - 12px)' }}
                                            >
                                                {label}
                                            </span>
                                            <div
                                                className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 opacity-0 group-hover:opacity-100 transition-opacity z-10"
                                                onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeRight')}
                                            />
                                        </div>
                                    )
                                })}
                            </div>

                            {/* Expanded properties rows */}
                            {track.expanded && (() => {
                                const isGroupOpen = (trackId, groupName, defaultOpen = false) => {
                                    const key = `${trackId}-${groupName}`;
                                    return collapsedGroups[key] !== undefined ? collapsedGroups[key] === true : defaultOpen;
                                };

                                const hasVisiblePropsFilter = track.visibleProps && track.visibleProps.length > 0;

                                if (hasVisiblePropsFilter) {
                                    return (
                                        <div className="flex flex-col border-b border-ae-border bg-black/30">
                                            {track.visibleProps.map(propKey => renderExpandedPropRow(track, propKey))}
                                        </div>
                                    );
                                }

                                return (
                                    <div className="flex flex-col border-b border-ae-border bg-black/30">
                                        {/* TEXT GROUP */}
                                        {track.type === 'text' && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Text', false) && (
                                                    <>
                                                        {renderExpandedPropRow(track, 'fontSize')}
                                                        {renderExpandedPropRow(track, 'tracking')}
                                                        {renderExpandedPropRow(track, 'lineHeight')}
                                                        {renderExpandedPropRow(track, 'strokeWidth')}
                                                        {renderExpandedPropRow(track, 'textSkew')}
                                                        {renderExpandedPropRow(track, 'textSkewAxis')}
                                                        {renderExpandedPropRow(track, 'textBlur')}

                                                        {/* Range Selector Sub-Group */}
                                                        <div className="h-5 bg-black/30 border-b border-white/5" />
                                                        {isGroupOpen(track.id, 'RangeSelector', true) && (
                                                            <>
                                                                {renderExpandedPropRow(track, 'rangeStart')}
                                                                {renderExpandedPropRow(track, 'rangeEnd')}
                                                                {renderExpandedPropRow(track, 'rangeOffset')}
                                                                {renderExpandedPropRow(track, 'rangeSmoothness')}
                                                            </>
                                                        )}

                                                        {/* Character Animators Sub-Group */}
                                                        <div className="h-5 bg-black/30 border-b border-white/5" />
                                                        {isGroupOpen(track.id, 'CharAnimators', true) && (
                                                            <>
                                                                {renderExpandedPropRow(track, 'charOffsetX')}
                                                                {renderExpandedPropRow(track, 'charOffsetY')}
                                                                {renderExpandedPropRow(track, 'charScaleX')}
                                                                {renderExpandedPropRow(track, 'charScaleY')}
                                                                {renderExpandedPropRow(track, 'charRotation')}
                                                                {renderExpandedPropRow(track, 'charOpacity')}
                                                            </>
                                                        )}
                                                    </>
                                                )}
                                            </>
                                        )}

                                        {/* TRANSFORM GROUP - OPEN BY DEFAULT */}
                                        {!isPureAudioTrack && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Transform', true) && (
                                                    <>
                                                        {renderExpandedPropRow(track, 'position')}
                                                        {renderExpandedPropRow(track, 'scale')}
                                                        {renderExpandedPropRow(track, 'rotation')}
                                                        {renderExpandedPropRow(track, 'opacity')}
                                                    </>
                                                )}
                                            </>
                                        )}
                                        {track.transform.fov && renderExpandedPropRow(track, 'fov')}
                                        {track.transform.zoom && renderExpandedPropRow(track, 'zoom')}
                                        
                                        {/* AUDIO GROUP */}
                                        {hasAudio && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Audio', true) && (
                                                    renderExpandedPropRow(track.transform.volume ? track : { ...track, transform: { ...track.transform, volume: { value: 100, keyframes: [] } } }, 'volume')
                                                )}
                                            </>
                                        )}
                                        
                                        {/* EFFECTS GROUP - Collapsed by default */}
                                        {track.effects && track.effects.length > 0 && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Effects', false) && track.effects.map(effect => (
                                                    <React.Fragment key={effect.instanceId}>
                                                        <div className="h-5 bg-black/30 border-b border-white/5" />
                                                        {isGroupOpen(track.id, `Effect-${effect.instanceId}`, true) && effect.controls.map(ctrl => {
                                                            const propKey = `effect_${effect.instanceId}_${ctrl.id}`;
                                                            return renderExpandedPropRow(track, propKey);
                                                        })}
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
        </div>
    )
}
