import { useEffect, useRef, useState, useCallback } from 'react'
import { Gauge } from 'lucide-react'
import useStore from '../store/useStore'
import RenderEngine from '../engine/RenderEngine'
import { getTextMetrics } from '../utils/textMetrics'
import { generateId } from '../utils'
import { createMediaLayer } from '../layers/MediaLayer'
import { resolveTrackTransform, compToLayerLocal, layerLocalToComp, toScaleArray, getAnchorPoint } from '../hooks/resolveTrackTransform'
import { createDragGesture } from '../hooks/dragGesture'
import { writeTrackPropsAtTime } from '../hooks/keyframeValue'
import { getMaskGeometry, getMaskBox, getMaskCornerRadius, getMaskedLayerBounds } from '../hooks/maskProperties'
import { getInterpolatedTransform } from '../utils/interpolation'
import { getTrackLocalBounds } from '../hooks/layerBounds'
import { createLayerScreenMapper, getProjectedCorners, isLayerProjected, isPointInPolygon } from '../hooks/layerScreenProjection'
import ProjectedLayerGizmo from './ProjectedLayerGizmo'

const MAX_CANVAS_SIDE = 8192
const MAX_CANVAS_AREA = 8192 * 4096
const PREVIEW_RESOLUTIONS = [
  { id: 'auto', label: 'Auto', factor: null },
  { id: 'full', label: 'Full', factor: 1 },
  { id: 'half', label: 'Half', factor: 1 / 2 },
  { id: 'third', label: 'Third', factor: 1 / 3 },
  { id: 'quarter', label: 'Quarter', factor: 1 / 4 },
]

function getPreviewScale(resolutionId, viewZoom, dpr) {
  const resolution = PREVIEW_RESOLUTIONS.find(r => r.id === resolutionId)
  if (!resolution?.factor) return viewZoom * dpr
  return resolution.factor * Math.max(1, viewZoom) * dpr
}
const MIN_VIEW_ZOOM = 0.05
const MAX_VIEW_ZOOM = 8

const clampViewZoom = (z) => Math.max(MIN_VIEW_ZOOM, Math.min(MAX_VIEW_ZOOM, z))

const normalizeAngleDelta = (delta) => {
    let d = delta
    while (d > Math.PI) d -= 2 * Math.PI
    while (d < -Math.PI) d += 2 * Math.PI
    return d
}

const resolveDrawTarget = (store, comp) => {
    const track = comp?.tracks?.find(t => t.id === store.selectedTrack) || null
    const toolMode = store.toolMode || 'auto'
    const isMask = !!track && toolMode !== 'shape'
    const targetTrackId = track && (isMask || track.type === 'shape') ? track.id : null
    return { track, toolMode, isMask, targetTrackId }
}

const createDrawnShapeId = (isMask) => generateId(isMask ? 'mask_' : 'shape_')

const getMaskTransformDefaults = (shape) => ({
    x: shape.x || 0,
    y: shape.y || 0,
    width: shape.width || (shape.rx ? shape.rx * 2 : 200),
    height: shape.height || (shape.ry ? shape.ry * 2 : 200),
    expansion: 100,
    ...(shape.type === 'rect' ? { roundness: shape.roundness || 0 } : {}),
})

const findClipAtTime = (track, time) => track.clips?.find(cl => time >= cl.start && time <= cl.start + cl.duration) || track.clips?.[0]

const commitDrawnShape = (shape, { track, toolMode, isMask }) => {
    const store = useStore.getState()
    if (isMask && track) {
        store.commitHistory('Add Mask')
        const defaults = getMaskTransformDefaults(shape)
        store.updateActiveComposition(c => ({
            ...c,
            tracks: c.tracks.map(t => {
                if (t.id !== track.id) return t
                const transform = { ...(t.transform || {}) }
                Object.entries(defaults).forEach(([key, value]) => {
                    transform[`mask_${shape.id}_${key}`] = { value, keyframes: [] }
                })
                return { ...t, transform, masks: [...(t.masks || []), shape] }
            })
        }))
        if (store.selectedTrack !== track.id) store.setSelectedTrack(track.id)
        return
    }
    if (track && track.type === 'shape' && toolMode === 'shape' && findClipAtTime(track, store.currentTime)) {
        store.commitHistory('Add Shape Path')
        const time = store.currentTime
        store.updateActiveComposition(c => ({
            ...c,
            tracks: c.tracks.map(t => {
                if (t.id !== track.id) return t
                const clip = findClipAtTime(t, time)
                if (!clip) return t
                const newClip = { ...clip, paths: [...(clip.paths || []), shape] }
                return { ...t, clips: t.clips.map(cl => cl.id === clip.id ? newClip : cl) }
            })
        }))
        return
    }
    store.addSpecialLayer('shape', { paths: [shape], fill: store.accentColor || '#ffab40', stroke: null })
}

const MIN_MASK_BOX_SIZE = 4
const SHAPE_HIT_PADDING = 10
const MARQUEE_MIN_SIZE = 4

const isAdditiveClick = (e) => e.shiftKey || e.ctrlKey || e.metaKey

const getPickableLayers = (comp, time, assets) => {
    const compW = comp.width || 1920
    const compH = comp.height || 1080
    const hasSoloTrack = comp.tracks.some(t => t.solo === true)
    return comp.tracks.flatMap(track => {
        const isVisible = track.visible !== false && (!hasSoloTrack || track.solo === true)
        if (!isVisible || track.locked) return []
        const clip = track.clips?.find(c => time >= c.start && time <= c.start + c.duration)
        if (track.clips && track.clips.length > 0 && !clip) return []
        const asset = clip ? assets.find(a => a.id === clip.assetId) : null
        const transform = resolveTrackTransform(comp, track.id, time)
        const layerBounds = getTrackLocalBounds(track, clip, asset, transform, compW, compH)
        const bounds = getMaskedLayerBounds(track, transform, layerBounds) || layerBounds
        const padding = track.type === 'shape' || clip?.isShape ? SHAPE_HIT_PADDING : 0
        const mapper = createLayerScreenMapper(comp, track, transform, time)
        return [{ track, clip, transform, bounds, padding, mapper }]
    })
}

const getGroupMoveTargets = (comp, primaryTrack, selectedIds, time) => {
    const tracks = comp?.tracks || []
    const isGroup = selectedIds.length > 1 && selectedIds.includes(primaryTrack.id)
    const candidates = isGroup ? tracks.filter(t => selectedIds.includes(t.id) && !t.locked) : [primaryTrack]
    const candidateIds = new Set(candidates.map(t => t.id))
    const hasSelectedAncestor = (track) => {
        const visited = new Set()
        let parentId = track.parentId
        while (parentId && !visited.has(parentId)) {
            if (candidateIds.has(parentId)) return true
            visited.add(parentId)
            parentId = tracks.find(t => t.id === parentId)?.parentId
        }
        return false
    }
    return candidates
        .filter(t => !hasSelectedAncestor(t))
        .map(t => ({ id: t.id, startPos: [...(getInterpolatedTransform(t.transform, time).position || [comp.width / 2, comp.height / 2])] }))
}

const getLayerCompCorners = ({ mapper, bounds }) => getProjectedCorners(mapper, bounds)
const DRAWING_TOOLS = ['rect', 'ellipse', 'pen']

const resizeBoxEdges = (box, handleX, handleY, dx, dy, keepAspect) => {
    const boxW = Math.max(box.right - box.left, MIN_MASK_BOX_SIZE)
    const boxH = Math.max(box.bottom - box.top, MIN_MASK_BOX_SIZE)
    let { left, right, top, bottom } = box
    if (handleX < 0) left = Math.min(box.left + dx, box.right - MIN_MASK_BOX_SIZE)
    if (handleX > 0) right = Math.max(box.right + dx, box.left + MIN_MASK_BOX_SIZE)
    if (handleY < 0) top = Math.min(box.top + dy, box.bottom - MIN_MASK_BOX_SIZE)
    if (handleY > 0) bottom = Math.max(box.bottom + dy, box.top + MIN_MASK_BOX_SIZE)
    if (keepAspect && handleX !== 0 && handleY !== 0) {
        const factor = Math.max((right - left) / boxW, (bottom - top) / boxH)
        if (handleX < 0) left = right - boxW * factor
        else right = left + boxW * factor
        if (handleY < 0) top = bottom - boxH * factor
        else bottom = top + boxH * factor
    }
    return { left, right, top, bottom }
}

const getMaskPathData = (mask, geometry) => {
    const points = mask.points || []
    if (points.length === 0) return ''
    const ox = geometry.offsetX
    const oy = geometry.offsetY
    const segments = points.slice(1).map((pt, i) => {
        const prev = points[i]
        if (pt.handleIn && prev.handleOut) {
            return `C ${prev.x + prev.handleOut.x + ox} ${prev.y + prev.handleOut.y + oy} ${pt.x + pt.handleIn.x + ox} ${pt.y + pt.handleIn.y + oy} ${pt.x + ox} ${pt.y + oy}`
        }
        return `L ${pt.x + ox} ${pt.y + oy}`
    })
    return [`M ${points[0].x + ox} ${points[0].y + oy}`, ...segments, mask.closed ? 'Z' : ''].join(' ')
}

const MaskOutline = ({ mask, geometry, ...props }) => {
    const width = geometry.width * geometry.expansion
    const height = geometry.height * geometry.expansion
    if (mask.type === 'rect') {
        return <rect x={geometry.x - width / 2} y={geometry.y - height / 2} width={width} height={height} rx={getMaskCornerRadius(geometry)} {...props} />
    }
    if (mask.type === 'ellipse') {
        return <ellipse cx={geometry.x} cy={geometry.y} rx={Math.abs(width) / 2} ry={Math.abs(height) / 2} {...props} />
    }
    return <path d={getMaskPathData(mask, geometry)} {...props} />
}

const scalePathPoints = (points, from, to, offsetX, offsetY) => {
    const scaleX = (to.right - to.left) / Math.max(from.right - from.left, 1e-6)
    const scaleY = (to.bottom - to.top) / Math.max(from.bottom - from.top, 1e-6)
    const scaleHandle = (handle) => handle ? { x: handle.x * scaleX, y: handle.y * scaleY } : handle
    return points.map(pt => ({
        ...pt,
        x: to.left + (pt.x + offsetX - from.left) * scaleX - offsetX,
        y: to.top + (pt.y + offsetY - from.top) * scaleY - offsetY,
        handleIn: scaleHandle(pt.handleIn),
        handleOut: scaleHandle(pt.handleOut),
    }))
}

const MASK_COLORS = [
    '#ff5252', '#ff4081', '#e040fb', '#7c4dff',
    '#536def', '#448aff', '#40c4ff', '#1de9b6',
    '#64dd17', '#ffd600', '#ffab40', '#ff6e40'
];

const getRandomMaskColor = () => MASK_COLORS[Math.floor(Math.random() * MASK_COLORS.length)];

const snapToStraightAngle = (startX, startY, targetX, targetY, stepDeg = 45) => {
    const dx = targetX - startX;
    const dy = targetY - startY;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) return { x: targetX, y: targetY };
    const stepRad = (stepDeg * Math.PI) / 180;
    const angle = Math.atan2(dy, dx);
    const snappedAngle = Math.round(angle / stepRad) * stepRad;
    const cos = Math.abs(Math.cos(snappedAngle)) < 1e-10 ? 0 : Math.cos(snappedAngle);
    const sin = Math.abs(Math.sin(snappedAngle)) < 1e-10 ? 0 : Math.sin(snappedAngle);
    return {
        x: startX + dist * cos,
        y: startY + dist * sin
    };
};

export default function Viewport() {
  const activeCompositionId = useStore(state => state.activeCompositionId)
  const activeComp = useStore(state => state.assets.find(a => a.id === activeCompositionId))
  const compW = activeComp?.width || 1920
  const compH = activeComp?.height || 1080
  const assets = useStore(state => state.assets)
  const setIsPlaying = useStore(state => state.setIsPlaying)
  const isPlaying = useStore(state => state.isPlaying)
  const setShowCompModal = useStore(state => state.setShowCompModal)
  const selectedTrack = useStore(state => state.selectedTrack)
  const selectedMaskId = useStore(state => state.selectedMaskId)
  const selectedTrackIds = useStore(state => state.selectedTrackIds)
  const currentTime = useStore(state => state.currentTime)
  const updateActiveComposition = useStore(state => state.updateActiveComposition)
  const commitHistory = useStore(state => state.commitHistory)
  const updateTextProperty = useStore(state => state.updateTextProperty)
  const activeTool = useStore(state => state.activeTool)

  const canvasRef = useRef(null)
  const containerRef = useRef(null)
  
  const showAlpha = useStore(state => state.showAlpha)
  const setShowAlpha = useStore(state => state.setShowAlpha)
  const [editingTextTrackId, setEditingTextTrackId] = useState(null)

  const [viewZoom, setViewZoom] = useState(1)
  const [viewPan, setViewPan] = useState({ x: 0, y: 0 })
  const [showGizmo, setShowGizmo] = useState(true)
  const [showGrid, setShowGrid] = useState(false)
  const [previewResolution, setPreviewResolution] = useState('auto')
  const [isPanning, setIsPanning] = useState(false)
  const panStartRef = useRef(null)

  const [dpr, setDpr] = useState(() => (typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1))

  useEffect(() => {
    if (typeof window === 'undefined') return
    const updateDpr = () => {
      setDpr(window.devicePixelRatio || 1)
    }
    updateDpr()

    let mediaQuery
    const mqListener = () => updateDpr()

    try {
      mediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      if (mediaQuery.addEventListener) {
        mediaQuery.addEventListener('change', mqListener)
      } else if (mediaQuery.addListener) {
        mediaQuery.addListener(mqListener)
      }
    } catch {
      mediaQuery = null
    }

    window.addEventListener('resize', updateDpr)
    return () => {
      if (mediaQuery) {
        if (mediaQuery.removeEventListener) {
          mediaQuery.removeEventListener('change', mqListener)
        } else if (mediaQuery.removeListener) {
          mediaQuery.removeListener(mqListener)
        }
      }
      window.removeEventListener('resize', updateDpr)
    }
  }, [dpr])

  const desiredBackingScale = getPreviewScale(previewResolution, viewZoom, dpr)
  const backingScale = Math.min(
    desiredBackingScale,
    MAX_CANVAS_SIDE / Math.max(compW, compH),
    Math.sqrt(MAX_CANVAS_AREA / (compW * compH))
  )
  const targetCanvasW = Math.max(1, Math.round(compW * backingScale))
  const targetCanvasH = Math.max(1, Math.round(compH * backingScale))

  const [drawingPreview, setDrawingPreview] = useState(null)
  const [marquee, setMarquee] = useState(null)
  const drawingPreviewRef = useRef(drawingPreview)
  useEffect(() => {
    drawingPreviewRef.current = drawingPreview
  }, [drawingPreview])

  const activeCompId = activeComp?.id

  const fitToScreen = useCallback(() => {
    if (!containerRef.current || !activeCompId) return
    const { clientWidth: cw, clientHeight: ch } = containerRef.current
    if (cw < 100 || ch < 100) return
    const fitZoom = Math.max(MIN_VIEW_ZOOM, Math.min((cw - 32) / compW, (ch - 32) / compH))
    if (fitZoom > 0) {
      setViewZoom(fitZoom)
      setViewPan({ x: 0, y: 0 })
    }
  }, [activeCompId, compW, compH])

  useEffect(() => {
    fitToScreen()
    if (!containerRef.current) return
    const ro = new ResizeObserver(() => fitToScreen())
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [fitToScreen])

  useEffect(() => {
    const handleZoom = (e) => {
      setViewZoom(z => clampViewZoom(z * (e.detail?.delta || 1.1)))
    }
    const handleFit = () => {
      fitToScreen()
    }
    window.addEventListener('viewport-zoom', handleZoom)
    window.addEventListener('viewport-zoom-fit', handleFit)
    return () => {
      window.removeEventListener('viewport-zoom', handleZoom)
      window.removeEventListener('viewport-zoom-fit', handleFit)
    }
  }, [fitToScreen])

  const handleWheel = useCallback((e) => {
    e.preventDefault()
    const delta = e.deltaY < 0 ? 1.1 : 0.9
    setViewZoom(z => clampViewZoom(z * delta))
  }, [])

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
         const prev = drawingPreviewRef.current;
         if (prev && prev.type === 'path' && prev.points && prev.points.length > 1) {
              const store = useStore.getState();
              const target = resolveDrawTarget(store, store.getActiveComposition());
              const shape = { id: createDrawnShapeId(target.isMask), color: target.isMask ? getRandomMaskColor() : undefined, type: 'path', points: prev.points, closed: e.key === 'Enter' };
              setDrawingPreview(null);
              commitDrawnShape(shape, target);
              setTimeout(() => useStore.getState().setActiveTool('selection'), 10);
         } else if (prev) {
             setDrawingPreview(null);
         }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const drawingPreviewType = drawingPreview?.type

  useEffect(() => {
    if (drawingPreviewType !== 'path') return;
    const onMouseMove = (e) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
      const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;
      let cx = compW / 2 + (e.clientX - canvasCenterX) / viewZoom;
      let cy = compH / 2 + (e.clientY - canvasCenterY) / viewZoom;

      const prev = drawingPreviewRef.current;
      if (e.shiftKey && prev?.rawPoints?.length > 0) {
        const lastPt = prev.rawPoints[prev.rawPoints.length - 1];
        const snapped = snapToStraightAngle(lastPt.x, lastPt.y, cx, cy);
        cx = snapped.x;
        cy = snapped.y;
      }

      setDrawingPreview(prev => prev ? { ...prev, mousePos: { x: cx, y: cy } } : null);
    };
    window.addEventListener('mousemove', onMouseMove);
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [drawingPreviewType, viewPan, viewZoom, compW, compH]);

  const handleCanvasClick = useCallback((e) => {
    if (!activeComp || !containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();

    const compW = activeComp.width || 1920;
    const compH = activeComp.height || 1080;

    const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
    const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;

    const cx = compW / 2 + (e.clientX - canvasCenterX) / viewZoom;
    const cy = compH / 2 + (e.clientY - canvasCenterY) / viewZoom;

    const clickedLayer = getPickableLayers(activeComp, currentTime, assets).find(({ mapper, bounds, padding }) =>
      isPointInPolygon({ x: cx, y: cy }, getProjectedCorners(mapper, bounds, padding))
    );
    const clickedTrackId = clickedLayer?.track.id || null;
    const clickedClipId = clickedLayer?.clip?.id || null;

    const activeToolState = useStore.getState().activeTool;
    if (activeToolState === 'text') {
        e.preventDefault();
        const newTrackId = useStore.getState().addSpecialLayer('text', { text: '', x: cx, y: cy });
        if (newTrackId) {
            setEditingTextTrackId(newTrackId);
        }
        useStore.getState().setActiveTool('selection');
        return;
    }

    const store = useStore.getState();
    if (isAdditiveClick(e)) {
      if (clickedTrackId) store.toggleTrackSelection(clickedTrackId, true);
      return null;
    }
    if (clickedTrackId && (store.selectedTrackIds || []).length > 1 && store.selectedTrackIds.includes(clickedTrackId)) {
      return clickedTrackId;
    }
    store.setSelectedTrack(clickedTrackId);
    if (clickedTrackId) {
      if (clickedClipId) {
        store.setSelectedClip({ trackId: clickedTrackId, clipId: clickedClipId });
      }
    } else {
      store.setSelectedClip(null);
    }
    return clickedTrackId;
  }, [activeComp, currentTime, viewZoom, viewPan, assets]);


  const handleDoubleClick = useCallback(() => {
    if (selectedTrack) {
        const track = activeComp?.tracks?.find(t => t.id === selectedTrack);
        if (track && track.type === 'text') {
            useStore.getState().commitHistory('Edit Text Content');
            setEditingTextTrackId(track.id);
        }
    }
  }, [selectedTrack, activeComp]);

  useEffect(() => {
    if (!isPanning) return
    const onMove = (e) => {
      if (!panStartRef.current) return
      setViewPan({ x: e.clientX - panStartRef.current.x, y: e.clientY - panStartRef.current.y })
    }
    const onUp = () => setIsPanning(false)
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
  }, [isPanning])

  const handleDrop = (e) => {
    e.preventDefault();
    if (!activeComp) return;
    try {
      const data = JSON.parse(e.dataTransfer.getData('application/json'));
      if (data.type === 'asset') {
        const asset = assets.find(a => a.id === data.assetId);
        if (asset) {
          commitHistory('Drop Asset on Viewport');
          const rect = containerRef.current.getBoundingClientRect();
          const dropX = e.clientX - rect.left;
          const dropY = e.clientY - rect.top;

          const compW = activeComp.width || 1920;
          const compH = activeComp.height || 1080;
          const compX = (dropX - viewPan.x - rect.width / 2) / viewZoom + compW / 2;
          const compY = (dropY - viewPan.y - rect.height / 2) / viewZoom + compH / 2;

          const newTrack = createMediaLayer(activeComp, asset, currentTime, { position: [compX, compY] });
          updateActiveComposition(comp => ({ ...comp, tracks: [newTrack, ...(comp.tracks || [])] }));
        }
      }
    } catch {
      return;
    }
  };

  useEffect(() => {
    if (!canvasRef.current) return
    const engine = new RenderEngine(canvasRef.current, () => useStore.getState())
    engine.start()
    return () => engine.dispose()
  }, [activeComp?.id])

  const selectedClip = useStore(state => state.selectedClip)
  const gizmoTrack = activeComp?.tracks?.find(t => t.id === (selectedClip?.trackId || selectedTrack))
  const isGizmoTrackActive = gizmoTrack ? (!gizmoTrack.clips || gizmoTrack.clips.length === 0 || gizmoTrack.clips.some(c => currentTime >= c.start && currentTime <= c.start + c.duration)) : false
  const gizmoTransform = gizmoTrack ? resolveTrackTransform(activeComp, gizmoTrack.id, currentTime) : null

  let gizmoW = 100, gizmoH = 100, gizmoCX = 0, gizmoCY = 0
  if (gizmoTrack) {
    const clip = gizmoTrack.clips?.find(c => currentTime >= c.start && currentTime < c.start + c.duration) || gizmoTrack.clips?.[0]
    if (gizmoTrack.type === 'solid' || clip?.isSolid) {
        const asset = clip ? assets.find(a => a.id === clip.assetId) : null;
        gizmoW = clip?.solidWidth || asset?.width || compW;
        gizmoH = clip?.solidHeight || asset?.height || compH;
    } else if (gizmoTrack.type === 'text') {
        const { width: textW, height: textH } = getTextMetrics(gizmoTrack.textOptions, gizmoTransform);
        gizmoW = textW;
        gizmoH = textH;
        const align = gizmoTrack.textOptions?.align || gizmoTrack.textOptions?.textAlign || 'center';
        if (align === 'left') gizmoCX = textW / 2;
        else if (align === 'right') gizmoCX = -textW / 2;
        else gizmoCX = 0;
    } else if (gizmoTrack.type === 'null' || gizmoTrack.type === 'adjustment' || gizmoTrack.type === 'camera') {
        gizmoW = 100;
        gizmoH = 100;
    } else if (gizmoTrack.type === 'shape' || clip?.isShape) {
        const paths = clip?.paths || [];
        if (paths.length > 0) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            paths.forEach(p => {
                if (p.type === 'rect') {
                    const hw = (p.width || 0) / 2;
                    const hh = (p.height || 0) / 2;
                    minX = Math.min(minX, p.x - hw);
                    maxX = Math.max(maxX, p.x + hw);
                    minY = Math.min(minY, p.y - hh);
                    maxY = Math.max(maxY, p.y + hh);
                } else if (p.type === 'ellipse') {
                    const rx = p.rx || 0;
                    const ry = p.ry || 0;
                    minX = Math.min(minX, p.x - rx);
                    maxX = Math.max(maxX, p.x + rx);
                    minY = Math.min(minY, p.y - ry);
                    maxY = Math.max(maxY, p.y + ry);
                } else if (p.type === 'path' && p.points) {
                    p.points.forEach(pt => {
                        minX = Math.min(minX, pt.x);
                        maxX = Math.max(maxX, pt.x);
                        minY = Math.min(minY, pt.y);
                        maxY = Math.max(maxY, pt.y);
                    });
                }
            });
            if (minX !== Infinity) {
                gizmoW = Math.max(20, maxX - minX);
                gizmoH = Math.max(20, maxY - minY);
                gizmoCX = (minX + maxX) / 2;
                gizmoCY = (minY + maxY) / 2;
            }
        }
    } else {
        const asset = clip ? assets.find(a => a.id === clip.assetId) : null
        if (asset) {
            const mediaEl = window.__mediaElements?.get(asset.id);
            gizmoW = mediaEl?.naturalWidth || mediaEl?.videoWidth || asset.width || (asset.type === 'composition' || asset.type === 'video' || asset.type === 'image' ? compW : 400);
            gizmoH = mediaEl?.naturalHeight || mediaEl?.videoHeight || asset.height || (asset.type === 'composition' || asset.type === 'video' || asset.type === 'image' ? compH : 300);
        } else {
            gizmoW = gizmoTrack.width || compW || 400;
            gizmoH = gizmoTrack.height || compH || 300;
        }
    }
  }

  const getScaleCursor = (x, y) => {
    if (x === 0) return 'cursor-ns-resize';
    if (y === 0) return 'cursor-ew-resize';
    return Math.sign(x) === Math.sign(y) ? 'cursor-nwse-resize' : 'cursor-nesw-resize';
  };

  const handleVertexDrag = useCallback((e, isMask, shapeIdx, ptIdx, ptType = 'point') => {
    e.preventDefault();
    e.stopPropagation();
    setIsPanning(false);

    const store = useStore.getState();
    const track = activeComp?.tracks?.find(t => t.id === store.selectedTrack);
    if (!track || !containerRef.current) return;

    const time = currentTime;
    const clip = track.clips?.find(c => time >= c.start && time <= c.start + c.duration);
    const shapes = isMask ? track.masks : clip?.paths;
    const originalShape = shapes?.[shapeIdx];
    if (!originalShape) return;
    if (isMask) store.setSelectedMaskId(originalShape.id);

    const layerTransform = resolveTrackTransform(activeComp, track.id, time);
    const maskGeometry = isMask ? getMaskGeometry(originalShape, layerTransform) : null;
    const offsetX = maskGeometry?.offsetX ?? 0;
    const offsetY = maskGeometry?.offsetY ?? 0;

    const rect = containerRef.current.getBoundingClientRect();
    const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
    const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;
    const gesture = createDragGesture(e.clientX, e.clientY, 'Edit Mask/Shape Point');

    const getLayerCoords = (ev) => {
        const cx = compW / 2 + (ev.clientX - canvasCenterX) / viewZoom;
        const cy = compH / 2 + (ev.clientY - canvasCenterY) / viewZoom;
        return compToLayerLocal(layerTransform, cx, cy, compW, compH);
    };

    const writeMaskSize = (width, height) => {
        const expansion = maskGeometry.expansion || 1;
        store.updateActiveComposition(c => ({
            ...c,
            tracks: c.tracks.map(t => t.id !== track.id ? t : writeTrackPropsAtTime(t, {
                [`mask_${originalShape.id}_width`]: width / expansion,
                [`mask_${originalShape.id}_height`]: height / expansion,
            }, time))
        }));
    };

    const updateShape = (targetShape, layerCoords, ev) => {
        const localCoords = { x: layerCoords.x - offsetX, y: layerCoords.y - offsetY };
        if (ptType === 'roundness') {
            const centerX = isMask ? maskGeometry.x : targetShape.x;
            const halfW = isMask ? (maskGeometry.width * maskGeometry.expansion) / 2 : (targetShape.width || 0) / 2;
            const distFromRight = halfW - (layerCoords.x - centerX);
            return { ...targetShape, roundness: Math.max(0, Math.min(halfW, distFromRight)) };
        }
        if (ptType === 'rect-handle') {
            let newW = Math.max(10, Math.abs(localCoords.x - targetShape.x) * 2);
            let newH = Math.max(10, Math.abs(localCoords.y - targetShape.y) * 2);
            if (ev.shiftKey) {
                const size = Math.max(newW, newH);
                newW = size;
                newH = size;
            }
            return { ...targetShape, width: newW, height: newH };
        }
        if (ptType === 'ellipse-handle') {
            let newRx = Math.max(5, Math.abs(localCoords.x - targetShape.x));
            let newRy = Math.max(5, Math.abs(localCoords.y - targetShape.y));
            if (ev.shiftKey) {
                const size = Math.max(newRx, newRy);
                newRx = size;
                newRy = size;
            }
            return { ...targetShape, rx: newRx, ry: newRy };
        }
        const curPt = targetShape.points?.[ptIdx];
        if (!curPt) return targetShape;
        const newPts = [...targetShape.points];
        if (ptType === 'handleIn' || ptType === 'handleOut') {
            const handleCoords = ev.shiftKey ? snapToStraightAngle(curPt.x, curPt.y, localCoords.x, localCoords.y) : localCoords;
            newPts[ptIdx] = { ...curPt, [ptType]: { x: handleCoords.x - curPt.x, y: handleCoords.y - curPt.y } };
        } else {
            const origPt = originalShape.points?.[ptIdx] || curPt;
            const ptCoords = ev.shiftKey ? snapToStraightAngle(origPt.x, origPt.y, localCoords.x, localCoords.y) : localCoords;
            newPts[ptIdx] = { ...curPt, x: ptCoords.x, y: ptCoords.y };
        }
        return { ...targetShape, points: newPts };
    };

    const onMove = (ev) => {
        if (!gesture.begin(ev)) return;
        const layerCoords = getLayerCoords(ev);

        if (isMask && ptType === 'roundness') {
            const halfW = Math.abs(maskGeometry.width * maskGeometry.expansion) / 2;
            const halfH = Math.abs(maskGeometry.height * maskGeometry.expansion) / 2;
            const fromCorner = Math.max(maskGeometry.x + halfW - layerCoords.x, layerCoords.y - (maskGeometry.y - halfH));
            const roundness = Math.max(0, Math.min(halfW, halfH, fromCorner));
            store.updateActiveComposition(c => ({
                ...c,
                tracks: c.tracks.map(t => t.id !== track.id ? t : writeTrackPropsAtTime(t, { [`mask_${originalShape.id}_roundness`]: roundness }, time))
            }));
            return;
        }

        if (isMask && (ptType === 'rect-handle' || ptType === 'ellipse-handle')) {
            let width = Math.max(10, Math.abs(layerCoords.x - maskGeometry.x) * 2);
            let height = Math.max(10, Math.abs(layerCoords.y - maskGeometry.y) * 2);
            if (ev.shiftKey) {
                const size = Math.max(width, height);
                width = size;
                height = size;
            }
            writeMaskSize(width, height);
            return;
        }

        const updateShapeInList = (shapeList) => {
            if (!shapeList || !shapeList[shapeIdx]) return shapeList;
            const newList = [...shapeList];
            newList[shapeIdx] = updateShape(newList[shapeIdx], layerCoords, ev);
            return newList;
        };

        store.updateActiveComposition(c => ({
            ...c,
            tracks: c.tracks.map(t => {
                if (t.id !== track.id) return t;
                if (isMask) return t.masks ? { ...t, masks: updateShapeInList(t.masks) } : t;
                const liveClip = t.clips?.find(cl => cl.id === clip?.id);
                if (!liveClip) return t;
                const newClip = { ...liveClip, paths: updateShapeInList(liveClip.paths || []) };
                return { ...t, clips: t.clips.map(cl => cl.id === liveClip.id ? newClip : cl) };
            })
        }));
    };

    const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [activeComp, currentTime, compW, compH, viewZoom, viewPan]);

  const handleMaskBoxDrag = useCallback((e, track, mask, handleX = 0, handleY = 0) => {
    e.preventDefault();
    e.stopPropagation();
    setIsPanning(false);
    if (!track || !mask || !containerRef.current) return;

    const store = useStore.getState();
    const time = currentTime;
    const layerTransform = resolveTrackTransform(activeComp, track.id, time);
    const geometry = getMaskGeometry(mask, layerTransform);
    const box = getMaskBox(mask, geometry);
    if (!box) return;

    const rect = containerRef.current.getBoundingClientRect();
    const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
    const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;
    const toLayerLocal = (ev) => compToLayerLocal(
        layerTransform,
        compW / 2 + (ev.clientX - canvasCenterX) / viewZoom,
        compH / 2 + (ev.clientY - canvasCenterY) / viewZoom,
        compW, compH
    );
    const start = toLayerLocal(e);
    const isMove = handleX === 0 && handleY === 0;
    const startPosition = getInterpolatedTransform(track.transform, time).position || [compW / 2, compH / 2];
    const startMaskCenters = (track.masks || []).map(m => {
        const g = getMaskGeometry(m, layerTransform);
        return { id: m.id, x: g.x, y: g.y };
    });
    const gesture = createDragGesture(e.clientX, e.clientY, isMove ? 'Pan Image In Mask' : 'Resize Mask');
    const maskKey = (suffix) => `mask_${mask.id}_${suffix}`;

    const writeLayerValues = (values) => store.updateActiveComposition(c => ({
        ...c,
        tracks: c.tracks.map(t => t.id !== track.id ? t : writeTrackPropsAtTime(t, values, time))
    }));

    const onMove = (ev) => {
        if (!gesture.begin(ev)) return;
        const point = toLayerLocal(ev);
        const dx = point.x - start.x;
        const dy = point.y - start.y;

        if (isMove) {
            const values = { position: [startPosition[0] + (ev.clientX - e.clientX) / viewZoom, startPosition[1] + (ev.clientY - e.clientY) / viewZoom] };
            startMaskCenters.forEach(center => {
                values[`mask_${center.id}_x`] = center.x - dx;
                values[`mask_${center.id}_y`] = center.y - dy;
            });
            writeLayerValues(values);
            return;
        }

        const next = resizeBoxEdges(box, handleX, handleY, dx, dy, ev.shiftKey);
        if (mask.type === 'path') {
            const points = scalePathPoints(mask.points, box, next, geometry.offsetX, geometry.offsetY);
            store.updateActiveComposition(c => ({
                ...c,
                tracks: c.tracks.map(t => t.id !== track.id ? t : { ...t, masks: (t.masks || []).map(m => m.id === mask.id ? { ...m, points } : m) })
            }));
            return;
        }
        const expansion = geometry.expansion || 1;
        writeLayerValues({
            [maskKey('x')]: (next.left + next.right) / 2,
            [maskKey('y')]: (next.top + next.bottom) / 2,
            [maskKey('width')]: (next.right - next.left) / expansion,
            [maskKey('height')]: (next.bottom - next.top) / expansion,
        });
    };

    const onUp = () => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [activeComp, currentTime, compW, compH, viewZoom, viewPan]);

  const handleGizmoDrag = useCallback((e, mode, cursorClass = null, trackOverride = null, handleIndex = -1, handlePoint = null) => {
    e.stopPropagation()
    e.preventDefault()

    const trackToUse = trackOverride || gizmoTrack;
    if (!trackToUse) return

    const startX = e.clientX
    const startY = e.clientY
    const time = currentTime
    const startTransform = getInterpolatedTransform(trackToUse.transform, time)
    const worldTransform = resolveTrackTransform(activeComp, trackToUse.id, time)
    const startScale = toScaleArray(startTransform.scale)
    const startAnchor = getAnchorPoint(startTransform)
    const startRot = startTransform.rotation ?? 0
    const worldRot = worldTransform.rotation ?? 0
    const screenMapper = createLayerScreenMapper(activeComp, trackToUse, worldTransform, time)
    const pivot = screenMapper(...getAnchorPoint(worldTransform))
    const projectedHandle = mode === 'scale' && handlePoint && pivot && isLayerProjected(activeComp, trackToUse, time) ? screenMapper(handlePoint.x, handlePoint.y) : null
    const worldPos = pivot ? [pivot.x, pivot.y] : (worldTransform.position || [compW / 2, compH / 2])

    const containerRect = containerRef.current?.getBoundingClientRect()
    const canvasLeft = containerRect ? containerRect.left + containerRect.width / 2 - (compW * viewZoom) / 2 + viewPan.x : 0
    const canvasTop = containerRect ? containerRect.top + containerRect.height / 2 - (compH * viewZoom) / 2 + viewPan.y : 0
    const screenCX = canvasLeft + worldPos[0] * viewZoom
    const screenCY = canvasTop + worldPos[1] * viewZoom

    let lastAngle = Math.atan2(startY - screenCY, startX - screenCX)
    let accumulatedAngle = 0
    const gesture = createDragGesture(startX, startY, 'Transform Layer')
    const moveTargets = mode === 'move' ? getGroupMoveTargets(activeComp, trackToUse, useStore.getState().selectedTrackIds || [], time) : []

    const computeProjectedScale = (dx, dy) => {
      const vx = projectedHandle.x - pivot.x
      const vy = projectedHandle.y - pivot.y
      const lengthSq = Math.max(vx * vx + vy * vy, MIN_MASK_BOX_SIZE * MIN_MASK_BOX_SIZE)
      const factor = 1 + (dx * vx + dy * vy) / lengthSq
      const clampScale = (v) => Math.abs(v) < 0.1 ? Math.sign(v || 1) * 0.1 : v
      return [
        clampScale(handleIndex === 4 || handleIndex === 5 ? startScale[0] : startScale[0] * factor),
        clampScale(handleIndex === 6 || handleIndex === 7 ? startScale[1] : startScale[1] * factor),
      ]
    }

    const computeScale = (evt, dx, dy) => {
      if (projectedHandle) return computeProjectedScale(dx, dy)
      const angleRad = -worldRot * Math.PI / 180;
      const localDx = dx * Math.cos(angleRad) - dy * Math.sin(angleRad);
      const localDy = dx * Math.sin(angleRad) + dy * Math.cos(angleRad);

      const awayFromAnchor = (v) => Math.sign(v || 1) * Math.max(Math.abs(v), MIN_MASK_BOX_SIZE);
      const scaleDeltaX = handleIndex !== 4 && handleIndex !== 5 ? localDx * 100 / awayFromAnchor(handlePoint.x - startAnchor[0]) : 0;
      const scaleDeltaY = handleIndex !== 6 && handleIndex !== 7 ? localDy * 100 / awayFromAnchor(handlePoint.y - startAnchor[1]) : 0;

      let newScaleX = startScale[0] + scaleDeltaX;
      let newScaleY = startScale[1] + scaleDeltaY;

      if (evt.shiftKey && handleIndex < 4) {
        const ratioX = newScaleX / (startScale[0] || 1);
        const ratioY = newScaleY / (startScale[1] || 1);
        const dominantRatio = Math.abs(ratioX - 1) > Math.abs(ratioY - 1) ? ratioX : ratioY;
        newScaleX = startScale[0] * dominantRatio;
        newScaleY = startScale[1] * dominantRatio;
      }

      const clampScale = (v) => Math.abs(v) < 0.1 ? Math.sign(v || 1) * 0.1 : v;
      return [clampScale(newScaleX), clampScale(newScaleY)];
    }

    const onMove = (evt) => {
      if (mode === 'rotate') {
        const currentAngle = Math.atan2(evt.clientY - screenCY, evt.clientX - screenCX);
        accumulatedAngle += normalizeAngleDelta(currentAngle - lastAngle);
        lastAngle = currentAngle;
      }
      if (!gesture.begin(evt)) return

      let rawDx = evt.clientX - startX;
      let rawDy = evt.clientY - startY;

      if (evt.shiftKey && mode === 'move') {
        if (Math.abs(rawDx) > Math.abs(rawDy)) {
          rawDy = 0;
        } else {
          rawDx = 0;
        }
      }

      const dx = rawDx / viewZoom;
      const dy = rawDy / viewZoom;

      if (mode === 'move') {
        updateActiveComposition(comp => ({
          ...comp,
          tracks: comp.tracks.map(t => {
            const target = moveTargets.find(m => m.id === t.id)
            return target ? writeTrackPropsAtTime(t, { position: [target.startPos[0] + dx, target.startPos[1] + dy] }, time) : t
          })
        }))
        return
      }

      let values = null;
      if (mode === 'scale') {
        values = { scale: computeScale(evt, dx, dy) };
      } else if (mode === 'rotate') {
        let finalAngle = startRot + accumulatedAngle * (180 / Math.PI);
        if (evt.shiftKey) finalAngle = Math.round(finalAngle / 45) * 45;
        values = { rotation: finalAngle };
      }
      if (!values) return;

      updateActiveComposition(comp => ({
        ...comp,
        tracks: comp.tracks.map(t => t.id !== trackToUse.id ? t : writeTrackPropsAtTime(t, values, time))
      }))
    }

    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.classList.remove('cursor-rotate-custom')
    }

    if (mode === 'rotate') {
      document.body.classList.add('cursor-rotate-custom');
    } else {
      document.body.style.cursor = mode === 'move' ? 'grabbing' : (cursorClass || 'crosshair');
    }

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [gizmoTrack, activeComp, currentTime, viewZoom, viewPan, updateActiveComposition, compW, compH])

  const startMarqueeSelection = useCallback((e) => {
    if (!activeComp || !containerRef.current) return
    const baseIds = isAdditiveClick(e) ? (useStore.getState().selectedTrackIds || []) : []
    const startX = e.clientX
    const startY = e.clientY
    const rect = containerRef.current.getBoundingClientRect()
    const canvasCenterX = rect.left + rect.width / 2 + viewPan.x
    const canvasCenterY = rect.top + rect.height / 2 + viewPan.y
    const toComp = (clientX, clientY) => ({
      x: compW / 2 + (clientX - canvasCenterX) / viewZoom,
      y: compH / 2 + (clientY - canvasCenterY) / viewZoom,
    })
    const toBox = (ev) => ({
      left: Math.min(startX, ev.clientX), top: Math.min(startY, ev.clientY),
      width: Math.abs(ev.clientX - startX), height: Math.abs(ev.clientY - startY),
    })

    const onMove = (ev) => setMarquee(toBox(ev))
    const onUp = (ev) => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      setMarquee(null)
      const box = toBox(ev)
      if (box.width < MARQUEE_MIN_SIZE || box.height < MARQUEE_MIN_SIZE) return
      const topLeft = toComp(box.left, box.top)
      const bottomRight = toComp(box.left + box.width, box.top + box.height)
      const hitIds = getPickableLayers(activeComp, currentTime, assets)
        .filter(layer => {
          const corners = getLayerCompCorners(layer)
          if (corners.length === 0) return false
          const xs = corners.map(c => c.x)
          const ys = corners.map(c => c.y)
          return Math.max(...xs) >= topLeft.x && Math.min(...xs) <= bottomRight.x && Math.max(...ys) >= topLeft.y && Math.min(...ys) <= bottomRight.y
        })
        .map(layer => layer.track.id)
      useStore.getState().setSelectedTrackIds([...new Set([...baseIds, ...hitIds])])
    }

    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [activeComp, currentTime, assets, compW, compH, viewZoom, viewPan])

  const zoomViewAt = useCallback((clientX, clientY, factor) => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    const nextZoom = clampViewZoom(viewZoom * factor)
    const ratio = nextZoom / viewZoom
    setViewPan({
      x: clientX - centerX - (clientX - centerX - viewPan.x) * ratio,
      y: clientY - centerY - (clientY - centerY - viewPan.y) * ratio,
    })
    setViewZoom(nextZoom)
  }, [viewZoom, viewPan])

  const handleMouseDown = useCallback((e) => {
    if (editingTextTrackId) {
      const track = activeComp?.tracks?.find(t => t.id === editingTextTrackId);
      if (track && track.type === 'text' && (!track.textOptions?.text || track.textOptions.text.trim() === '')) {
          useStore.getState().updateActiveComposition(c => ({
              ...c,
              tracks: c.tracks.filter(t => t.id !== editingTextTrackId)
          }));
      }
      setEditingTextTrackId(null);
    }

    const activeTool = useStore.getState().activeTool;

    if (e.button === 1 || e.button === 2 || activeTool === 'hand') {
      e.preventDefault()
      setIsPanning(true)
      panStartRef.current = { x: e.clientX - viewPan.x, y: e.clientY - viewPan.y }
      return
    }
    if (e.button !== 0) return

    if (activeTool === 'zoom') {
      e.preventDefault()
      zoomViewAt(e.clientX, e.clientY, e.altKey ? 0.8 : 1.25)
      return
    }

    const unprojectCoordinates = (compX, compY, trackId) => {
        if (!trackId || !activeComp?.tracks?.some(t => t.id === trackId)) return { x: compX - compW / 2, y: compY - compH / 2 };
        return compToLayerLocal(resolveTrackTransform(activeComp, trackId, currentTime), compX, compY, compW, compH);
    };

    if (activeTool === 'rect' || activeTool === 'ellipse') {
        e.preventDefault();
        const rect = containerRef.current.getBoundingClientRect();
        const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
        const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;
        const cx = compW / 2 + (e.clientX - canvasCenterX) / viewZoom;
        const cy = compH / 2 + (e.clientY - canvasCenterY) / viewZoom;

        setDrawingPreview({ type: activeTool, startX: cx, startY: cy, currentX: cx, currentY: cy, isShift: e.shiftKey, isAlt: e.altKey });

        const onMove = (ev) => {
            const mCx = compW / 2 + (ev.clientX - canvasCenterX) / viewZoom;
            const mCy = compH / 2 + (ev.clientY - canvasCenterY) / viewZoom;
            setDrawingPreview(prev => prev ? ({ ...prev, currentX: mCx, currentY: mCy, isShift: ev.shiftKey, isAlt: ev.altKey }) : null);
        };

        const onUp = (ev) => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);

            const prev = drawingPreviewRef.current;
            setDrawingPreview(null);
            useStore.getState().setActiveTool('selection');
            if (!prev) return;

            const mCx = compW / 2 + (ev.clientX - canvasCenterX) / viewZoom;
            const mCy = compH / 2 + (ev.clientY - canvasCenterY) / viewZoom;
            const target = resolveDrawTarget(useStore.getState(), activeComp);
            const startLocal = unprojectCoordinates(prev.startX, prev.startY, target.targetTrackId);
            const currentLocal = unprojectCoordinates(mCx, mCy, target.targetTrackId);

            let width = 0;
            let height = 0;
            let x = 0;
            let y = 0;

            if (ev.altKey) {
                width = Math.abs(currentLocal.x - startLocal.x) * 2;
                height = Math.abs(currentLocal.y - startLocal.y) * 2;
                if (ev.shiftKey) {
                    const size = Math.max(width, height);
                    width = size;
                    height = size;
                }
                x = startLocal.x;
                y = startLocal.y;
            } else {
                width = Math.abs(currentLocal.x - startLocal.x);
                height = Math.abs(currentLocal.y - startLocal.y);
                if (ev.shiftKey) {
                    const size = Math.max(width, height);
                    const signX = currentLocal.x >= startLocal.x ? 1 : -1;
                    const signY = currentLocal.y >= startLocal.y ? 1 : -1;
                    width = size;
                    height = size;
                    x = startLocal.x + (signX * size) / 2;
                    y = startLocal.y + (signY * size) / 2;
                } else {
                    x = Math.min(currentLocal.x, startLocal.x) + width / 2;
                    y = Math.min(currentLocal.y, startLocal.y) + height / 2;
                }
            }

            if (width <= 5 || height <= 5) return;
            const shape = {
                id: createDrawnShapeId(target.isMask),
                color: target.isMask ? getRandomMaskColor() : undefined,
                type: prev.type, x, y,
                width: prev.type === 'rect' ? width : undefined,
                height: prev.type === 'rect' ? height : undefined,
                rx: prev.type === 'ellipse' ? width / 2 : undefined,
                ry: prev.type === 'ellipse' ? height / 2 : undefined,
                roundness: 0
            };
            commitDrawnShape(shape, target);
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
        return;
    }

    if (activeTool === 'pen') {
        e.preventDefault();
        const rect = containerRef.current.getBoundingClientRect();
        const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
        const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;
        let cx = compW / 2 + (e.clientX - canvasCenterX) / viewZoom;
        let cy = compH / 2 + (e.clientY - canvasCenterY) / viewZoom;

        const prev = drawingPreviewRef.current;
        if (e.shiftKey && prev && prev.type === 'path' && prev.rawPoints && prev.rawPoints.length > 0) {
            const lastRaw = prev.rawPoints[prev.rawPoints.length - 1];
            const snapped = snapToStraightAngle(lastRaw.x, lastRaw.y, cx, cy);
            cx = snapped.x;
            cy = snapped.y;
        }

        const target = resolveDrawTarget(useStore.getState(), activeComp);
        const localCoords = unprojectCoordinates(cx, cy, target.targetTrackId);

        if (prev && prev.type === 'path' && prev.rawPoints?.length > 0) {
            const dist = Math.hypot(cx - prev.rawPoints[0].x, cy - prev.rawPoints[0].y);
            if (prev.points.length > 2 && dist < 10 / viewZoom) {
                setDrawingPreview(null);
                const shape = { id: createDrawnShapeId(target.isMask), color: target.isMask ? getRandomMaskColor() : undefined, type: 'path', points: prev.points, closed: true };
                commitDrawnShape(shape, target);
                setTimeout(() => useStore.getState().setActiveTool('selection'), 10);
                return;
            }
        }

        let currentPtIndex = -1;
        const currentPointRaw = { x: cx, y: cy };
        setDrawingPreview(p => {
            if (p && p.type === 'path') {
                currentPtIndex = p.points.length;
                return { ...p, points: [...p.points, localCoords], rawPoints: [...p.rawPoints, currentPointRaw] };
            }
            currentPtIndex = 0;
            return { type: 'path', points: [localCoords], rawPoints: [currentPointRaw] };
        });

        const onMoveDrag = (ev) => {
            const mCx = compW / 2 + (ev.clientX - canvasCenterX) / viewZoom;
            const mCy = compH / 2 + (ev.clientY - canvasCenterY) / viewZoom;

            setDrawingPreview(prevPreview => {
                if (!prevPreview || !prevPreview.points || currentPtIndex < 0 || currentPtIndex >= prevPreview.points.length) return prevPreview;
                const pts = [...prevPreview.points];
                const pt = pts[currentPtIndex];
                const ptRaw = prevPreview.rawPoints?.[currentPtIndex] || currentPointRaw;

                let curLocal;
                if (ev.shiftKey && ptRaw) {
                    const snapped = snapToStraightAngle(ptRaw.x, ptRaw.y, mCx, mCy);
                    curLocal = unprojectCoordinates(snapped.x, snapped.y, target.targetTrackId);
                } else {
                    curLocal = unprojectCoordinates(mCx, mCy, target.targetTrackId);
                }

                const handleOut = { x: curLocal.x - pt.x, y: curLocal.y - pt.y };
                const handleIn = { x: -(curLocal.x - pt.x), y: -(curLocal.y - pt.y) };
                pts[currentPtIndex] = { ...pt, handleOut, handleIn };
                return { ...prevPreview, points: pts };
            });
        };

        const onUpDrag = () => {
            document.removeEventListener('mousemove', onMoveDrag);
            document.removeEventListener('mouseup', onUpDrag);
        };

        document.addEventListener('mousemove', onMoveDrag);
        document.addEventListener('mouseup', onUpDrag);
        return;
    }

    if (useStore.getState().selectedMaskId) {
        useStore.getState().setSelectedMaskId(null)
        return
    }

    const clickedTrackId = handleCanvasClick(e)
    if (clickedTrackId) {
        const trackToDrag = activeComp.tracks.find(t => t.id === clickedTrackId);
        handleGizmoDrag(e, 'move', null, trackToDrag);
        return
    }
    startMarqueeSelection(e)
  }, [viewPan, handleCanvasClick, editingTextTrackId, handleGizmoDrag, activeComp, compW, compH, viewZoom, currentTime, zoomViewAt, startMarqueeSelection])

  const zoomPct = Math.round(viewZoom * 100)

  return (
    <div className="flex flex-col w-full h-full min-w-0 min-h-0 overflow-hidden">
      {marquee && (
        <div
          className="fixed z-50 border border-ae-accent bg-ae-accent/10 pointer-events-none"
          style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }}
        />
      )}
      <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 gap-2 shrink-0 z-10">
        <button
          onClick={fitToScreen}
          className="text-[10px] px-2 py-0.5 border border-ae-border rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
          title="Fit to Screen (double-click canvas)"
        >Fit</button>
        <div className="flex items-center gap-1">
          <button onClick={() => setViewZoom(z => clampViewZoom(z / 1.25))} className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover text-sm font-bold">-</button>
          <span className="text-[10px] font-mono text-ae-muted w-10 text-center tabular-nums">{zoomPct}%</span>
          <button onClick={() => setViewZoom(z => clampViewZoom(z * 1.25))} className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover text-sm font-bold">+</button>
        </div>
        <button onClick={() => setViewZoom(1)} className="text-[10px] px-1.5 py-0.5 border border-ae-border/50 rounded text-ae-muted hover:text-white hover:bg-ae-hover">100%</button>

        <div className="w-px h-4 bg-ae-border mx-1" />

        <button
          onClick={() => setShowGizmo(g => !g)}
          className={`text-[10px] px-2 py-0.5 border rounded transition-colors ${showGizmo ? 'border-ae-accent text-ae-accent bg-ae-accent/10 font-semibold' : 'border-ae-border text-ae-muted hover:text-white hover:bg-ae-hover'}`}
          title="Toggle Transform Gizmo (select a layer first)"
        >Gizmo</button>

        <button
          onClick={() => setShowAlpha(!showAlpha)}
          className={`text-[10px] px-2.5 py-0.5 border rounded transition-all font-bold ${showAlpha ? 'border-emerald-400 text-white bg-emerald-500 shadow-md shadow-emerald-500/20 font-bold' : 'border-ae-border text-ae-muted hover:text-white hover:bg-ae-hover'}`}
          title="Toggle Transparency Grid (+ Alpha Background)"
        >Alpha</button>

        <button
          onClick={() => setShowGrid(g => !g)}
          className={`text-[10px] px-2 py-0.5 border rounded transition-colors ${showGrid ? 'border-ae-accent text-ae-accent bg-ae-accent/10 font-semibold' : 'border-ae-border text-ae-muted hover:text-white hover:bg-ae-hover'}`}
          title="Toggle Proportional Grid & Safe Zones"
        >Grid</button>

        <label className="flex items-center gap-1 text-ae-muted" title="Preview resolution: lower is faster. Auto matches the screen. Export always renders at full quality.">
          <Gauge size={12} />
          <select
            value={previewResolution}
            onChange={e => setPreviewResolution(e.target.value)}
            className="bg-[#1a1a1a] text-white text-[10px] border border-[#333] rounded outline-none cursor-pointer hover:border-[#858585] py-0.5 px-1"
          >
            {PREVIEW_RESOLUTIONS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>

        <div className="flex-1" />
        {activeComp && (
          <span className="text-xs font-mono font-semibold text-white/90">{activeComp.width} x {activeComp.height}</span>
        )}
        <button
          className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover"
          onClick={() => setIsPlaying(!isPlaying)}
          title="Play/Pause"
        >
          {isPlaying ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
          )}
        </button>
      </div>

      <div
        ref={containerRef}
        className="flex-1 relative overflow-hidden bg-ae-app/50"
        onMouseDown={handleMouseDown}
        onDoubleClick={handleDoubleClick}
        onDrop={handleDrop}
        onDragOver={e => e.preventDefault()}
        style={{ cursor: isPanning ? 'grabbing' : (['pen', 'rect', 'ellipse'].includes(activeTool) ? 'crosshair' : (activeTool === 'text' ? 'text' : (activeTool === 'zoom' ? 'zoom-in' : 'default'))) }}
      >
        {!activeComp ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-center">
              <div className="text-5xl font-black text-white tracking-widest mb-2 drop-shadow-lg">MOTION STUDIO</div>
              <div className="text-sm font-semibold text-ae-accent uppercase tracking-wider mb-4">No Composition Open</div>
              <button onClick={() => setShowCompModal(true)} className="px-5 py-2 bg-ae-accent hover:bg-ae-blue text-white font-bold rounded text-xs transition-colors shadow-lg">New Composition</button>
            </div>
          </div>
        ) : (
          <div
            className="absolute"
            style={{
              left: '50%',
              top: '50%',
              transform: `translate(calc(-50% + ${viewPan.x}px), calc(-50% + ${viewPan.y}px)) scale(${viewZoom})`,
              transformOrigin: 'center center',
              width: compW,
              height: compH,
            }}
          >
            <div
              className={`absolute inset-0 transition-opacity duration-150 pointer-events-none ${showAlpha ? 'opacity-100' : 'opacity-0'}`}
              style={{
                backgroundImage: 'linear-gradient(45deg, #e0e0e0 25%, transparent 25%), linear-gradient(-45deg, #e0e0e0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e0e0e0 75%), linear-gradient(-45deg, transparent 75%, #e0e0e0 75%)',
                backgroundSize: '20px 20px',
                backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0',
                backgroundColor: '#ffffff'
              }}
            />

            <canvas
              id="viewport-canvas"
              ref={canvasRef}
              width={targetCanvasW}
              height={targetCanvasH}
              className="absolute inset-0 shadow-2xl"
              style={{ display: 'block', width: compW, height: compH, pointerEvents: 'none' }}
            />
            <div className="absolute inset-0 border border-white/20 pointer-events-none" />

            {showGrid && (
              <div className="absolute inset-0 pointer-events-none" style={{
                backgroundImage: 'linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)',
                backgroundSize: '10% 10%'
              }}>
                <div className="absolute top-1/2 left-0 w-full h-px bg-[#4fc3f7] opacity-60" />
                <div className="absolute top-0 left-1/2 w-px h-full bg-[#4fc3f7] opacity-60" />
                <div className="absolute top-[10%] left-[10%] right-[10%] bottom-[10%] border border-[#4fc3f7] opacity-60" />
                <div className="absolute top-[5%] left-[5%] right-[5%] bottom-[5%] border border-[#4fc3f7] opacity-30" />
              </div>
            )}

            {editingTextTrackId && gizmoTrack?.id === editingTextTrackId && gizmoTrack.type === 'text' && (() => {
              let sc = gizmoTransform.scale ?? [100, 100];
              if (typeof sc === 'number') sc = [sc, sc];
              const scX = sc[0] / 100;
              const scY = sc[1] / 100;
              const rot = gizmoTransform.rotation ?? 0;
              
              const opts = gizmoTrack.textOptions;
              if (!opts) return null;

              const align = opts.align || opts.textAlign || 'center';
              let overlayOffsetCX = 0;
              if (align === 'left') overlayOffsetCX = gizmoW / 2;
              else if (align === 'right') overlayOffsetCX = -gizmoW / 2;

              const { x: overlayPx, y: overlayPy } = layerLocalToComp(gizmoTransform, overlayOffsetCX, 0, compW, compH);

              return (
                <textarea
                  dir="auto"
                  ref={el => {
                      if (el && document.activeElement !== el) {
                          setTimeout(() => el.focus(), 10);
                      }
                  }}
                  onBlur={() => {
                      if (!opts.text || opts.text.trim() === '') {
                          useStore.getState().commitHistory('Delete Empty Text Layer');
                          useStore.getState().updateActiveComposition(c => ({
                              ...c,
                              tracks: c.tracks.filter(t => t.id !== gizmoTrack.id)
                          }));
                      }
                      setEditingTextTrackId(null);
                  }}
                  onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === 'Escape') {
                        if (!opts.text || opts.text.trim() === '') {
                            useStore.getState().commitHistory('Delete Empty Text Layer');
                            useStore.getState().updateActiveComposition(c => ({
                                ...c,
                                tracks: c.tracks.filter(t => t.id !== gizmoTrack.id)
                            }));
                        }
                        setEditingTextTrackId(null);
                    }
                  }}
                  onMouseDown={e => e.stopPropagation()}
                  onChange={(e) => updateTextProperty(gizmoTrack.id, 'text', e.target.value)}
                  value={opts.text}
                  style={{
                    position: 'absolute',
                    left: overlayPx,
                    top: overlayPy,
                    transform: `translate(-50%, -50%) rotate(${rot}deg) scale(${scX}, ${scY})`,
                    transformOrigin: 'center',
                    fontFamily: opts.fontFamily || 'sans-serif',
                    fontSize: `${gizmoTransform.fontSize ?? opts.fontSize ?? 100}px`,
                    fontWeight: opts.fontWeight || 'normal',
                    fontStyle: opts.fontStyle || 'normal',
                    textTransform: opts.textTransform || 'none',
                    color: 'transparent',
                    caretColor: opts.fillColor || '#ffffff',
                    letterSpacing: `${gizmoTransform.tracking ?? opts.tracking ?? 0}px`,
                    lineHeight: gizmoTransform.lineHeight ?? opts.lineHeight ?? 1.2,
                    textAlign: align,
                    background: 'transparent',
                    border: '1px dashed #2D8CFF',
                    outline: 'none',
                    resize: 'none',
                    minWidth: `${gizmoW + 20}px`,
                    minHeight: `${gizmoH + 20}px`,
                    overflow: 'visible',
                    whiteSpace: 'pre',
                    padding: 0,
                    margin: 0
                  }}
                />
              )
            })()}

            {showGizmo && activeComp && (selectedTrackIds || []).length > 1 && (
              <svg
                className="absolute inset-0 overflow-visible pointer-events-none"
                width={compW}
                height={compH}
                style={{ position: 'absolute', top: 0, left: 0 }}
              >
                {getPickableLayers(activeComp, currentTime, assets)
                  .filter(layer => selectedTrackIds.includes(layer.track.id) && layer.track.id !== gizmoTrack?.id)
                  .map(layer => (
                    <polygon
                      key={layer.track.id}
                      points={getLayerCompCorners(layer).map(c => `${c.x},${c.y}`).join(' ')}
                      fill="none"
                      stroke={layer.track.color || '#2D8CFF'}
                      strokeWidth={1.5 / viewZoom}
                      strokeDasharray={`${6 / viewZoom} ${4 / viewZoom}`}
                    />
                  ))}
              </svg>
            )}

            {showGizmo && gizmoTransform && isGizmoTrackActive && !editingTextTrackId && (() => {
              const px = gizmoTransform.position?.[0] ?? compW / 2
              const py = gizmoTransform.position?.[1] ?? compH / 2
              
              let sc = gizmoTransform.scale ?? [100, 100];
              if (typeof sc === 'number') sc = [sc, sc];
              const scX = sc[0] / 100;
              const scY = sc[1] / 100;

              const rot = gizmoTransform.rotation ?? 0
              const [anchorX, anchorY] = getAnchorPoint(gizmoTransform)
              const cxOff = (gizmoCX - anchorX) * scX
              const cyOff = (gizmoCY - anchorY) * scY
              const hw = Math.abs(gizmoW * scX) / 2
              const hh = Math.abs(gizmoH * scY) / 2
              const rWidth = Math.abs(gizmoW * scX)
              const rHeight = Math.abs(gizmoH * scY)

              const left = cxOff - hw
              const top = cyOff - hh
              const right = cxOff + hw
              const bottom = cyOff + hh

              const strokeW = 1.5 / viewZoom
              const hs = 10 / viewZoom
              const pColor = gizmoTrack.type === 'null' ? '#e57373' : (gizmoTrack.color || "#2D8CFF")
              const activeMask = gizmoTrack.masks?.find(m => m.id === selectedMaskId) || null
              const layerHasMasks = (gizmoTrack.masks?.length || 0) > 0

              if (!layerHasMasks && isLayerProjected(activeComp, gizmoTrack, currentTime)) {
                return (
                  <ProjectedLayerGizmo
                    mapper={createLayerScreenMapper(activeComp, gizmoTrack, gizmoTransform, currentTime)}
                    bounds={{ left: gizmoCX - gizmoW / 2, right: gizmoCX + gizmoW / 2, top: gizmoCY - gizmoH / 2, bottom: gizmoCY + gizmoH / 2 }}
                    anchor={[anchorX, anchorY]}
                    color={pColor}
                    viewZoom={viewZoom}
                    compW={compW}
                    compH={compH}
                    onMove={(e) => handleGizmoDrag(e, 'move')}
                    onRotate={(e) => handleGizmoDrag(e, 'rotate', 'cursor-rotate-custom')}
                    onScale={(e, cursorClass, handleIndex, handlePoint) => handleGizmoDrag(e, 'scale', cursorClass, null, handleIndex, handlePoint)}
                  />
                )
              }

              return (
                <svg
                  className={`absolute inset-0 overflow-visible pointer-events-none ${DRAWING_TOOLS.includes(activeTool) ? '[&_*]:!pointer-events-none' : ''}`}
                  width={compW}
                  height={compH}
                  style={{ position: 'absolute', top: 0, left: 0 }}
                >
                  <g transform={`translate(${px},${py}) rotate(${rot})`} style={{ pointerEvents: 'auto' }}>
                    {!layerHasMasks && (<>
                    <rect
                      x={left} y={top} width={rWidth} height={rHeight}
                      fill="transparent"
                      className="cursor-move"
                      style={{ pointerEvents: 'all' }}
                      onMouseDown={(e) => handleGizmoDrag(e, 'move')}
                    />
                    <rect
                      x={left} y={top} width={rWidth} height={rHeight}
                      fill="none" stroke={pColor} strokeWidth={strokeW * 1.5}
                      className="cursor-move"
                      style={{ filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.5))', pointerEvents: 'all' }}
                      onMouseDown={(e) => handleGizmoDrag(e, 'move')}
                    />
                    {[[left, top], [right, top], [right, bottom], [left, bottom], [cxOff, top], [cxOff, bottom], [left, cyOff], [right, cyOff]].map(([cx, cy], i) => {
                      const scaleCursorClass = getScaleCursor(cx - cxOff, cy - cyOff);
                      return (
                        <g key={i}>
                          {i < 4 && (
                            <circle
                              cx={cx + Math.sign(cx - cxOff || 1) * hs * 1.5} cy={cy + Math.sign(cy - cyOff || 1) * hs * 1.5} r={hs * 2}
                              fill="transparent"
                              className="cursor-rotate-custom"
                              style={{ pointerEvents: 'all' }}
                              onMouseDown={(e) => handleGizmoDrag(e, 'rotate', 'cursor-rotate-custom')}
                            />
                          )}
                          <rect
                            x={cx - hs / 2} y={cy - hs / 2} width={hs} height={hs} rx={2 / viewZoom}
                            fill="#FFF" stroke={pColor} strokeWidth={strokeW}
                            className={scaleCursorClass}
                            style={{ pointerEvents: 'all', filter: 'drop-shadow(0px 1px 3px rgba(0,0,0,0.5))' }}
                            onMouseDown={(e) => handleGizmoDrag(e, 'scale', scaleCursorClass, null, i, { x: cx / scX + anchorX, y: cy / scY + anchorY })}
                          />
                        </g>
                      )
                    })}
                    </>)}

                    {(() => {
                        const clip = gizmoTrack.clips?.find(c => currentTime >= c.start && currentTime <= c.start + c.duration);
                        const elementsToRender = [];
                        const vertexScale = viewZoom * ((Math.abs(scX) + Math.abs(scY)) / 2 || 1);
                        const px2 = (n) => n / vertexScale;

                        const toDisplayShape = (shape, isMask) => {
                            if (!isMask) return { shape, offX: 0, offY: 0 };
                            const g = getMaskGeometry(shape, gizmoTransform);
                            const finalW = g.width * g.expansion;
                            const finalH = g.height * g.expansion;
                            return {
                                shape: { ...shape, x: g.x, y: g.y, width: finalW, height: finalH, rx: finalW / 2, ry: finalH / 2, roundness: getMaskCornerRadius(g) },
                                offX: g.offsetX,
                                offY: g.offsetY,
                            };
                        };

                        const renderShapes = (shapes, isMask) => {
                            if (!shapes) return;
                            shapes.forEach((rawShape, shapeIdx) => {
                                if (isMask && activeMask && rawShape.id !== activeMask.id) return;
                                const usesMaskBox = isMask && activeMask?.id === rawShape.id;
                                const { shape, offX, offY } = toDisplayShape(rawShape, isMask);
                                const mColor = shape.color || (isMask ? '#ffab40' : pColor);
                                const keyBase = `shape-${isMask ? 'mask' : 'shape'}-${shapeIdx}`;
                                if (shape.type === 'path' && shape.points) {
                                    shape.points.forEach((rawPt, ptIdx) => {
                                        const pt = { ...rawPt, x: rawPt.x + offX, y: rawPt.y + offY };
                                        elementsToRender.push(
                                            <g key={`${keyBase}-${ptIdx}`}>
                                                {pt.handleIn && (
                                                    <g>
                                                        <line
                                                            x1={pt.x} y1={pt.y}
                                                            x2={pt.x + pt.handleIn.x} y2={pt.y + pt.handleIn.y}
                                                            stroke={mColor} strokeWidth={px2(1)}
                                                        />
                                                        <circle
                                                            cx={pt.x + pt.handleIn.x} cy={pt.y + pt.handleIn.y} r={px2(3)}
                                                            fill={mColor} stroke="#ffffff" strokeWidth={px2(1)}
                                                            className="cursor-pointer"
                                                            style={{ pointerEvents: 'all' }}
                                                            onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, ptIdx, 'handleIn')}
                                                        />
                                                    </g>
                                                )}
                                                {pt.handleOut && (
                                                    <g>
                                                        <line
                                                            x1={pt.x} y1={pt.y}
                                                            x2={pt.x + pt.handleOut.x} y2={pt.y + pt.handleOut.y}
                                                            stroke={mColor} strokeWidth={px2(1)}
                                                        />
                                                        <circle
                                                            cx={pt.x + pt.handleOut.x} cy={pt.y + pt.handleOut.y} r={px2(3)}
                                                            fill={mColor} stroke="#ffffff" strokeWidth={px2(1)}
                                                            className="cursor-pointer"
                                                            style={{ pointerEvents: 'all' }}
                                                            onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, ptIdx, 'handleOut')}
                                                        />
                                                    </g>
                                                )}
                                                <rect
                                                    x={pt.x - px2(3)} y={pt.y - px2(3)} width={px2(6)} height={px2(6)}
                                                    fill="white" stroke={mColor} strokeWidth={px2(1)}
                                                    className="cursor-move"
                                                    style={{ pointerEvents: 'all' }}
                                                    onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, ptIdx)}
                                                />
                                            </g>
                                        );
                                    });
                                } else if (shape.type === 'rect') {
                                    const hw = (shape.width || 0) / 2;
                                    const hh = (shape.height || 0) / 2;
                                    const corners = [
                                        [shape.x - hw, shape.y - hh],
                                        [shape.x + hw, shape.y - hh],
                                        [shape.x + hw, shape.y + hh],
                                        [shape.x - hw, shape.y + hh]
                                    ];
                                    if (!usesMaskBox) corners.forEach(([cx, cy], cIdx) => {
                                        elementsToRender.push(
                                            <rect
                                                key={`${keyBase}-corner-${cIdx}`}
                                                x={cx - px2(3)} y={cy - px2(3)} width={px2(6)} height={px2(6)}
                                                fill="white" stroke={mColor} strokeWidth={px2(1)}
                                                className="cursor-nwse-resize"
                                                style={{ pointerEvents: 'all' }}
                                                onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, -1, 'rect-handle')}
                                            />
                                        );
                                    });

                                    elementsToRender.push(
                                        <g key={`${keyBase}-roundness`}>
                                            <circle
                                                cx={(shape.x + hw) - Math.max(shape.roundness || 0, px2(16))} cy={(shape.y - hh) + Math.max(shape.roundness || 0, px2(16))} r={px2(5)}
                                                fill="white" stroke={mColor} strokeWidth={px2(1.5)}
                                                className="cursor-pointer"
                                                style={{ pointerEvents: 'all' }}
                                                onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, -1, 'roundness')}
                                            />
                                        </g>
                                    );
                                } else if (shape.type === 'ellipse') {
                                    const rx = shape.rx || 20;
                                    const ry = shape.ry || 20;
                                    const pts = [
                                        [shape.x + rx, shape.y],
                                        [shape.x - rx, shape.y],
                                        [shape.x, shape.y + ry],
                                        [shape.x, shape.y - ry]
                                    ];
                                    if (!usesMaskBox) pts.forEach(([cx, cy], eIdx) => {
                                        elementsToRender.push(
                                            <rect
                                                key={`${keyBase}-ellipse-${eIdx}`}
                                                x={cx - px2(3)} y={cy - px2(3)} width={px2(6)} height={px2(6)}
                                                fill="white" stroke={mColor} strokeWidth={px2(1)}
                                                className="cursor-nwse-resize"
                                                style={{ pointerEvents: 'all' }}
                                                onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, -1, 'ellipse-handle')}
                                            />
                                        );
                                    });
                                }
                            });
                        };

                        const activeMaskBox = activeMask ? getMaskBox(activeMask, getMaskGeometry(activeMask, gizmoTransform)) : null;
                        if (activeMaskBox) {
                            const maskColor = activeMask.color || '#ffab40';
                            const boxMidX = (activeMaskBox.left + activeMaskBox.right) / 2;
                            const boxMidY = (activeMaskBox.top + activeMaskBox.bottom) / 2;
                            const boxW = activeMaskBox.right - activeMaskBox.left;
                            const boxH = activeMaskBox.bottom - activeMaskBox.top;
                            elementsToRender.push(
                                <rect
                                    key="mask-box-body"
                                    x={activeMaskBox.left} y={activeMaskBox.top} width={boxW} height={boxH}
                                    fill="transparent" stroke={maskColor} strokeWidth={px2(1.5)} strokeDasharray={`${px2(6)} ${px2(4)}`}
                                    className="cursor-move"
                                    style={{ pointerEvents: 'all' }}
                                    onMouseDown={(e) => handleMaskBoxDrag(e, gizmoTrack, activeMask)}
                                />
                            );
                            [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([handleX, handleY]) => {
                                const hx = handleX < 0 ? activeMaskBox.left : handleX > 0 ? activeMaskBox.right : boxMidX;
                                const hy = handleY < 0 ? activeMaskBox.top : handleY > 0 ? activeMaskBox.bottom : boxMidY;
                                elementsToRender.push(
                                    <rect
                                        key={`mask-box-${handleX}-${handleY}`}
                                        x={hx - px2(4)} y={hy - px2(4)} width={px2(8)} height={px2(8)}
                                        fill={maskColor} stroke="#ffffff" strokeWidth={px2(1)}
                                        className={getScaleCursor(handleX, handleY)}
                                        style={{ pointerEvents: 'all' }}
                                        onMouseDown={(e) => handleMaskBoxDrag(e, gizmoTrack, activeMask, handleX, handleY)}
                                    />
                                );
                            });
                        }

                        if (activeMask) {
                            renderShapes(gizmoTrack.masks, true);
                        } else {
                            gizmoTrack.masks?.forEach((mask, maskIdx) => {
                                const geometry = getMaskGeometry(mask, gizmoTransform);
                                const enterMaskMode = (e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    useStore.getState().setSelectedMaskId(mask.id);
                                };
                                elementsToRender.push(
                                    <g key={`mask-outline-${mask.id || maskIdx}`}>
                                        <MaskOutline mask={mask} geometry={geometry} fill="none" stroke={mask.color || '#ffab40'} strokeWidth={px2(1.5)} style={{ pointerEvents: 'none' }} />
                                        <MaskOutline
                                            mask={mask} geometry={geometry}
                                            fill="transparent" stroke="transparent" strokeWidth={px2(12)}
                                            className="cursor-move"
                                            style={{ pointerEvents: 'all' }}
                                            onMouseDown={(e) => handleGizmoDrag(e, 'move')}
                                            onDoubleClick={enterMaskMode}
                                        />
                                    </g>
                                );
                            });

                            const maskBoxes = (gizmoTrack.masks || []).map(mask => getMaskBox(mask, getMaskGeometry(mask, gizmoTransform))).filter(Boolean);
                            if (maskBoxes.length > 0) {
                                const boxLeft = Math.min(...maskBoxes.map(b => b.left));
                                const boxRight = Math.max(...maskBoxes.map(b => b.right));
                                const boxTop = Math.min(...maskBoxes.map(b => b.top));
                                const boxBottom = Math.max(...maskBoxes.map(b => b.bottom));
                                const boxMidX = (boxLeft + boxRight) / 2;
                                const boxMidY = (boxTop + boxBottom) / 2;
                                const layerHandles = [[boxLeft, boxTop], [boxRight, boxTop], [boxRight, boxBottom], [boxLeft, boxBottom], [boxMidX, boxTop], [boxMidX, boxBottom], [boxLeft, boxMidY], [boxRight, boxMidY]];
                                layerHandles.forEach(([hx, hy], i) => {
                                    const scaleCursorClass = getScaleCursor(hx - boxMidX, hy - boxMidY);
                                    elementsToRender.push(
                                        <g key={`masked-layer-handle-${i}`}>
                                            {i < 4 && (
                                                <circle
                                                    cx={hx + Math.sign(hx - boxMidX || 1) * px2(15)} cy={hy + Math.sign(hy - boxMidY || 1) * px2(15)} r={px2(20)}
                                                    fill="transparent"
                                                    className="cursor-rotate-custom"
                                                    style={{ pointerEvents: 'all' }}
                                                    onMouseDown={(e) => handleGizmoDrag(e, 'rotate', 'cursor-rotate-custom')}
                                                />
                                            )}
                                            <rect
                                                x={hx - px2(5)} y={hy - px2(5)} width={px2(10)} height={px2(10)} rx={px2(2)}
                                                fill="#FFF" stroke={pColor} strokeWidth={px2(1.5)}
                                                className={scaleCursorClass}
                                                style={{ pointerEvents: 'all', filter: 'drop-shadow(0px 1px 3px rgba(0,0,0,0.5))' }}
                                                onMouseDown={(e) => handleGizmoDrag(e, 'scale', scaleCursorClass, null, i, { x: hx, y: hy })}
                                            />
                                        </g>
                                    );
                                });
                            }
                        }
                        if (clip && clip.isShape && !activeMask) renderShapes(clip.paths, false);

                        return <g transform={`scale(${scX},${scY}) translate(${-anchorX},${-anchorY})`}>{elementsToRender}</g>;
                    })()}

                    <circle cx={0} cy={0} r={hs * 0.5} fill="none" stroke={pColor} strokeWidth={strokeW * 1.5} className="cursor-move" style={{ filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.5))', pointerEvents: layerHasMasks ? 'none' : 'all' }} onMouseDown={(e) => handleGizmoDrag(e, 'move')} />
                    <circle cx={0} cy={0} r={hs * 0.2} fill={pColor} className="cursor-move" style={{ pointerEvents: layerHasMasks ? 'none' : 'all' }} onMouseDown={(e) => handleGizmoDrag(e, 'move')} />
                  </g>
                </svg>
              )
            })()}

            {drawingPreview && (() => {
               const { type, startX, startY, currentX, currentY, isShift, isAlt } = drawingPreview;
               let width = Math.abs(currentX - startX);
               let height = Math.abs(currentY - startY);
               let x = Math.min(currentX, startX) + width / 2;
               let y = Math.min(currentY, startY) + height / 2;

               if (type === 'rect' || type === 'ellipse') {
                   if (isAlt) {
                       width = Math.abs(currentX - startX) * 2;
                       height = Math.abs(currentY - startY) * 2;
                       if (isShift) {
                           const size = Math.max(width, height);
                           width = size;
                           height = size;
                       }
                       x = startX;
                       y = startY;
                   } else {
                       if (isShift) {
                           const size = Math.max(width, height);
                           const signX = currentX >= startX ? 1 : -1;
                           const signY = currentY >= startY ? 1 : -1;
                           width = size;
                           height = size;
                           x = startX + (signX * size) / 2;
                           y = startY + (signY * size) / 2;
                       }
                   }
               }
               
               const strokeW = 1.5 / viewZoom;
               return (
                   <svg
                      className="absolute inset-0 overflow-visible pointer-events-none"
                      width={compW}
                      height={compH}
                      style={{ position: 'absolute', top: 0, left: 0, zIndex: 50 }}
                   >
                     {type === 'rect' && (
                         <rect x={x - width/2} y={y - height/2} width={width} height={height} fill="rgba(255,171,64,0.3)" stroke="#ffab40" strokeWidth={strokeW} />
                     )}
                     {type === 'ellipse' && (
                         <ellipse cx={x} cy={y} rx={width/2} ry={height/2} fill="rgba(255,171,64,0.3)" stroke="#ffab40" strokeWidth={strokeW} />
                     )}
                      {type === 'path' && drawingPreview.rawPoints && drawingPreview.rawPoints.length > 0 && (
                         <g>
                             <path 
                                 d={`M ${drawingPreview.rawPoints.map(p => `${p.x},${p.y}`).join(' L ')}`} 
                                 fill="rgba(255,171,64,0.3)" 
                                 stroke="#ffab40" 
                                 strokeWidth={strokeW} 
                             />
                             {drawingPreview.mousePos && (
                                 <line
                                     x1={drawingPreview.rawPoints[drawingPreview.rawPoints.length - 1].x}
                                     y1={drawingPreview.rawPoints[drawingPreview.rawPoints.length - 1].y}
                                     x2={drawingPreview.mousePos.x}
                                     y2={drawingPreview.mousePos.y}
                                     stroke="#ffab40"
                                     strokeWidth={strokeW}
                                     strokeDasharray={`${4 / viewZoom} ${4 / viewZoom}`}
                                 />
                             )}
                             {drawingPreview.rawPoints.map((pt, i) => (
                                 <circle key={i} cx={pt.x} cy={pt.y} r={3 / viewZoom} fill="#ffffff" stroke="#ffab40" strokeWidth={1 / viewZoom} />
                             ))}
                         </g>
                      )}
                   </svg>
               )
            })()}
          </div>
        )}
      </div>
    </div>
  )
}