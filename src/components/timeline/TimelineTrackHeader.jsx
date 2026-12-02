import React from 'react'
import useStore from '../../store/useStore'
import ScrubbableInput from '../ScrubbableInput'
import { getInterpolatedValue, findKeyframeIndexAtTime } from '../../utils/interpolation'
import { ChevronRight, ChevronDown, Eye, EyeOff, Volume2, VolumeX, Lock, Unlock, TrendingUp, Diamond, Sparkles, Box, AudioLines, Link2, Unlink2, Layers, RotateCcw } from 'lucide-react'
import { BLEND_MODES } from '../../utils/blendModes'
import { isTrackInActiveCaptionBatch } from '../../utils/captionBatch'
import { writePropValueAtTime } from '../../hooks/keyframeValue'
import { getMaskProperties, getMaskPropKey, getMaskGroupKey } from '../../hooks/maskProperties'
import { GRAPH_EDITOR_HEIGHT } from '../../utils/graphEditorModel'
import { MODEL_PROPERTIES } from '../../models/modelOptions'
import { CAMERA_DEPTH_PROPERTIES } from '../../engine/cameraDepth'
import { hasThreeDControls } from '../../engine/layer3d'
import { parseLayerIds } from '../../engine/particleSources'
import { getEffectControls } from '../../effects/effectControls'
import { getWaveformClips, WAVEFORM_ROW_HEIGHT } from '../../utils/timelineAudio'

const PROP_CHANGE_LABELS = {
    opacity: 'Change Opacity',
    position: 'Change Position',
    scale: 'Change Scale',
    rotation: 'Change Rotation',
    anchorPoint: 'Change Anchor Point',
    volume: 'Change Volume',
    positionZ: 'Change Z Position',
    rotationX: 'Change X Rotation',
    rotationY: 'Change Y Rotation',
}

const MODEL_CHANGE_LABELS = Object.fromEntries(MODEL_PROPERTIES.map(({ key, label }) => [key, `Change ${label}`]))

const getPropChangeLabel = (propKey) => PROP_CHANGE_LABELS[propKey] || MODEL_CHANGE_LABELS[propKey]
    || `Change ${propKey ? propKey.charAt(0).toUpperCase() + propKey.slice(1) : 'Transform'}`

const computeNextPropValue = (prop, time, val, isArray, idx, locked) => {
    if (!isArray) return val
    let current = getInterpolatedValue(prop, time)
    if (typeof current === 'number') current = [current, current]
    const next = [...(current || [0, 0, 0])]
    const oldVal = next[idx] || 1
    next[idx] = val
    if (locked) {
        const otherIdx = idx === 0 ? 1 : 0
        next[otherIdx] *= (val / oldVal)
    }
    return next
}

const stopPropagation = (e) => e.stopPropagation()

const ResetButton = ({ title, onReset }) => (
    <button
        type="button"
        title={title}
        onClick={(e) => { e.stopPropagation(); onReset() }}
        className="ml-auto flex items-center gap-0.5 px-1 rounded text-ae-muted hover:text-ae-accent hover:bg-white/10 normal-case tracking-normal font-normal shrink-0"
    >
        <RotateCcw className="w-2.5 h-2.5" />
        <span>Reset</span>
    </button>
)

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i

const getValueKind = (control, value) => {
    if (control?.type === 'color' || control?.type === 'select' || control?.type === 'checkbox' || control?.type === 'layers') return control.type
    if (typeof value === 'string') return HEX_COLOR_PATTERN.test(value) ? 'color' : 'text'
    return 'number'
}

const findEffectControl = (track, propKey) => {
    for (const effect of track.effects || []) {
        const control = getEffectControls(effect).find(ctrl => `effect_${effect.instanceId}_${ctrl.id}` === propKey)
        if (control) return control
    }
    return null
}

function DiscreteValue({ kind, value, control, trackId, propKey }) {
    const setValue = (next, commitLabel) => useStore.getState().updateTracksTransformProperty([trackId], propKey, next, { commitLabel })
    const label = getPropChangeLabel(propKey)

    if (kind === 'color') {
        const color = HEX_COLOR_PATTERN.test(value) ? value : (control?.default ?? '#000000')
        return (
            <span className="flex items-center gap-1" onClick={stopPropagation}>
                <input
                    type="color"
                    value={color}
                    onFocus={() => useStore.getState().commitHistory(label)}
                    onChange={(e) => setValue(e.target.value)}
                    className="w-4 h-4 rounded border border-ae-border bg-transparent cursor-pointer p-0"
                />
                <span className="font-mono text-[10px] text-ae-accent">{color}</span>
            </span>
        )
    }
    if (kind === 'select') {
        return (
            <select
                className="max-w-[80px] bg-black/40 border border-ae-border rounded px-1 text-ae-accent font-mono text-[10px] outline-none cursor-pointer"
                value={value ?? control?.default ?? ''}
                onClick={stopPropagation}
                onChange={(e) => setValue(e.target.value, label)}
            >
                {(control?.options || []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
            </select>
        )
    }
    if (kind === 'layers') {
        const count = parseLayerIds(value).length
        return (
            <span className="flex items-center gap-1 font-mono text-[10px] text-ae-accent" title="Choose source layers in Effect Controls">
                <Layers size={10} />
                {count ? `${count} layer${count > 1 ? 's' : ''}` : 'This layer'}
            </span>
        )
    }
    if (kind === 'checkbox') {
        return (
            <input
                type="checkbox"
                checked={!!value}
                onClick={stopPropagation}
                onChange={(e) => setValue(e.target.checked ? 1 : 0, label)}
                className="accent-ae-accent w-3 h-3 cursor-pointer"
            />
        )
    }
    return <span className="font-mono text-[10px] text-ae-accent truncate max-w-[80px]">{String(value)}</span>
}

function CurrentValue({ propData, isArray, idx, trackId, propKey, locked, control }) {
    const currentTime = useStore(s => s.currentTime)
    let currentValue = getInterpolatedValue(propData, currentTime)
    if (isArray && typeof currentValue === 'number') {
        currentValue = [currentValue, currentValue]
    }
    const displayValue = isArray ? (currentValue?.[idx] ?? 0) : (currentValue ?? control?.default ?? 0)
    const kind = isArray ? 'number' : getValueKind(control, displayValue)

    const handleChange = (val) => {
        const state = useStore.getState()
        const time = state.currentTime
        state.updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id !== trackId) return t
                const prop = t.transform?.[propKey]
                const nextValue = computeNextPropValue(prop, time, val, isArray, idx, locked)
                return { ...t, transform: { ...t.transform, [propKey]: writePropValueAtTime(prop, nextValue, time) } }
            })
        }))
    }

    if (kind !== 'number') return <DiscreteValue kind={kind} value={displayValue} control={control} trackId={trackId} propKey={propKey} />

    return (
        <ScrubbableInput
            className={`font-mono min-w-[32px] text-right ${propData?.keyframes?.length > 0 ? 'text-red-400' : 'text-ae-accent'}`}
            value={displayValue}
            onDragStart={() => useStore.getState().commitHistory(getPropChangeLabel(propKey))}
            onChange={handleChange}
        />
    )
}

function KeyframeToggleButton({ trackId, propKey, keyframes }) {
    const currentTime = useStore(s => s.currentTime)
    const isOnKeyframe = findKeyframeIndexAtTime(keyframes, currentTime) >= 0
    const isAnimated = Array.isArray(keyframes) && keyframes.length > 0
    const stateClass = isOnKeyframe
        ? 'text-ae-accent opacity-100'
        : isAnimated ? 'text-ae-accent/70 opacity-90' : 'opacity-50 group-hover:opacity-100'

    return (
        <button
            className={`mr-1 flex items-center justify-center w-4 h-4 shrink-0 rounded hover:text-ae-accent hover:bg-white/10 ${stateClass}`}
            onClick={() => useStore.getState().toggleKeyframe(trackId, propKey)}
            title={isOnKeyframe ? 'Remove Keyframe at Current Time' : 'Add Keyframe at Current Time'}
        >
            <Diamond size={10} className={isOnKeyframe ? 'fill-current' : ''} />
        </button>
    )
}

export default function TimelineTrackHeader({
    activeComp, selectedTrack, headersRef,
    handleTrackContextMenu
}) {
    const accentColor = useStore(s => s.accentColor)
    const collapsedGroups = useStore(s => s.collapsedGroups || {})
    const toggleTrackGroup = useStore(s => s.toggleTrackGroup)
    const selectedTrackIds = useStore(s => s.selectedTrackIds || [])
    const selectedMaskId = useStore(s => s.selectedMaskId)
    const toggleTrackSelection = useStore(s => s.toggleTrackSelection)
    const selectTrackRange = useStore(s => s.selectTrackRange)
    const trackRowHeight = useStore(s => s.trackRowHeight || 40)
    const layerPanelWidth = useStore(s => s.timelineLayerPanelWidth)
    const toggleTrackProperty = useStore(s => s.toggleTrackProperty)
    const updateTrackProperty = useStore(s => s.updateTrackProperty)
    const reorderTrack = useStore(s => s.reorderTrack)
    const setTrackParent = useStore(s => s.setTrackParent)
    const assets = useStore(s => s.assets)
    const showCaptionStudio = useStore(s => s.showCaptionStudio)
    const captionStudioLastGroupId = useStore(s => s.captionStudioLastGroupId)
    const expandedGraphProps = useStore(s => s.expandedGraphProps || [])
    const colorEditTrackRef = React.useRef(null)
    const [proportionLinkedTrackIds, setProportionLinkedTrackIds] = React.useState([])
    const toggleProportionLink = (trackId) => setProportionLinkedTrackIds(ids => ids.includes(trackId) ? ids.filter(id => id !== trackId) : [...ids, trackId])

    const applyTrackColor = (trackId, color) => {
        const state = useStore.getState()
        if (colorEditTrackRef.current !== trackId) {
            state.commitHistory('Change Layer Color')
            colorEditTrackRef.current = trackId
        }
        state.updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => t.id === trackId ? { ...t, color } : t)
        }))
    }

    const renderGraphSpacer = (trackId, propKey) => (
        expandedGraphProps.includes(`${trackId}-${propKey}-null`)
            ? <div className="w-full border-b border-white/5 bg-black/20 shrink-0" style={{ height: `${GRAPH_EDITOR_HEIGHT}px` }} />
            : null
    )

    const renderInlineProperty = (trackId, transform, propName, propKey, isArray = false, idx = null, suffix = '', control = null) => {
        const propData = transform[propKey]
        const toggleGraphProp = useStore.getState().toggleGraphProp

        return (
            <React.Fragment key={propKey}>
            <div className="h-5 flex items-center pl-10 pr-2 border-b border-white/5 text-2xs text-ae-muted group overflow-hidden shrink-0">
                <KeyframeToggleButton trackId={trackId} propKey={propKey} keyframes={propData?.keyframes} />
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 shrink-0 rounded hover:text-ae-accent hover:bg-white/10 ${expandedGraphProps.includes(`${trackId}-${propKey}-${idx}`) ? 'text-ae-accent' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleGraphProp(trackId, propKey, idx)}
                    title="Toggle Graph Mode"
                >
                    <TrendingUp size={10} />
                </button>
                <span className="flex-1 min-w-0 truncate text-left cursor-pointer hover:text-white transition-colors select-none text-[11px]" title={propName} onClick={() => useStore.getState().handlePropertyClick?.(trackId, propKey, propData)}>{propName}</span>
                <div className="shrink-0 flex gap-1 items-center justify-end ml-2 mr-2">
                    <CurrentValue propData={propData} isArray={isArray} idx={idx} trackId={trackId} propKey={propKey} control={control} />
                    <span className="text-ae-muted/50 text-[10px] w-3 text-left">{suffix}</span>
                </div>
            </div>
            {renderGraphSpacer(trackId, propKey)}
            </React.Fragment>
        )
    }

    const renderVectorProperty = (trackId, transform, propName, propKey, hasLock = false) => {
        const propData = transform[propKey]
        const isLinked = hasLock && proportionLinkedTrackIds.includes(trackId)
        const toggleGraphProp = useStore.getState().toggleGraphProp

        return (
            <React.Fragment key={propKey}>
            <div className="h-5 flex items-center pl-10 pr-2 border-b border-white/5 text-2xs text-ae-muted group overflow-hidden shrink-0">
                <KeyframeToggleButton trackId={trackId} propKey={propKey} keyframes={propData?.keyframes} />
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 shrink-0 rounded hover:text-ae-accent hover:bg-white/10 ${expandedGraphProps.includes(`${trackId}-${propKey}-null`) ? 'text-ae-accent' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleGraphProp(trackId, propKey, null)}
                    title="Toggle Graph Mode"
                >
                    <TrendingUp size={10} />
                </button>
                <span className="flex-1 min-w-0 truncate text-left cursor-pointer hover:text-white transition-colors select-none text-[11px]" title={propName} onClick={() => useStore.getState().handlePropertyClick?.(trackId, propKey, propData)}>{propName}</span>
                <div className="shrink-0 flex gap-2 items-center justify-end ml-2 mr-2">
                    {hasLock && (
                        <button
                            className={`flex items-center justify-center w-4 h-4 rounded hover:bg-white/10 ${isLinked ? 'text-ae-accent' : 'text-ae-muted/50 hover:text-white'}`}
                            onClick={() => toggleProportionLink(trackId)}
                            title={isLinked ? 'Proportions linked: X and Y change together' : 'Link proportions'}
                        >
                            {isLinked ? <Link2 size={10} /> : <Unlink2 size={10} />}
                        </button>
                    )}
                    <div className="flex items-center">
                        <span className="text-ae-muted/30 mr-1">X</span>
                        <CurrentValue propData={propData} isArray={true} idx={0} trackId={trackId} propKey={propKey} locked={isLinked} />
                    </div>
                    <div className="flex items-center">
                        <span className="text-ae-muted/30 mr-1">Y</span>
                        <CurrentValue propData={propData} isArray={true} idx={1} trackId={trackId} propKey={propKey} locked={isLinked} />
                    </div>
                </div>
            </div>
            {renderGraphSpacer(trackId, propKey)}
            </React.Fragment>
        )
    }

    const renderGenericProperty = (track, propKey) => {
        const maskMatch = (track.masks || []).flatMap(mask => getMaskProperties(mask).map(p => ({ mask, p })))
            .find(({ mask, p }) => getMaskPropKey(mask.id, p.suffix) === propKey)
        if (maskMatch) {
            const maskIndex = track.masks.indexOf(maskMatch.mask)
            return renderInlineProperty(track.id, track.transform, `Mask ${maskIndex + 1} ${maskMatch.p.label}`, propKey, false, null, maskMatch.p.unit)
        }
        const value = getInterpolatedValue(track.transform?.[propKey], 0)
        if (Array.isArray(value)) return renderVectorProperty(track.id, track.transform, propKey, propKey)
        const control = findEffectControl(track, propKey)
        return renderInlineProperty(track.id, track.transform, control?.label ?? propKey, propKey, false, null, '', control)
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
            <div ref={headersRef} className="bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative" style={{ width: `${layerPanelWidth}px` }}>
                <div className="p-2 text-2xs text-ae-muted text-center mt-8">No Composition</div>
            </div>
        )
    }

    return (
        <div ref={headersRef} className="bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative flex flex-col" style={{ width: `${layerPanelWidth}px` }} onClick={() => { toggleTrackSelection(null, false); useStore.getState().setSelectedClip(null); }}>
            {activeComp.tracks?.map((track, i) => {
                const isSelected = selectedTrack === track.id || selectedTrackIds.includes(track.id)
                const isCaptionBatch = isTrackInActiveCaptionBatch(track, showCaptionStudio, captionStudioLastGroupId)
                const rowTextColor = isSelected ? getContrastColor(accentColor) : undefined
                
                const parentOptions = activeComp.tracks.filter(t => t.id !== track.id)
                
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
                                e.stopPropagation()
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
                            <button
                                className={`w-4 flex justify-center items-center text-center mr-1 hover:opacity-100 transition-transform ${track.expanded ? 'rotate-90' : ''}`}
                                style={{ color: rowTextColor || '' }}
                                onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'expanded') }}
                            >
                                <ChevronRight size={12} />
                            </button>

                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button style={{ color: rowTextColor || '' }} className="hover:opacity-100 opacity-70" onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'visible') }}>
                                    {track.visible !== false ? (
                                        <Eye size={12} />
                                    ) : (
                                        <EyeOff size={12} className="opacity-50" />
                                    )}
                                </button>
                            </div>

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

                            {!isPureAudioTrack && track.type !== 'camera' && track.type !== 'adjustment' && (
                            <div className="w-5 text-center flex items-center justify-center mr-1">
                                <button
                                    className={`w-5 h-5 flex items-center justify-center rounded hover:bg-black/10 ${track.threeD ? '' : 'opacity-30'}`}
                                    style={{ color: isSelected ? rowTextColor : (track.threeD ? accentColor : '') }}
                                    onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'threeD') }}
                                    title="3D Layer"
                                >
                                    <Box size={12} />
                                </button>
                            </div>
                            )}

                            {!isPureAudioTrack && (
                            <select
                                className="w-[65px] bg-[#1a1a1a] text-white text-[9px] border border-[#333] rounded outline-none mr-2 cursor-pointer hover:border-[#858585] py-0.5 px-1 shrink-0"
                                onFocus={e => e.target.style.borderColor = accentColor}
                                onBlur={e => e.target.style.borderColor = ''}
                                value={track.blendMode || 'source-over'}
                                onChange={(e) => updateTrackProperty(track.id, 'blendMode', e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                            >
                                {BLEND_MODES.map(mode => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
                            </select>
                            )}

                            <div className="w-3 h-3 rounded-sm mr-1.5 shrink-0 overflow-hidden border border-white/20 relative cursor-pointer" title="Change layer color">
                                <input
                                    type="color"
                                    value={track.color || '#2D8CFF'}
                                    onChange={(e) => applyTrackColor(track.id, e.target.value)}
                                    onBlur={() => { colorEditTrackRef.current = null }}
                                    onClick={stopPropagation}
                                    className="absolute -inset-2 w-8 h-8 cursor-pointer opacity-0"
                                />
                                <div className="w-full h-full pointer-events-none" style={{ backgroundColor: track.color || '#2D8CFF' }} />
                            </div>

                            <div className="flex items-center gap-1 flex-1 min-w-[40px] mr-2 overflow-hidden">
                                {track.isCaption && (
                                    <span title="Auto-Generated Caption Layer" className="shrink-0 text-ae-accent">
                                        <Sparkles size={10} className="fill-ae-accent/30" />
                                    </span>
                                )}
                                <span className="truncate font-bold text-xs text-white tracking-wide flex-1" style={{ color: rowTextColor || '#ffffff' }} title={track.name}>
                                    {track.name}
                                </span>
                            </div>

                            {!isPureAudioTrack && (
                            <div className="shrink-0 flex justify-end">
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
                        
                        {track.expanded && (() => {
                            const isGroupOpen = (trackId, groupName, defaultOpen = false) => {
                                const key = `${trackId}-${groupName}`;
                                return collapsedGroups[key] !== undefined ? collapsedGroups[key] === true : defaultOpen;
                            };

                            const hasVisiblePropsFilter = track.visibleProps && track.visibleProps.length > 0;

                            if (hasVisiblePropsFilter) {
                                return (
                                    <div className="flex flex-col bg-ae-surface/30 border-b border-ae-border" onClick={stopPropagation}>
                                        {track.visibleProps.map(propKey => {
                                            if (propKey === 'anchorPoint') return <React.Fragment key={propKey}>{renderVectorProperty(track.id, track.transform, 'Anchor Point', 'anchorPoint', false, 'px')}</React.Fragment>;
                                            if (propKey === 'position') return <React.Fragment key={propKey}>{renderVectorProperty(track.id, track.transform, 'Position', 'position', false, 'px')}</React.Fragment>;
                                            if (propKey === 'scale') return <React.Fragment key={propKey}>{renderVectorProperty(track.id, track.transform, 'Scale', 'scale', true, '%')}</React.Fragment>;
                                            if (propKey === 'rotation') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, hasThreeDControls(track) ? 'Z Rotation' : 'Rotation', 'rotation', false, null, '°')}</React.Fragment>;
                                            if (propKey === 'positionZ') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Z Position', 'positionZ', false, null, 'px')}</React.Fragment>;
                                            if (propKey === 'rotationX') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'X Rotation', 'rotationX', false, null, '°')}</React.Fragment>;
                                            if (propKey === 'rotationY') return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, 'Y Rotation', 'rotationY', false, null, '°')}</React.Fragment>;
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

                                            const cameraDepthProperty = track.type === 'camera' && CAMERA_DEPTH_PROPERTIES.find(p => p.key === propKey);
                                            if (cameraDepthProperty) return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, cameraDepthProperty.label, propKey, false, null, cameraDepthProperty.unit, cameraDepthProperty.control)}</React.Fragment>;

                                            const modelProperty = MODEL_PROPERTIES.find(p => p.key === propKey);
                                            if (modelProperty) return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, modelProperty.label, propKey, false, null, modelProperty.unit)}</React.Fragment>;

                                            if (propKey.startsWith('effect_') && track.effects) {
                                                for (const fx of track.effects) {
                                                    for (const ctrl of getEffectControls(fx)) {
                                                        const k = `effect_${fx.instanceId}_${ctrl.id}`;
                                                        if (k === propKey) {
                                                            return <React.Fragment key={propKey}>{renderInlineProperty(track.id, track.transform, `${fx.name}: ${ctrl.label}`, propKey, false, null, '')}</React.Fragment>;
                                                        }
                                                    }
                                                }
                                            }
                                            return <React.Fragment key={propKey}>{renderGenericProperty(track, propKey)}</React.Fragment>;
                                        })}
                                    </div>
                                );
                            }

                            return (
                                <div className="flex flex-col bg-ae-surface/30 border-b border-ae-border" onClick={stopPropagation}>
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
                                                <ResetButton title="Reset Transform to default values" onReset={() => useStore.getState().resetLayerTransforms([track.id])} />
                                            </div>

                                            {isGroupOpen(track.id, 'Transform', true) && (
                                                <>
                                                    {renderVectorProperty(track.id, track.transform, 'Anchor Point', 'anchorPoint', false, 'px')}
                                                    {renderVectorProperty(track.id, track.transform, 'Position', 'position', false, 'px')}
                                                    {hasThreeDControls(track) && renderInlineProperty(track.id, track.transform, 'Z Position', 'positionZ', false, null, 'px')}
                                                    {renderVectorProperty(track.id, track.transform, 'Scale', 'scale', true, '%')}
                                                    {hasThreeDControls(track) && renderInlineProperty(track.id, track.transform, 'X Rotation', 'rotationX', false, null, '°')}
                                                    {hasThreeDControls(track) && renderInlineProperty(track.id, track.transform, 'Y Rotation', 'rotationY', false, null, '°')}
                                                    {renderInlineProperty(track.id, track.transform, hasThreeDControls(track) ? 'Z Rotation' : 'Rotation', 'rotation', false, null, '°')}
                                                    {renderInlineProperty(track.id, track.transform, 'Opacity', 'opacity', false, null, '%')}
                                                </>
                                            )}
                                        </>
                                    )}
                                    {track.type === 'model' && (
                                        <>
                                            <div
                                                onClick={() => toggleTrackGroup(track.id, 'Model', true)}
                                                className="pl-6 pr-2 h-5 bg-black/40 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                            >
                                                {isGroupOpen(track.id, 'Model', true) ? (
                                                    <ChevronDown className="w-3 h-3 text-cyan-300" />
                                                ) : (
                                                    <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                )}
                                                <Box className="w-3 h-3 text-cyan-300" />
                                                <span className="uppercase tracking-wider text-cyan-300 font-mono text-[9px]">3D Model</span>
                                            </div>
                                            {isGroupOpen(track.id, 'Model', true) && MODEL_PROPERTIES.map(({ key, label, unit }) => (
                                                <React.Fragment key={key}>{renderInlineProperty(track.id, track.transform, label, key, false, null, unit)}</React.Fragment>
                                            ))}
                                        </>
                                    )}
                                    {track.transform.fov && renderInlineProperty(track.id, track.transform, 'FOV', 'fov', false, null, '°')}
                                    {track.transform.zoom && renderInlineProperty(track.id, track.transform, 'Zoom', 'zoom', false, null, '%')}
                                    {track.type === 'camera' && CAMERA_DEPTH_PROPERTIES.filter(({ key }) => track.transform[key]).map(({ key, label, unit, control }) => (
                                        <React.Fragment key={key}>{renderInlineProperty(track.id, track.transform, label, key, false, null, unit, control)}</React.Fragment>
                                    ))}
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
                                            {isGroupOpen(track.id, 'Audio', true) && getWaveformClips(track, assets).length > 0 && (
                                                <>
                                                    <div
                                                        onClick={() => toggleTrackGroup(track.id, 'Waveform', true)}
                                                        className="pl-8 pr-2 h-5 bg-black/30 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors"
                                                    >
                                                        {isGroupOpen(track.id, 'Waveform', true) ? (
                                                            <ChevronDown className="w-3 h-3 text-green-300" />
                                                        ) : (
                                                            <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                        )}
                                                        <AudioLines className="w-3 h-3 text-green-300" />
                                                        <span className="uppercase tracking-wider text-green-300 font-mono text-[9px]">Waveform</span>
                                                    </div>
                                                    {isGroupOpen(track.id, 'Waveform', true) && (
                                                        <div className="pl-14 pr-2 border-b border-white/5 text-[11px] text-ae-muted flex items-center select-none" style={{ height: WAVEFORM_ROW_HEIGHT }}>
                                                            Waveform
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </>
                                    )}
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
                                                        <ResetButton title="Reset Effect to default values" onReset={() => useStore.getState().resetLayerEffects([track.id], [effect.instanceId])} />
                                                    </div>

                                                    {isGroupOpen(track.id, `Effect-${effect.instanceId}`, true) && getEffectControls(effect).map(ctrl => {
                                                        const propKey = `effect_${effect.instanceId}_${ctrl.id}`;
                                                        return renderInlineProperty(track.id, track.transform, ctrl.label, propKey, false, null, '', ctrl);
                                                    })}
                                                </React.Fragment>
                                            ))}
                                        </>
                                    )}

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
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            const state = useStore.getState()
                                                            if (state.selectedTrack !== track.id) state.setSelectedTrack(track.id)
                                                            state.setSelectedMaskId(mask.id)
                                                        }}
                                                        className={`pl-8 pr-2 h-5 border-b border-white/5 text-[10px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/5 select-none transition-colors ${selectedMaskId === mask.id ? 'bg-amber-400/20' : 'bg-black/30'}`}
                                                    >
                                                        <span
                                                            className="flex items-center"
                                                            onClick={(e) => { e.stopPropagation(); toggleTrackGroup(track.id, getMaskGroupKey(mask, mIdx), true) }}
                                                        >
                                                            {isGroupOpen(track.id, getMaskGroupKey(mask, mIdx), true) ? (
                                                                <ChevronDown className="w-3 h-3 text-amber-300" />
                                                            ) : (
                                                                <ChevronRight className="w-3 h-3 text-ae-muted" />
                                                            )}
                                                        </span>
                                                        <div className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0 ml-0.5" style={{ backgroundColor: mask.color || '#ffab40' }} />
                                                        <span className="uppercase tracking-wider text-amber-300 font-mono text-[9px] truncate">Mask {mIdx + 1} ({mask.type})</span>
                                                    </div>

                                                    {isGroupOpen(track.id, getMaskGroupKey(mask, mIdx), true) && getMaskProperties(mask).map(({ suffix, label, unit }) => (
                                                        renderInlineProperty(track.id, track.transform, label, getMaskPropKey(mask.id, suffix), false, null, unit)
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
            <div
                className="flex-1 min-h-10 border-t-2 border-transparent"
                onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes('trackindex')) return
                    e.preventDefault()
                    e.currentTarget.classList.replace('border-transparent', 'border-ae-accent')
                }}
                onDragLeave={(e) => e.currentTarget.classList.replace('border-ae-accent', 'border-transparent')}
                onDrop={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    e.currentTarget.classList.replace('border-ae-accent', 'border-transparent')
                    const dragIndex = parseInt(e.dataTransfer.getData('trackIndex'))
                    if (!isNaN(dragIndex)) reorderTrack(dragIndex, activeComp.tracks.length)
                }}
            />
        </div>
    )
}
