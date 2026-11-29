import { createElement, useMemo, useState } from 'react'
import { Gauge, Spline, Split } from 'lucide-react'
import useStore from '../store/useStore'
import { createDragGesture } from '../hooks/dragGesture'
import { isKeyframeSelected, isSameKeyframe } from '../hooks/keyframeSelection'
import { readHandle, writeHandles, getHandleSlope, getDimDelta } from '../utils/keyframeHandles'
import {
    GRAPH_EDITOR_HEIGHT, clampInfluence, getGraphUnit, isGraphableValue, getDimKeys, getDominantDimPos,
    buildSpeedModel, buildValueModel, getGridValues, formatGridNumber, getTimeGridStep,
} from '../utils/graphEditorModel'

const PLOT_TOP = 30
const PLOT_BOTTOM = GRAPH_EDITOR_HEIGHT - 10
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP
const KEYFRAME_COLOR = '#f5c518'
const KEYFRAME_SIZE = 7
const HANDLE_DOT_RADIUS = 3
const HANDLE_HIT_RADIUS = 7
const FLAT_VALUE_HANDLE_FALLBACK_PX = PLOT_HEIGHT * 0.2

const GRAPH_MODES = [
    { mode: 'speed', icon: Gauge, title: 'Speed Graph' },
    { mode: 'value', icon: Spline, title: 'Value Graph' },
]

const toolbarButtonClass = (active) => `flex items-center justify-center w-5 h-5 rounded transition-colors ${active ? 'bg-ae-accent/30 text-ae-accent' : 'text-white/60 hover:text-white hover:bg-white/10'}`

const toY = (value, scale) => PLOT_BOTTOM - ((value - scale.bottom) / (scale.top - scale.bottom)) * PLOT_HEIGHT

const constrainDrag = (evt, startX, startY) => {
    const dx = evt.clientX - startX
    const dy = evt.clientY - startY
    if (!evt.shiftKey) return { dx, dy }
    return Math.abs(dx) > Math.abs(dy) ? { dx, dy: 0 } : { dx: 0, dy }
}

const listenToDrag = (onMove) => {
    const onUp = () => {
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
}

const updatePropKeyframes = (trackId, propKey, mapKeyframe) => {
    useStore.getState().updateActiveComposition(comp => ({
        ...comp,
        tracks: comp.tracks.map(t => {
            const prop = t.id === trackId ? t.transform?.[propKey] : null
            if (!prop?.keyframes) return t
            return { ...t, transform: { ...t.transform, [propKey]: { ...prop, keyframes: prop.keyframes.map(mapKeyframe) } } }
        })
    }))
}

const curvePath = (curve, scale, toX) => curve.segments
    .flatMap(seg => seg.points)
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.t).toFixed(2)} ${toY(p.y, scale).toFixed(2)}`)
    .join(' ')

const valueHandleGeometry = (kf, handleType, dim, x, y, dxPx, dyPx) => {
    const handle = readHandle(kf, handleType, dim)
    const safeDy = Math.abs(dyPx) > 1e-6 ? dyPx : -FLAT_VALUE_HANDLE_FALLBACK_PX
    return { key: `${kf.id}-${handleType}-${dim}`, kf, handleType, dim, x, y, dxPx, safeDy, handle, hx: x + handle.x * dxPx, hy: y + handle.y * safeDy }
}

const renderGraphMessage = (text) => (
    <div className="absolute inset-0 z-10 flex items-center justify-center text-ae-muted text-xs text-center p-4">
        {text}
    </div>
)

export default function InlineGraphEditor({ track, propKey, idx = null, activeComp }) {
    const zoom = useStore(state => state.zoom)
    const selectedKeyframes = useStore(state => state.selectedKeyframes)
    const [graphMode, setGraphMode] = useState('speed')
    const [separateDimensions, setSeparateDimensions] = useState(false)

    const propData = track?.transform?.[propKey]
    const trackTransform = track?.transform

    const model = useMemo(() => {
        if (!propData?.keyframes || propData.keyframes.length < 2) return null
        const kfs = [...propData.keyframes].sort((a, b) => a.time - b.time)
        if (!kfs.every(kf => isGraphableValue(kf.value))) return { kfs, unsupported: true }
        const dimKeys = getDimKeys(kfs[0].value, idx)
        const ctx = { prop: { ...propData, keyframes: kfs }, kfs, trackTransform, propKey, dimKeys, zoom }
        const graph = graphMode === 'speed' ? buildSpeedModel(ctx, separateDimensions) : buildValueModel(ctx, separateDimensions)
        return { kfs, dimKeys, ...graph }
    }, [propData, trackTransform, propKey, idx, zoom, graphMode, separateDimensions])

    if (!activeComp || !track || !propKey) return null
    if (!model) return renderGraphMessage('Add at least two keyframes to this property to use the Graph Editor.')
    if (model.unsupported) return renderGraphMessage('This property has no numeric values to graph.')

    const { kfs, dimKeys, curves, scales, sharedScale } = model
    const isSpeedMode = graphMode === 'speed'
    const canSeparate = Array.isArray(kfs[0].value) && dimKeys.length > 1
    const unit = getGraphUnit(propKey)
    const width = Math.max(1, activeComp.duration * zoom)
    const toX = (time) => time * zoom
    const isSelected = (kf) => isKeyframeSelected(selectedKeyframes, track.id, propKey, kf.id)

    const selectOnPress = (e, kf) => {
        const state = useStore.getState()
        const current = state.selectedKeyframes || []
        const ref = { trackId: track.id, propKey, keyframeId: kf.id }
        const alreadySelected = isKeyframeSelected(current, track.id, propKey, kf.id)
        if (e.shiftKey) {
            const next = alreadySelected
                ? current.filter(sk => !isSameKeyframe(sk, track.id, propKey, kf.id))
                : [...current, ref]
            state.setSelectedKeyframes(next)
            return alreadySelected ? null : next
        }
        if (alreadySelected) return current
        state.setSelectedKeyframes([ref])
        return [ref]
    }

    const handleKeyframePress = (e, kf, draggedDim, valuePerPixel) => {
        e.stopPropagation()
        const activeSelection = selectOnPress(e, kf)
        if (!activeSelection) return

        const state = useStore.getState()
        const currentComp = state.assets.find(a => a.id === state.activeCompositionId)
        const initialKeyframeStates = activeSelection.map(sk => {
            const targetKf = currentComp?.tracks?.find(t => t.id === sk.trackId)?.transform?.[sk.propKey]?.keyframes?.find(k => k.id === sk.keyframeId)
            return {
                ...sk,
                initialTime: targetKf ? targetKf.time : 0,
                initialValue: targetKf ? (Array.isArray(targetKf.value) ? [...targetKf.value] : targetKf.value) : 0
            }
        })

        const snapThreshold = 10 / zoom
        const snaps = [0, state.currentTime]
        if (state.workArea) snaps.push(state.workArea[0], state.workArea[1])
        currentComp?.markers?.forEach(m => snaps.push(m.time))
        currentComp?.tracks?.forEach(t => {
            t.clips?.forEach(c => snaps.push(c.start, c.start + c.duration))
            Object.entries(t.transform || {}).forEach(([pKey, p]) => {
                p?.keyframes?.forEach(k => {
                    if (!activeSelection.some(sk => isSameKeyframe(sk, t.id, pKey, k.id))) snaps.push(k.time)
                })
            })
        })

        const snapTime = (val, evt) => {
            if (evt.ctrlKey) return val
            let best = val
            let minDistance = snapThreshold
            snaps.forEach(sp => {
                const d = Math.abs(sp - val)
                if (d < minDistance) { minDistance = d; best = sp }
            })
            return best
        }

        const startX = e.clientX
        const startY = e.clientY
        const primaryInit = initialKeyframeStates.find(ikf => isSameKeyframe(ikf, track.id, propKey, kf.id)) || initialKeyframeStates[0]
        const gesture = createDragGesture(startX, startY, 'Move Keyframe')

        listenToDrag((evt) => {
            if (!gesture.begin(evt)) return
            const { dx, dy } = constrainDrag(evt, startX, startY)
            const rawDeltaTime = dx / zoom
            const deltaValue = dy * valuePerPixel
            const effectiveDeltaTime = primaryInit
                ? snapTime(Math.max(0, primaryInit.initialTime + rawDeltaTime), evt) - primaryInit.initialTime
                : rawDeltaTime

            const shiftValue = (initialValue) => {
                if (!Array.isArray(initialValue)) return typeof initialValue === 'number' ? initialValue - deltaValue : initialValue
                if (draggedDim === null || draggedDim === undefined || deltaValue === 0) return initialValue
                return initialValue.map((v, d) => (d === draggedDim ? v - deltaValue : v))
            }

            useStore.getState().updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    let trackModified = false
                    const newTransform = { ...t.transform }
                    Object.keys(newTransform).forEach(pKey => {
                        const prop = newTransform[pKey]
                        if (!prop?.keyframes) return
                        let propModified = false
                        const newKeyframes = prop.keyframes.map(k => {
                            const initKf = initialKeyframeStates.find(ikf => isSameKeyframe(ikf, t.id, pKey, k.id))
                            if (!initKf) return k
                            propModified = true
                            return { ...k, time: Math.max(0, initKf.initialTime + effectiveDeltaTime), value: shiftValue(initKf.initialValue) }
                        })
                        if (propModified) {
                            trackModified = true
                            newTransform[pKey] = { ...prop, keyframes: newKeyframes.sort((a, b) => a.time - b.time) }
                        }
                    })
                    return trackModified ? { ...t, transform: newTransform } : t
                })
            }))
        })
    }

    const handleKeyframeDoubleClick = (e, kfId) => {
        e.stopPropagation()
        useStore.getState().commitHistory('Toggle Keyframe Easing')
        updatePropKeyframes(track.id, propKey, k => {
            if (k.id !== kfId) return k
            const easing = k.easing === 'bezier' ? 'linear' : 'bezier'
            if (easing !== 'bezier') return { ...k, easing }
            return { ...k, easing, handleOut: k.handleOut || readHandle(k, 'handleOut', null), handleIn: k.handleIn || readHandle(k, 'handleIn', null) }
        })
    }

    const startSpeedHandleDrag = (e, curve, handle, scale) => {
        e.stopPropagation()
        const k1 = kfs[handle.segment]
        const k2 = kfs[handle.segment + 1]
        const duration = k2.time - k1.time
        const target = kfs[handle.kfIndex]
        const isOut = handle.handleType === 'handleOut'
        const editDims = curve.combined ? dimKeys : [dimKeys[curve.dimPos]]
        const deltas = editDims.map(d => getDimDelta(k1, k2, d))
        const startHandles = editDims.map(d => readHandle(target, handle.handleType, d))
        const startRates = startHandles.map(getHandleSlope)
        const dimSpeeds = startRates.map((r, j) => (deltas[j] / duration) * r)
        const startSpeed = curve.combined ? Math.hypot(...dimSpeeds) : dimSpeeds[0]
        const refPos = curve.combined ? getDominantDimPos(k1, k2, dimKeys) : 0
        const startInfluence = clampInfluence(Math.abs(startHandles[refPos].x))
        const pathLength = Math.hypot(...deltas)
        const speedPerPixel = (scale.top - scale.bottom) / PLOT_HEIGHT
        const segmentPx = duration * zoom

        const ratesForSpeed = (speed) => {
            if (!curve.combined) return Math.abs(deltas[0]) > 1e-9 ? [(speed * duration) / deltas[0]] : startRates
            if (startSpeed > 1e-9) return startRates.map(r => (r * speed) / startSpeed)
            if (pathLength > 1e-9) return startRates.map(() => (speed * duration) / pathLength)
            return startRates
        }

        const startX = e.clientX
        const startY = e.clientY
        const gesture = createDragGesture(startX, startY, 'Edit Speed Handle')

        listenToDrag((evt) => {
            if (!gesture.begin(evt)) return
            const { dx, dy } = constrainDrag(evt, startX, startY)
            const influence = clampInfluence(startInfluence + (isOut ? dx : -dx) / segmentPx)
            const rawSpeed = startSpeed - dy * speedPerPixel
            const rates = ratesForSpeed(curve.combined ? Math.max(0, rawSpeed) : rawSpeed)
            const handleX = isOut ? influence : -influence
            const handlesByDim = new Map(editDims.map((d, j) => [d, { x: handleX, y: rates[j] * handleX }]))
            updatePropKeyframes(track.id, propKey, k => (k.id === target.id ? writeHandles(k, handle.handleType, handlesByDim) : k))
        })
    }

    const startValueHandleDrag = (e, geometry) => {
        e.stopPropagation()
        const { kf, handleType, dim, dxPx, safeDy, handle } = geometry
        const startX = e.clientX
        const startY = e.clientY
        const gesture = createDragGesture(startX, startY, 'Edit Bezier Handle')

        listenToDrag((evt) => {
            if (!gesture.begin(evt)) return
            const { dx, dy } = constrainDrag(evt, startX, startY)
            const rawX = dxPx === 0 ? handle.x : handle.x + dx / dxPx
            const x = handleType === 'handleOut' ? Math.max(0, Math.min(1, rawX)) : Math.max(-1, Math.min(0, rawX))
            const handlesByDim = new Map([[dim, { x, y: handle.y + dy / safeDy }]])
            updatePropKeyframes(track.id, propKey, k => (k.id === kf.id ? writeHandles(k, handleType, handlesByDim) : k))
        })
    }

    const valueHandlesFor = (curve, scale) => {
        const dim = dimKeys[curve.dimPos]
        const geometries = []
        kfs.forEach((kf, i) => {
            if (!isSelected(kf)) return
            const x = toX(kf.time)
            const y = toY(curve.levels[i], scale)
            if (i < kfs.length - 1 && kf.easing === 'bezier') {
                geometries.push(valueHandleGeometry(kf, 'handleOut', dim, x, y, toX(kfs[i + 1].time) - x, toY(curve.levels[i + 1], scale) - y))
            }
            if (i > 0 && kfs[i - 1].easing === 'bezier') {
                geometries.push(valueHandleGeometry(kf, 'handleIn', dim, x, y, x - toX(kfs[i - 1].time), y - toY(curve.levels[i - 1], scale)))
            }
        })
        return geometries
    }

    const renderTimeGrid = () => {
        const step = getTimeGridStep(zoom)
        const count = Math.floor(activeComp.duration / step + 1e-9)
        return Array.from({ length: count + 1 }, (_, i) => (
            <line key={`t-${i}`} x1={toX(i * step)} y1={0} x2={toX(i * step)} y2={GRAPH_EDITOR_HEIGHT} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        ))
    }

    const gridValues = sharedScale ? getGridValues(scales[0]) : []

    const renderValueGrid = () => gridValues.map(v => (
        <line key={`v-${v}`} x1={0} y1={toY(v, scales[0])} x2={width} y2={toY(v, scales[0])} stroke={Math.abs(v) < 1e-9 ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.08)'} strokeWidth="1" />
    ))

    const formatGridLabel = (v, i) => {
        const text = formatGridNumber(v, scales[0].step)
        if (i !== gridValues.length - 1) return text
        if (isSpeedMode) return `${text} ${unit}/sec`
        return unit === 'units' ? text : `${text} ${unit}`
    }

    const renderExtensions = (curve, scale) => {
        const first = kfs[0]
        const last = kfs[kfs.length - 1]
        const startY = toY(isSpeedMode ? 0 : curve.levels[0], scale)
        const endY = toY(isSpeedMode ? 0 : curve.levels[curve.levels.length - 1], scale)
        return (
            <g key={`ext-${curve.key}`} stroke={curve.color} strokeOpacity="0.6" strokeWidth="1.5" strokeDasharray="2 3">
                {first.time > 0 && <line x1={0} y1={startY} x2={toX(first.time)} y2={startY} />}
                <line x1={toX(last.time)} y1={endY} x2={width} y2={endY} />
            </g>
        )
    }

    const renderSpeedHandles = (curve, scale) => curve.handles.map(handle => {
        const y = toY(handle.y, scale)
        const hx = toX(handle.t)
        return (
            <g key={`sh-${curve.key}-${handle.kfIndex}-${handle.handleType}`}>
                <line x1={toX(handle.anchorT)} y1={y} x2={hx} y2={y} stroke={KEYFRAME_COLOR} strokeWidth="1.5" />
                <circle cx={hx} cy={y} r={HANDLE_DOT_RADIUS} fill={KEYFRAME_COLOR} />
                <circle
                    cx={hx} cy={y} r={HANDLE_HIT_RADIUS} fill="transparent" pointerEvents="all" className="cursor-pointer"
                    onMouseDown={(e) => startSpeedHandleDrag(e, curve, handle, scale)}
                >
                    <title>Drag horizontally for influence, vertically for speed</title>
                </circle>
            </g>
        )
    })

    const renderValueHandles = (curve, scale) => valueHandlesFor(curve, scale).map(g => (
        <g key={`vh-${curve.key}-${g.key}`}>
            <line x1={g.x} y1={g.y} x2={g.hx} y2={g.hy} stroke={KEYFRAME_COLOR} strokeWidth="1" />
            <circle cx={g.hx} cy={g.hy} r={HANDLE_DOT_RADIUS} fill={KEYFRAME_COLOR} />
            <circle cx={g.hx} cy={g.hy} r={HANDLE_HIT_RADIUS} fill="transparent" pointerEvents="all" className="cursor-pointer" onMouseDown={(e) => startValueHandleDrag(e, g)} />
        </g>
    ))

    const renderKeyframeSquares = (curve, scale) => kfs.map((kf, i) => {
        const selected = isSelected(kf)
        const x = toX(kf.time)
        const y = toY(curve.levels[i], scale)
        const dim = curve.combined ? null : dimKeys[curve.dimPos]
        const valuePerPixel = isSpeedMode ? 0 : (scale.top - scale.bottom) / PLOT_HEIGHT
        return (
            <rect
                key={`kf-${curve.key}-${kf.id}`}
                x={x - KEYFRAME_SIZE / 2} y={y - KEYFRAME_SIZE / 2} width={KEYFRAME_SIZE} height={KEYFRAME_SIZE}
                fill={selected ? KEYFRAME_COLOR : '#141414'} stroke={KEYFRAME_COLOR} strokeWidth="1.5"
                pointerEvents="all" className="cursor-pointer"
                onMouseDown={(e) => handleKeyframePress(e, kf, dim, valuePerPixel)}
                onDoubleClick={(e) => handleKeyframeDoubleClick(e, kf.id)}
            >
                <title>Click to select, Shift+click to toggle, double-click to toggle bezier</title>
            </rect>
        )
    })

    const renderIcon = (icon) => createElement(icon, { size: 12 })

    return (
        <div className="absolute inset-0 z-10 bg-[#1b1b1b] border-b border-ae-border shadow-[inset_0px_2px_10px_rgba(0,0,0,0.5)]">
            <svg className="absolute top-0 left-0 overflow-visible pointer-events-none" width={width} height={GRAPH_EDITOR_HEIGHT} viewBox={`0 0 ${width} ${GRAPH_EDITOR_HEIGHT}`}>
                {renderTimeGrid()}
                {renderValueGrid()}
                {kfs.filter(isSelected).map(kf => (
                    <line key={`sel-${kf.id}`} x1={toX(kf.time)} y1={0} x2={toX(kf.time)} y2={GRAPH_EDITOR_HEIGHT} stroke="#888" strokeWidth="1" strokeDasharray="3 3" />
                ))}
                {curves.map(curve => renderExtensions(curve, scales[curve.scaleIndex]))}
                {curves.map(curve => (
                    <path key={`curve-${curve.key}`} d={curvePath(curve, scales[curve.scaleIndex], toX)} fill="none" stroke={curve.color} strokeWidth="1.5" strokeLinejoin="round" />
                ))}
                {curves.map(curve => (isSpeedMode ? renderSpeedHandles : renderValueHandles)(curve, scales[curve.scaleIndex]))}
                {curves.map(curve => renderKeyframeSquares(curve, scales[curve.scaleIndex]))}
            </svg>
            <div className="sticky left-0 h-full w-0 z-20 pointer-events-none">
                <div className="absolute top-1 left-1 flex items-center gap-0.5 p-0.5 rounded bg-black/70 border border-white/10 pointer-events-auto" onMouseDown={(e) => e.stopPropagation()}>
                    {canSeparate && (
                        <button
                            className={toolbarButtonClass(separateDimensions)}
                            title="Separate Dimensions (X / Y)"
                            onClick={() => setSeparateDimensions(v => !v)}
                        >
                            {renderIcon(Split)}
                        </button>
                    )}
                    {canSeparate && <div className="w-px h-3.5 bg-white/15 mx-0.5" />}
                    {GRAPH_MODES.map(option => (
                        <button
                            key={option.mode}
                            className={toolbarButtonClass(graphMode === option.mode)}
                            title={option.title}
                            onClick={() => setGraphMode(option.mode)}
                        >
                            {renderIcon(option.icon)}
                        </button>
                    ))}
                </div>
                {gridValues.map((v, i) => (
                    <div
                        key={`label-${v}`}
                        className="absolute left-1 -translate-y-1/2 px-1 rounded-sm bg-[#1b1b1b]/80 text-[10px] leading-none text-white/55 whitespace-nowrap select-none"
                        style={{ top: `${toY(v, scales[0])}px` }}
                    >
                        {formatGridLabel(v, i)}
                    </div>
                ))}
            </div>
        </div>
    )
}
