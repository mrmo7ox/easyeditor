import React from 'react'
import useStore from '../../store/useStore'
import { getKeyframeSides, getKeyframeHalfPath } from '../../utils/keyframeShape'
import InlineGraphEditor from '../GraphEditor'
import { GRAPH_EDITOR_HEIGHT } from '../../utils/graphEditorModel'
import AudioWaveform from './AudioWaveform'
import { LAYER_TYPES, LAYER_META } from '../../layers/LayerTypes'
import { Trash2, RefreshCw, Film, Volume2 } from 'lucide-react'
import { isTrackInActiveCaptionBatch } from '../../utils/captionBatch'
import { isKeyframeSelected } from '../../hooks/keyframeSelection'
import { getMaskProperties, getMaskPropKey, getMaskGroupKey } from '../../hooks/maskProperties'
import { MODEL_PROPERTIES } from '../../models/modelOptions'
import { CAMERA_DEPTH_PROPERTIES } from '../../engine/cameraDepth'
import { hasThreeDControls } from '../../engine/layer3d'
import { getEffectControls } from '../../effects/effectControls'
import { getWaveformClips, hasWaveform, WAVEFORM_ROW_HEIGHT } from '../../utils/timelineAudio'

export default function TimelineTrackArea({
    activeComp, zoom, selectedClip, selectedTrack,
    selectedKeyframes, trackAreaRef, trackRefs,
    handleAssetDrop, handleScroll, handleMarqueeStart,
    handleClipInteraction, handleKeyframeInteraction, handleEmptyAreaContextMenu
}) {
    const accentColor = useStore(s => s.accentColor)
    const expandedGraphProps = useStore(s => s.expandedGraphProps || [])
    const collapsedGroups = useStore(s => s.collapsedGroups || {})
    const assets = useStore(s => s.assets)
    const selectedTrackIds = useStore(s => s.selectedTrackIds || [])
    const trackRowHeight = useStore(s => s.trackRowHeight || 40)
    const replaceClipAsset = useStore(s => s.replaceClipAsset)
    const showCaptionStudio = useStore(s => s.showCaptionStudio)
    const captionStudioLastGroupId = useStore(s => s.captionStudioLastGroupId)
    const [replaceModalData, setReplaceModalData] = React.useState(null)

    const renderKeyframes = (track, propName, propData) => {
        if (!propData?.keyframes || propData.keyframes.length === 0) return null
        const sortedKeyframes = [...propData.keyframes].sort((a, b) => a.time - b.time)
        return sortedKeyframes.map((kf, kfIndex) => {
            const isSelected = isKeyframeSelected(selectedKeyframes, track.id, propName, kf.id)
            const { incoming, outgoing } = getKeyframeSides(sortedKeyframes, kfIndex)
            const fillColor = isSelected ? accentColor : '#9ca3af'
            return (
                <div
                    key={kf.id}
                    data-track={track.id}
                    data-prop={propName}
                    data-id={kf.id}
                    className="kf-diamond absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 cursor-move z-30 transition-transform hover:scale-125"
                    title={`In: ${incoming} / Out: ${outgoing}`}
                    style={{
                        left: `${kf.time * zoom}px`,
                        filter: isSelected ? `drop-shadow(0 0 3px ${accentColor})` : 'none'
                    }}
                    onMouseDown={(e) => handleKeyframeInteraction(e, track, propName, kf)}
                    onContextMenu={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        const store = useStore.getState();
                        if (!isKeyframeSelected(store.selectedKeyframes, track.id, propName, kf.id)) {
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
                >
                    <svg width="12" height="12" viewBox="0 0 12 12" className="pointer-events-none block">
                        <path d={getKeyframeHalfPath(incoming)} fill={fillColor} />
                        <path d={getKeyframeHalfPath(outgoing)} fill={fillColor} transform="translate(12 0) scale(-1 1)" />
                    </svg>
                </div>
            )
        })
    }

    const renderGraphEditor = (track, propName, propData, idx = null) => {
        const id = `${track.id}-${propName}-${idx}`
        if (!expandedGraphProps.includes(id)) return null
        return (
            <div className="w-full relative border-b border-white/5 bg-[#141414]" style={{ height: `${GRAPH_EDITOR_HEIGHT}px` }}>
                <InlineGraphEditor track={track} propKey={propName} idx={idx} activeComp={activeComp} />
            </div>
        )
    }

    const renderExpandedPropRow = (track, propName) => {
        const propData = track.transform[propName]
        const hasGraph = expandedGraphProps.includes(`${track.id}-${propName}-null`)
        return (
            <React.Fragment key={propName}>
                <div className="h-5 w-full relative border-b border-white/5 bg-ae-panel/20">
                    <div className="absolute inset-0 bg-white/5 opacity-0 hover:opacity-100 pointer-events-none transition-opacity" />
                    {renderKeyframes(track, propName, propData)}
                </div>
                {hasGraph && renderGraphEditor(track, propName, propData, null)}
            </React.Fragment>
        )
    }

    const getClipRenderStyle = (clip, track) => {
        if (clip.isAdjustment) return { bg: `${LAYER_META[LAYER_TYPES.ADJUSTMENT].color}40`, border: LAYER_META[LAYER_TYPES.ADJUSTMENT].color }
        if (clip.isNull) return { bg: `repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(255,255,255,0.1) 5px, rgba(255,255,255,0.1) 10px)`, border: LAYER_META[LAYER_TYPES.NULL].color }
        if (clip.isCamera) return { bg: `${LAYER_META[LAYER_TYPES.CAMERA].color}40`, border: LAYER_META[LAYER_TYPES.CAMERA].color }
        
        return { bg: track.color || '#2D8CFF', border: track.color || '#2D8CFF' }
    }

    const getClipLabel = (clip, track) => {
        if (clip.isAdjustment) return 'Adjustment'
        if (clip.isNull) return 'Null Object'
        if (clip.isCamera) return 'Camera'
        if (clip.isSolid || track.type === 'solid') return 'Solid'
        if (track.type === 'text') return track.textOptions?.text || track.name || 'Text'
        if (clip.isShape || track.type === 'shape') return track.name || 'Shape'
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
            onContextMenu={handleEmptyAreaContextMenu}
        >
            <div className="min-h-full relative" style={{ width: `${activeComp ? activeComp.duration * zoom : 0}px` }}>
                {activeComp && Array.from({ length: Math.ceil(activeComp.duration) + 1 }).map((_, i) => (
                    <div key={i} className="absolute top-0 bottom-0 w-px bg-white/[0.03] pointer-events-none" style={{ left: `${i * zoom}px` }} />
                ))}

                {activeComp?.tracks?.map((track, i) => {
                    const isSelected = selectedTrack === track.id || selectedTrackIds.includes(track.id)
                    const isCaptionBatch = isTrackInActiveCaptionBatch(track, showCaptionStudio, captionStudioLastGroupId)
                    
                    const isPureAudioTrack = track.type === 'audio' || (track.clips && track.clips.length > 0 && track.clips.every(c => {
                        const a = assets.find(ass => ass.id === c.assetId);
                        return a && a.type === 'audio';
                    }));

                    const hasAudio = track.type === 'audio' || track.type === 'video' || track.type === 'composition' || (track.clips && track.clips.some(c => {
                        const a = assets.find(ass => ass.id === c.assetId);
                        return a && (a.type === 'audio' || a.type === 'video' || a.type === 'composition');
                    }));

                    return (
                        <div
                            key={track.id}
                            ref={el => { if (el) trackRefs.current[track.id] = el; else delete trackRefs.current[track.id] }}
                            className="flex flex-col relative"
                        >
                            <div
                                className={`border-b border-ae-border relative shrink-0 ${i % 2 === 0 ? 'bg-black/10' : 'bg-transparent'}`}
                                style={{ height: `${trackRowHeight}px` }}
                                onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('bg-white/10') }}
                                onDragLeave={e => e.currentTarget.classList.remove('bg-white/10')}
                                onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('bg-white/10'); handleAssetDrop(e, track.id) }}
                            >
                                {isSelected && <div className="absolute inset-0 pointer-events-none opacity-10" style={{ backgroundColor: accentColor }} />}
                                {isCaptionBatch && !isSelected && <div className="absolute inset-0 pointer-events-none bg-ae-accent/5" />}
                                
                                {track.clips?.map(clip => {
                                    const isClipSelected = selectedClip?.clipId === clip.id
                                    const isClipHighlighted = isClipSelected || isSelected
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
                                                boxShadow: isClipHighlighted ? `0 0 0 1px white, 0 0 ${isClipSelected ? 12 : 8}px ${styles.border}` : 'none',
                                                zIndex: isClipHighlighted ? 10 : 1
                                            }}
                                            onMouseDown={(e) => handleClipInteraction(e, track, clip, 'move')}
                                            onContextMenu={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                useStore.getState().setSelectedClip({ trackId: track.id, clipId: clip.id });
                                                useStore.getState().setSelectedTrack(track.id);

                                                const asset = assets.find(a => a.id === clip.assetId);
                                                const assetType = asset?.type || track.type;
                                                const compatibleAssets = assets.filter(a => a.id !== clip.assetId && (
                                                    a.type === assetType ||
                                                    (assetType === 'video' && a.type === 'video') ||
                                                    (assetType === 'audio' && a.type === 'audio') ||
                                                    (assetType === 'image' && a.type === 'image')
                                                ));

                                                useStore.getState().setContextMenu({
                                                    x: e.clientX, y: e.clientY,
                                                    options: [
                                                        {
                                                            label: 'Replace Source Asset...',
                                                            icon: <RefreshCw size={14} className="text-amber-400" />,
                                                            onClick: () => setReplaceModalData({
                                                                trackId: track.id,
                                                                clipId: clip.id,
                                                                assetType: assetType || 'compatible',
                                                                compatibleAssets
                                                            })
                                                        },
                                                        {
                                                            label: 'Ripple Delete',
                                                            icon: <Trash2 size={14} className="text-red-400" />,
                                                            onClick: () => useStore.getState().rippleDeleteClip(track.id, clip.id)
                                                        },
                                                        {
                                                            label: 'Delete Clip',
                                                            icon: <Trash2 size={14} />,
                                                            onClick: () => useStore.getState().deleteSelection()
                                                        }
                                                    ]
                                                });
                                            }}
                                            onDoubleClick={(e) => {
                                                e.stopPropagation();
                                                if (asset && asset.type === 'composition') {
                                                    useStore.getState().setActiveCompositionId(asset.id);
                                                }
                                            }}
                                        >
                                            <div className="absolute top-0 left-0 right-0 h-4 bg-black/35 border-b border-white/10 flex items-center px-1.5 z-10 pointer-events-none">
                                                <span 
                                                    className="text-[10px] truncate select-none drop-shadow-md font-semibold" 
                                                    style={{ color: textColor, width: '100%' }}
                                                >
                                                    {label}
                                                </span>
                                            </div>

                                            {hasWaveform(asset, assets) && (
                                                <div className="absolute top-4 bottom-0 left-0 right-0 overflow-hidden pointer-events-none">
                                                    <AudioWaveform 
                                                        url={asset.url}
                                                        composition={asset.type === 'composition' ? { id: asset.id, assets } : null}
                                                        duration={clip.duration}
                                                        sourceOffset={clip.sourceOffset || 0}
                                                        zoom={zoom}
                                                        color="rgba(255, 255, 255, 0.55)"
                                                    />
                                                </div>
                                            )}
                                            
                                            <div
                                                className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 opacity-0 group-hover:opacity-100 transition-opacity z-20"
                                                onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeLeft')}
                                            />
                                            <div
                                                className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 opacity-0 group-hover:opacity-100 transition-opacity z-20"
                                                onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeRight')}
                                            />
                                        </div>
                                    )
                                })}
                            </div>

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

                                                        <div className="h-5 bg-black/30 border-b border-white/5" />
                                                        {isGroupOpen(track.id, 'RangeSelector', true) && (
                                                            <>
                                                                {renderExpandedPropRow(track, 'rangeStart')}
                                                                {renderExpandedPropRow(track, 'rangeEnd')}
                                                                {renderExpandedPropRow(track, 'rangeOffset')}
                                                                {renderExpandedPropRow(track, 'rangeSmoothness')}
                                                            </>
                                                        )}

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

                                        {!isPureAudioTrack && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Transform', true) && (
                                                    <>
                                                        {renderExpandedPropRow(track, 'anchorPoint')}
                                                        {renderExpandedPropRow(track, 'position')}
                                                        {hasThreeDControls(track) && renderExpandedPropRow(track, 'positionZ')}
                                                        {renderExpandedPropRow(track, 'scale')}
                                                        {hasThreeDControls(track) && renderExpandedPropRow(track, 'rotationX')}
                                                        {hasThreeDControls(track) && renderExpandedPropRow(track, 'rotationY')}
                                                        {renderExpandedPropRow(track, 'rotation')}
                                                        {renderExpandedPropRow(track, 'opacity')}
                                                    </>
                                                )}
                                            </>
                                        )}
                                        {track.type === 'model' && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Model', true) && MODEL_PROPERTIES.map(({ key }) => (
                                                    <React.Fragment key={key}>{renderExpandedPropRow(track, key)}</React.Fragment>
                                                ))}
                                            </>
                                        )}
                                        {track.transform.fov && renderExpandedPropRow(track, 'fov')}
                                        {track.transform.zoom && renderExpandedPropRow(track, 'zoom')}
                                        {track.type === 'camera' && CAMERA_DEPTH_PROPERTIES.filter(({ key }) => track.transform[key]).map(({ key }) => (
                                            <React.Fragment key={key}>{renderExpandedPropRow(track, key)}</React.Fragment>
                                        ))}
                                        
                                        {hasAudio && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Audio', true) && (
                                                    renderExpandedPropRow(track.transform.volume ? track : { ...track, transform: { ...track.transform, volume: { value: 100, keyframes: [] } } }, 'volume')
                                                )}
                                                {isGroupOpen(track.id, 'Audio', true) && getWaveformClips(track, assets).length > 0 && (
                                                    <>
                                                        <div className="h-5 bg-black/30 border-b border-white/5" />
                                                        {isGroupOpen(track.id, 'Waveform', true) && (
                                                            <div className="relative border-b border-white/5 bg-black/20" style={{ height: WAVEFORM_ROW_HEIGHT }}>
                                                                {getWaveformClips(track, assets).map(({ clip, asset }) => (
                                                                    <div key={clip.id} className="absolute top-1 bottom-1 overflow-hidden pointer-events-none" style={{ left: clip.start * zoom, width: clip.duration * zoom }}>
                                                                        <AudioWaveform url={asset.url} composition={asset.type === 'composition' ? { id: asset.id, assets } : null} duration={clip.duration} sourceOffset={clip.sourceOffset || 0} zoom={zoom} color="#b9d3bd" />
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </>
                                        )}
                                        
                                        {track.effects && track.effects.length > 0 && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Effects', false) && track.effects.map(effect => (
                                                    <React.Fragment key={effect.instanceId}>
                                                        <div className="h-5 bg-black/30 border-b border-white/5" />
                                                        {isGroupOpen(track.id, `Effect-${effect.instanceId}`, true) && getEffectControls(effect).map(ctrl => {
                                                            const propKey = `effect_${effect.instanceId}_${ctrl.id}`;
                                                            return renderExpandedPropRow(track, propKey);
                                                        })}
                                                    </React.Fragment>
                                                ))}
                                            </>
                                        )}

                                        {track.masks && track.masks.length > 0 && (
                                            <>
                                                <div className="h-5 bg-black/40 border-b border-white/5" />
                                                {isGroupOpen(track.id, 'Masks', true) && track.masks.map((mask, mIdx) => (
                                                    <React.Fragment key={mask.id || mIdx}>
                                                        <div className="h-5 bg-black/30 border-b border-white/5" />
                                                        {isGroupOpen(track.id, getMaskGroupKey(mask, mIdx), true) && getMaskProperties(mask).map(({ suffix }) => (
                                                            renderExpandedPropRow(track, getMaskPropKey(mask.id, suffix))
                                                        ))}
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
            {replaceModalData && (
                <div role="dialog" aria-modal="true" className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center select-none" onClick={() => setReplaceModalData(null)}>
                    <div className="bg-ae-panel border border-ae-border rounded-lg w-[420px] max-h-[400px] shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="h-10 border-b border-ae-border flex items-center justify-between px-4 bg-ae-surface">
                            <span className="font-semibold text-xs text-ae-text flex items-center gap-1.5">
                                <RefreshCw size={13} className="text-amber-400" />
                                Replace Source Asset ({replaceModalData.assetType})
                            </span>
                            <button className="text-ae-muted hover:text-white" onClick={() => setReplaceModalData(null)}>✕</button>
                        </div>
                        <div className="flex-1 overflow-y-auto p-3 space-y-1.5 custom-scrollbar text-2xs">
                            {replaceModalData.compatibleAssets.length === 0 ? (
                                <div className="p-4 text-center text-ae-muted italic">
                                    No compatible {replaceModalData.assetType} assets found in project. Import a matching asset first!
                                </div>
                            ) : (
                                replaceModalData.compatibleAssets.map(asset => (
                                    <div
                                        key={asset.id}
                                        className="flex items-center gap-3 p-2 rounded bg-ae-surface/50 border border-ae-border/40 hover:border-ae-accent hover:bg-ae-hover cursor-pointer transition-all"
                                        onClick={() => {
                                            replaceClipAsset(replaceModalData.trackId, replaceModalData.clipId, asset.id);
                                            setReplaceModalData(null);
                                        }}
                                    >
                                        <div className="w-10 h-10 rounded bg-black/40 border border-ae-border flex items-center justify-center shrink-0 overflow-hidden">
                                            {asset.type === 'image' || asset.type === 'video' ? (
                                                asset.url ? <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" /> : <Film size={16} className="text-ae-muted" />
                                            ) : (
                                                <Volume2 size={16} className="text-ae-accent" />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold text-ae-text truncate">{asset.name}</div>
                                            <div className="text-[9px] text-ae-muted font-mono flex items-center gap-2 mt-0.5">
                                                <span className="uppercase">{asset.type}</span>
                                                {asset.duration > 0 && <span>{asset.duration.toFixed(2)}s</span>}
                                                {asset.width > 0 && <span>{asset.width}x{asset.height}</span>}
                                            </div>
                                        </div>
                                        <span className="text-[10px] text-ae-accent font-bold px-2 py-1 bg-ae-accent/20 rounded">Select</span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
