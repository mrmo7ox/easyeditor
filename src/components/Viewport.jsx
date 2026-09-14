import React, { useEffect, useRef, useState, useCallback } from 'react'
import useStore from '../store/useStore'
import { getInterpolatedTransform } from '../utils/interpolation'
import { getAllEffects } from '../text-effects'
import RenderEngine from '../engine/RenderEngine'
import { getTextMetrics } from '../utils/textMetrics'

const HANDLE_SIZE = 8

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
    } catch (e) {}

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

  const effectiveScale = Math.max(1, viewZoom)
  const targetCanvasW = Math.round(compW * effectiveScale * dpr)
  const targetCanvasH = Math.round(compH * effectiveScale * dpr)

  // Shape/Mask drawing preview state
  const [drawingPreview, setDrawingPreview] = useState(null) // { type, startX, startY, currentX, currentY, path: [] }
  const drawingPreviewRef = useRef(drawingPreview)
  useEffect(() => {
    drawingPreviewRef.current = drawingPreview
  }, [drawingPreview])

  const fitToScreen = useCallback(() => {
    if (!containerRef.current || !activeComp) return
    const { clientWidth: cw, clientHeight: ch } = containerRef.current
    if (cw < 100 || ch < 100) return
    const compW = activeComp.width || 1920
    const compH = activeComp.height || 1080
    const fitZoom = Math.max(0.05, Math.min((cw - 32) / compW, (ch - 32) / compH))
    if (fitZoom > 0) {
      setViewZoom(fitZoom)
      setViewPan({ x: 0, y: 0 })
    }
  }, [activeComp])

  useEffect(() => {
    fitToScreen()
    if (!containerRef.current) return
    const ro = new ResizeObserver(() => fitToScreen())
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [activeComp?.id, fitToScreen])

  useEffect(() => {
    const handleZoom = (e) => {
      setViewZoom(z => Math.max(0.05, Math.min(8, z * (e.detail?.delta || 1.1))))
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
    setViewZoom(z => Math.max(0.05, Math.min(8, z * delta)))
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
              const trackId = store.selectedTrack;
              const activeCompState = store.assets.find(a => a.id === store.activeCompositionId);
              const track = activeCompState?.tracks?.find(t => t.id === trackId);
              
              const toolMode = store.toolMode || 'auto';
              const isMask = track && (toolMode === 'mask' || (toolMode === 'auto' && track) || (toolMode !== 'shape' && track));
              const shape = { id: (isMask ? 'mask_' : 'shape_') + Date.now() + Math.random().toString(36).slice(2, 5), color: isMask ? getRandomMaskColor() : undefined, type: 'path', points: prev.points, closed: e.key === 'Enter' };
              
              if (isMask && track) {
                  store.updateActiveComposition(c => ({
                      ...c,
                      tracks: c.tracks.map(t => {
                          if (t.id === trackId) {
                              const transform = { ...(t.transform || {}) };
                              transform[`mask_${shape.id}_x`] = { value: 0, keyframes: [] };
                              transform[`mask_${shape.id}_y`] = { value: 0, keyframes: [] };
                              transform[`mask_${shape.id}_width`] = { value: 200, keyframes: [] };
                              transform[`mask_${shape.id}_height`] = { value: 200, keyframes: [] };
                              transform[`mask_${shape.id}_expansion`] = { value: 100, keyframes: [] };
                              return { ...t, transform, masks: [...(t.masks || []), shape] };
                          }
                          return t;
                      })
                  }));
              } else if (track && track.type === 'shape' && toolMode === 'shape') {
                  const currentTime = store.currentTime;
                  store.updateActiveComposition(c => ({
                      ...c,
                      tracks: c.tracks.map(t => {
                          if (t.id === track.id) {
                              const clip = t.clips?.find(cl => currentTime >= cl.start && currentTime <= cl.start + cl.duration) || t.clips[0];
                              if (clip) {
                                  const newClip = { ...clip, paths: [...(clip.paths || []), shape] };
                                  return { ...t, clips: t.clips.map(cl => cl.id === clip.id ? newClip : cl) };
                              }
                          }
                          return t;
                      })
                  }));
              } else {
                  store.addSpecialLayer('shape', { paths: [shape], fill: store.accentColor || '#ffab40', stroke: null });
              }
              setTimeout(() => store.setActiveTool('selection'), 10);
         } else if (prev) {
             setDrawingPreview(null);
         }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!drawingPreview || drawingPreview.type !== 'path') return;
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
  }, [drawingPreview?.type, viewPan, viewZoom, compW, compH]);

  const handleCanvasClick = useCallback((e) => {
    if (!activeComp || !containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();

    const compW = activeComp.width || 1920;
    const compH = activeComp.height || 1080;

    const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
    const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;

    const cx = compW / 2 + (e.clientX - canvasCenterX) / viewZoom;
    const cy = compH / 2 + (e.clientY - canvasCenterY) / viewZoom;

    let clickedTrackId = null;
    let clickedClipId = null;

    const hasSoloTrack = activeComp.tracks.some(t => t.solo === true);

    for (let i = 0; i < activeComp.tracks.length; i++) {
      const track = activeComp.tracks[i];
      const isEffectiveVisible = track.visible !== false && (!hasSoloTrack || track.solo === true);
      if (!isEffectiveVisible || track.locked) continue;

      const clip = track.clips?.find(c => currentTime >= c.start && currentTime <= c.start + c.duration);
      if (track.clips && track.clips.length > 0 && !clip) continue;

      const asset = clip ? assets.find(a => a.id === clip.assetId) : null;

      const transform = getInterpolatedTransform(track.transform, currentTime);
      const x = transform.position?.[0] ?? compW / 2;
      const y = transform.position?.[1] ?? compH / 2;
      let sc = transform.scale ?? [100, 100];
      if (typeof sc === 'number') sc = [sc, sc];
      const scaleX = sc[0] / 100;
      const scaleY = sc[1] / 100;
      const rotation = ((transform.rotation ?? 0) * Math.PI) / 180;

      const dx = cx - x;
      const dy = cy - y;
      const cos = Math.cos(-rotation);
      const sin = Math.sin(-rotation);
      const localX = (dx * cos - dy * sin) / (scaleX || 1);
      const localY = (dx * sin + dy * cos) / (scaleY || 1);

      let w = 400;
      let h = 300;

      if (track.type === 'text') {
        const { width: textW, height: textH } = getTextMetrics(track.textOptions, transform);
        w = textW;
        h = textH;
        const align = track.textOptions?.align || track.textOptions?.textAlign || 'center';
        let textCX = 0;
        if (align === 'left') textCX = textW / 2;
        else if (align === 'right') textCX = -textW / 2;
        if (localX >= textCX - w / 2 && localX <= textCX + w / 2 && localY >= -h / 2 && localY <= h / 2) {
          clickedTrackId = track.id;
          clickedClipId = clip?.id || null;
          break;
        }
        continue;
      } else if (asset) {
        w = asset.width || (asset.type === 'composition' ? compW : 400);
        h = asset.height || (asset.type === 'composition' ? compH : 300);
        const mediaEl = window.__mediaElements?.get(asset.id);
        if (mediaEl) {
          w = mediaEl.naturalWidth || mediaEl.videoWidth || w;
          h = mediaEl.naturalHeight || mediaEl.videoHeight || h;
        }
      } else if (track.type === 'shape' || clip?.isShape) {
        const paths = clip?.paths || [];
        if (paths.length > 0) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            paths.forEach(p => {
                if (p.type === 'rect') {
                    const hw = (p.width || 0) / 2;
                    const hh = (p.height || 0) / 2;
                    minX = Math.min(minX, p.x - hw); maxX = Math.max(maxX, p.x + hw);
                    minY = Math.min(minY, p.y - hh); maxY = Math.max(maxY, p.y + hh);
                } else if (p.type === 'ellipse') {
                    const rx = p.rx || 0; const ry = p.ry || 0;
                    minX = Math.min(minX, p.x - rx); maxX = Math.max(maxX, p.x + rx);
                    minY = Math.min(minY, p.y - ry); maxY = Math.max(maxY, p.y + ry);
                } else if (p.type === 'path' && p.points) {
                    p.points.forEach(pt => {
                        minX = Math.min(minX, pt.x); maxX = Math.max(maxX, pt.x);
                        minY = Math.min(minY, pt.y); maxY = Math.max(maxY, pt.y);
                    });
                }
            });
            if (minX !== Infinity) {
                if (localX >= minX - 10 && localX <= maxX + 10 && localY >= minY - 10 && localY <= maxY + 10) {
                    clickedTrackId = track.id;
                    clickedClipId = clip?.id || null;
                    break;
                }
                continue;
            }
        }
      } else if (track.type === 'null' || track.type === 'adjustment' || track.type === 'camera') {
        w = 100;
        h = 100;
      } else {
        w = track.width || 400;
        h = track.height || 300;
      }

      if (localX >= -w / 2 && localX <= w / 2 && localY >= -h / 2 && localY <= h / 2) {
        clickedTrackId = track.id;
        clickedClipId = clip?.id || null;
        break;
      }
    }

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

    useStore.getState().setSelectedTrack(clickedTrackId);
    if (clickedTrackId) {
      if (clickedClipId) {
        useStore.getState().setSelectedClip({ trackId: clickedTrackId, clipId: clickedClipId });
      }
    } else {
      useStore.getState().setSelectedClip(null);
    }
    return clickedTrackId;
  }, [activeComp, currentTime, viewZoom, viewPan, assets]);


  const handleDoubleClick = useCallback((e) => {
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

          let duration = asset.duration || 5;
          if (asset.type === 'composition' && asset.workArea) duration = asset.workArea[1] - asset.workArea[0];
          else if (asset.type === 'image') duration = 5;

          const r = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
          const g = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
          const b = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');

          const newTrack = {
            id: 't' + Date.now(),
            name: asset.name,
            type: asset.type,
            color: `#${r}${g}${b}`,
            visible: true,
            locked: false,
            expanded: false,
            motionBlur: false,
            blendMode: 'source-over',
            masks: [],
            transform: {
              position: { value: [compX, compY], keyframes: [] },
              scale: { value: [100, 100], keyframes: [] },
              rotation: { value: 0, keyframes: [] },
              opacity: { value: 100, keyframes: [] }
            },
            clips: [{
              id: 'c' + Date.now(),
              assetId: asset.id,
              start: currentTime,
              duration: Math.max(0.1, duration),
            }]
          };
          updateActiveComposition(comp => ({ ...comp, tracks: [newTrack, ...(comp.tracks || [])] }));
        }
      }
    } catch (err) { }
  };

  useEffect(() => {
    if (!canvasRef.current) return
    const engine = new RenderEngine(canvasRef.current, () => useStore.getState())
    engine.start()
    return () => engine.stop()
  }, [activeComp?.id])

  const selectedClip = useStore(state => state.selectedClip)
  const gizmoTrack = activeComp?.tracks?.find(t => t.id === (selectedClip?.trackId || selectedTrack))
  const isGizmoTrackActive = gizmoTrack ? (!gizmoTrack.clips || gizmoTrack.clips.length === 0 || gizmoTrack.clips.some(c => currentTime >= c.start && currentTime <= c.start + c.duration)) : false
  const gizmoTransform = gizmoTrack ? getInterpolatedTransform(gizmoTrack?.transform, currentTime) : null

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
    if (!track) return;
    
    // Convert current mouse position to local coordinates using the unprojectCoordinates helper logic
    const getLocalCoords = (clientX, clientY) => {
        const transform = getInterpolatedTransform(track.transform, currentTime);
        const px = transform.position?.[0] ?? compW / 2;
        const py = transform.position?.[1] ?? compH / 2;
        let sc = transform.scale ?? [100, 100];
        if (typeof sc === 'number') sc = [sc, sc];
        const scaleX = sc[0] / 100;
        const scaleY = sc[1] / 100;
        const rotation = ((transform.rotation ?? 0) * Math.PI) / 180;

        const dx = clientX - px;
        const dy = clientY - py;
        const cos = Math.cos(-rotation);
        const sin = Math.sin(-rotation);
        const localX = (dx * cos - dy * sin) / (scaleX || 1);
        const localY = (dx * sin + dy * cos) / (scaleY || 1);
        return { x: localX, y: localY };
    };

    const rect = containerRef.current.getBoundingClientRect();
    const canvasCenterX = rect.left + rect.width / 2 + viewPan.x;
    const canvasCenterY = rect.top + rect.height / 2 + viewPan.y;
    
    // Store original shape state for dragging delta
    const clip = track.clips?.find(c => currentTime >= c.start && currentTime <= c.start + c.duration);
    const shapes = isMask ? track.masks : clip?.paths;
    if (!shapes || !shapes[shapeIdx]) return;
    
    store.commitHistory('Edit Mask/Shape Point');
    
    const onMove = (ev) => {
        const cx = compW / 2 + (ev.clientX - canvasCenterX) / viewZoom;
        const cy = compH / 2 + (ev.clientY - canvasCenterY) / viewZoom;
        const localCoords = getLocalCoords(cx, cy);
        
        store.updateActiveComposition(c => ({
            ...c,
            tracks: c.tracks.map(t => {
                if (t.id === track.id) {
                    const newTrack = { ...t };

                    const updateShapeInList = (shapeList) => {
                        if (!shapeList || !shapeList[shapeIdx]) return shapeList;
                        const newList = [...shapeList];
                        const targetShape = { ...newList[shapeIdx] };

                        if (ptType === 'roundness') {
                            const halfW = (targetShape.width || 0) / 2;
                            const distFromRight = halfW - (localCoords.x - targetShape.x);
                            targetShape.roundness = Math.max(0, Math.min(halfW, distFromRight));
                        } else if (ptType === 'rect-handle') {
                            let newW = Math.max(10, Math.abs(localCoords.x - targetShape.x) * 2);
                            let newH = Math.max(10, Math.abs(localCoords.y - targetShape.y) * 2);
                            if (ev.shiftKey) {
                                const size = Math.max(newW, newH);
                                newW = size;
                                newH = size;
                            }
                            targetShape.width = newW;
                            targetShape.height = newH;
                        } else if (ptType === 'ellipse-handle') {
                            let newRx = Math.max(5, Math.abs(localCoords.x - targetShape.x));
                            let newRy = Math.max(5, Math.abs(localCoords.y - targetShape.y));
                            if (ev.shiftKey) {
                                const size = Math.max(newRx, newRy);
                                newRx = size;
                                newRy = size;
                            }
                            targetShape.rx = newRx;
                            targetShape.ry = newRy;
                        } else if (ptType === 'handleIn' && targetShape.points && targetShape.points[ptIdx]) {
                            const newPts = [...targetShape.points];
                            const curPt = newPts[ptIdx];
                            let handleCoords = localCoords;
                            if (ev.shiftKey) {
                                handleCoords = snapToStraightAngle(curPt.x, curPt.y, localCoords.x, localCoords.y);
                            }
                            newPts[ptIdx] = {
                                ...curPt,
                                handleIn: { x: handleCoords.x - curPt.x, y: handleCoords.y - curPt.y }
                            };
                            targetShape.points = newPts;
                        } else if (ptType === 'handleOut' && targetShape.points && targetShape.points[ptIdx]) {
                            const newPts = [...targetShape.points];
                            const curPt = newPts[ptIdx];
                            let handleCoords = localCoords;
                            if (ev.shiftKey) {
                                handleCoords = snapToStraightAngle(curPt.x, curPt.y, localCoords.x, localCoords.y);
                            }
                            newPts[ptIdx] = {
                                ...curPt,
                                handleOut: { x: handleCoords.x - curPt.x, y: handleCoords.y - curPt.y }
                            };
                            targetShape.points = newPts;
                        } else if (targetShape.points && Array.isArray(targetShape.points) && targetShape.points[ptIdx]) {
                            const newPts = [...targetShape.points];
                            const oldPt = newPts[ptIdx];
                            const origPt = shapes[shapeIdx]?.points?.[ptIdx] || oldPt;
                            let ptCoords = localCoords;
                            if (ev.shiftKey) {
                                ptCoords = snapToStraightAngle(origPt.x, origPt.y, localCoords.x, localCoords.y);
                            }
                            newPts[ptIdx] = { ...oldPt, x: ptCoords.x, y: ptCoords.y };
                            targetShape.points = newPts;
                        }

                        newList[shapeIdx] = targetShape;
                        return newList;
                    };

                    if (isMask && t.masks) {
                        newTrack.masks = updateShapeInList(t.masks);
                    } else if (clip) {
                        const newClip = { ...clip, paths: updateShapeInList(clip.paths || []) };
                        newTrack.clips = t.clips.map(c => c.id === clip.id ? newClip : c);
                    }
                    return newTrack;
                }
                return t;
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

  const handleGizmoDrag = useCallback((e, mode, cursorClass = null, trackOverride = null, handleIndex = -1) => {
    e.stopPropagation()
    e.preventDefault()
    
    const trackToUse = trackOverride || gizmoTrack;
    if (!trackToUse) return

    commitHistory('Transform Layer');
    const startX = e.clientX
    const startY = e.clientY
    const startTransform = getInterpolatedTransform(trackToUse.transform, currentTime)
    const startPos = [...(startTransform.position || [compW / 2, compH / 2])]
    let startScale = startTransform.scale ?? [100, 100];
    if (typeof startScale === 'number') startScale = [startScale, startScale];
    
    const startRot = startTransform.rotation ?? 0

    const containerRect = containerRef.current?.getBoundingClientRect()
    const canvasLeft = containerRect ? containerRect.left + containerRect.width / 2 - (compW * viewZoom) / 2 + viewPan.x : 0
    const canvasTop = containerRect ? containerRect.top + containerRect.height / 2 - (compH * viewZoom) / 2 + viewPan.y : 0
    const screenCX = canvasLeft + startPos[0] * viewZoom
    const screenCY = canvasTop + startPos[1] * viewZoom

    const initialAngle = Math.atan2(startY - screenCY, startX - screenCX)
    const initialDist = Math.hypot(startX - screenCX, startY - screenCY)

    const onMove = (evt) => {
      let rawDx = evt.clientX - startX;
      let rawDy = evt.clientY - startY;

      // ORTHOGONAL SNAPPING: Shift key logic for locking movement axis
      if (evt.shiftKey && mode === 'move') {
        if (Math.abs(rawDx) > Math.abs(rawDy)) {
          rawDy = 0;
        } else {
          rawDx = 0;
        }
      }

      const dx = rawDx / viewZoom;
      const dy = rawDy / viewZoom;

      updateActiveComposition(comp => ({
        ...comp,
        tracks: comp.tracks.map(t => {
          if (t.id !== trackToUse.id) return t
          const newTransform = { ...t.transform }

          const setPropValue = (key, val) => {
            const oldProp = newTransform[key];
            const newProp = typeof oldProp === 'number' || Array.isArray(oldProp) ? { value: oldProp, keyframes: [] } : { ...oldProp };
            newProp.keyframes = newProp.keyframes || [];

            const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - currentTime) < 0.01);

            if (existingIdx >= 0) {
              const newKfs = [...newProp.keyframes];
              newKfs[existingIdx] = { ...newKfs[existingIdx], value: val };
              newProp.keyframes = newKfs;
            } else if (newProp.keyframes.length > 0) {
              const newKf = { id: 'k' + Date.now() + Math.random(), time: currentTime, value: val, easing: 'linear' };
              newProp.keyframes = [...newProp.keyframes, newKf].sort((a, b) => a.time - b.time);
            } else {
              newProp.value = val;
            }
            newTransform[key] = newProp;
          };

          if (mode === 'move') {
            setPropValue('position', [startPos[0] + dx, startPos[1] + dy]);
          } else if (mode === 'scale') {
            const angleRad = -startRot * Math.PI / 180;
            const localDx = dx * Math.cos(angleRad) - dy * Math.sin(angleRad);
            const localDy = dx * Math.sin(angleRad) + dy * Math.cos(angleRad);
            
            const gw = Math.max(1, gizmoW);
            const gh = Math.max(1, gizmoH);
            
            let scaleDeltaX = 0;
            let scaleDeltaY = 0;

            if (handleIndex === 0 || handleIndex === 3 || handleIndex === 6) scaleDeltaX = -localDx * 200 / gw;
            if (handleIndex === 1 || handleIndex === 2 || handleIndex === 7) scaleDeltaX = localDx * 200 / gw;
            
            if (handleIndex === 0 || handleIndex === 1 || handleIndex === 4) scaleDeltaY = -localDy * 200 / gh;
            if (handleIndex === 2 || handleIndex === 3 || handleIndex === 5) scaleDeltaY = localDy * 200 / gh;

            scaleDeltaX *= Math.sign(startScale[0] || 1);
            scaleDeltaY *= Math.sign(startScale[1] || 1);

            let newScaleX = startScale[0] + scaleDeltaX;
            let newScaleY = startScale[1] + scaleDeltaY;

            if (evt.shiftKey) {
                // Constrain proportions: use the axis with the largest relative change
                const ratioX = newScaleX / (startScale[0] || 1);
                const ratioY = newScaleY / (startScale[1] || 1);
                // If it's a corner handle, apply the dominant ratio
                if (handleIndex < 4) {
                    const dominantRatio = Math.abs(ratioX - 1) > Math.abs(ratioY - 1) ? ratioX : ratioY;
                    newScaleX = startScale[0] * dominantRatio;
                    newScaleY = startScale[1] * dominantRatio;
                }
            }

            const clampScale = (v) => Math.abs(v) < 0.1 ? Math.sign(v || 1) * 0.1 : v;
            setPropValue('scale', [clampScale(newScaleX), clampScale(newScaleY)]);
          } else if (mode === 'rotate') {
            const currentAngle = Math.atan2(evt.clientY - screenCY, evt.clientX - screenCX);
            const deltaAngle = (currentAngle - initialAngle) * (180 / Math.PI);
            let finalAngle = startRot + deltaAngle;

            if (evt.shiftKey) {
              finalAngle = Math.round(finalAngle / 45) * 45;
            }

            setPropValue('rotation', finalAngle);
          }
          return { ...t, transform: newTransform }
        })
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

    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
  }, [gizmoTrack, activeComp, currentTime, viewZoom, viewPan, updateActiveComposition, commitHistory, compW, compH])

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
    } else if (e.button === 0) {
        
      const unprojectCoordinates = (clientX, clientY, trackId) => {
          if (!trackId) return { x: clientX - compW / 2, y: clientY - compH / 2 };
          const track = activeComp?.tracks?.find(t => t.id === trackId);
          if (!track) return { x: clientX - compW / 2, y: clientY - compH / 2 };
          
          const transform = getInterpolatedTransform(track.transform, currentTime);
          const px = transform.position?.[0] ?? compW / 2;
          const py = transform.position?.[1] ?? compH / 2;
          let sc = transform.scale ?? [100, 100];
          if (typeof sc === 'number') sc = [sc, sc];
          const scaleX = sc[0] / 100;
          const scaleY = sc[1] / 100;
          const rotation = ((transform.rotation ?? 0) * Math.PI) / 180;

          const dx = clientX - px;
          const dy = clientY - py;
          const cos = Math.cos(-rotation);
          const sin = Math.sin(-rotation);
          const localX = (dx * cos - dy * sin) / (scaleX || 1);
          const localY = (dx * sin + dy * cos) / (scaleY || 1);
          return { x: localX, y: localY };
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

              if (prev) {
                  const mCx = compW / 2 + (ev.clientX - canvasCenterX) / viewZoom;
                  const mCy = compH / 2 + (ev.clientY - canvasCenterY) / viewZoom;
                  
                  const store = useStore.getState();
                  const trackId = store.selectedTrack;
                  const track = activeComp?.tracks?.find(t => t.id === trackId);
                  
                  const toolMode = store.toolMode || 'auto';
                  const isMask = track && (toolMode === 'mask' || (toolMode === 'auto' && track) || (toolMode !== 'shape' && track));
                  const targetTrackId = isMask ? trackId : (track && track.type === 'shape' ? trackId : null);
                  
                  const startLocal = unprojectCoordinates(prev.startX, prev.startY, targetTrackId);
                  const currentLocal = unprojectCoordinates(mCx, mCy, targetTrackId);
                  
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
                  
                  if (width > 5 && height > 5) {
                      const shape = {
                          id: (isMask ? 'mask_' : 'shape_') + Date.now() + Math.random().toString(36).slice(2, 5),
                          color: isMask ? getRandomMaskColor() : undefined,
                          type: prev.type, x, y,
                          width: prev.type === 'rect' ? width : undefined,
                          height: prev.type === 'rect' ? height : undefined,
                          rx: prev.type === 'ellipse' ? width / 2 : undefined,
                          ry: prev.type === 'ellipse' ? height / 2 : undefined,
                          roundness: 0
                      };
                      
                      if (isMask && track) {
                          store.updateActiveComposition(c => ({
                              ...c,
                              tracks: c.tracks.map(t => {
                                  if (t.id === track.id) {
                                      const transform = { ...(t.transform || {}) };
                                      transform[`mask_${shape.id}_x`] = { value: shape.x || 0, keyframes: [] };
                                      transform[`mask_${shape.id}_y`] = { value: shape.y || 0, keyframes: [] };
                                      transform[`mask_${shape.id}_width`] = { value: shape.width || (shape.rx ? shape.rx * 2 : 200), keyframes: [] };
                                      transform[`mask_${shape.id}_height`] = { value: shape.height || (shape.ry ? shape.ry * 2 : 200), keyframes: [] };
                                      transform[`mask_${shape.id}_expansion`] = { value: 100, keyframes: [] };
                                      return { ...t, transform, masks: [...(t.masks || []), shape] };
                                  }
                                  return t;
                              })
                          }));
                      } else if (track && track.type === 'shape' && toolMode === 'shape') {
                          store.updateActiveComposition(c => ({
                              ...c,
                              tracks: c.tracks.map(t => {
                                  if (t.id === track.id) {
                                      const clip = t.clips?.find(cl => currentTime >= cl.start && currentTime <= cl.start + cl.duration) || t.clips[0];
                                      if (clip) {
                                          const newClip = { ...clip, paths: [...(clip.paths || []), shape] };
                                          return { ...t, clips: t.clips.map(cl => cl.id === clip.id ? newClip : cl) };
                                      }
                                  }
                                  return t;
                              })
                          }));
                      } else {
                          store.addSpecialLayer('shape', { paths: [shape], fill: store.accentColor || '#ffab40', stroke: null });
                      }
                  }
              }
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

          const store = useStore.getState();
          const trackId = store.selectedTrack;
          const track = activeComp?.tracks?.find(t => t.id === trackId);

          const toolMode = store.toolMode || 'auto';
          const isMask = track && (toolMode === 'mask' || (toolMode === 'auto' && track) || (toolMode !== 'shape' && track));
          const targetTrackId = isMask ? trackId : (track && track.type === 'shape' ? trackId : null);
          const localCoords = unprojectCoordinates(cx, cy, targetTrackId);

          if (prev && prev.type === 'path') {
              const dist = Math.hypot(cx - prev.rawPoints[0].x, cy - prev.rawPoints[0].y);
              if (prev.points.length > 2 && dist < 10 / viewZoom) {
                  // Close and commit path
                  setDrawingPreview(null);
                  const shape = { id: (isMask ? 'mask_' : 'shape_') + Date.now() + Math.random().toString(36).slice(2, 5), color: isMask ? getRandomMaskColor() : undefined, type: 'path', points: prev.points, closed: true };
                  
                  if (isMask && track) {
                      store.updateActiveComposition(c => ({
                          ...c,
                          tracks: c.tracks.map(t => {
                              if (t.id === trackId) {
                                  const transform = { ...(t.transform || {}) };
                                  transform[`mask_${shape.id}_x`] = { value: 0, keyframes: [] };
                                  transform[`mask_${shape.id}_y`] = { value: 0, keyframes: [] };
                                  transform[`mask_${shape.id}_width`] = { value: 200, keyframes: [] };
                                  transform[`mask_${shape.id}_height`] = { value: 200, keyframes: [] };
                                  transform[`mask_${shape.id}_expansion`] = { value: 100, keyframes: [] };
                                  return { ...t, transform, masks: [...(t.masks || []), shape] };
                              }
                              return t;
                          })
                      }));
                  } else if (track && track.type === 'shape' && toolMode === 'shape') {
                      store.updateActiveComposition(c => ({
                          ...c,
                          tracks: c.tracks.map(t => {
                              if (t.id === track.id) {
                                  const clip = t.clips?.find(cl => currentTime >= cl.start && currentTime <= cl.start + cl.duration) || t.clips[0];
                                  if (clip) {
                                      const newClip = { ...clip, paths: [...(clip.paths || []), shape] };
                                      return { ...t, clips: t.clips.map(cl => cl.id === clip.id ? newClip : cl) };
                                  }
                              }
                              return t;
                          })
                      }));
                  } else {
                      store.addSpecialLayer('shape', { paths: [shape], fill: store.accentColor || '#ffab40', stroke: null });
                  }
                  setTimeout(() => store.setActiveTool('selection'), 10);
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
              let mCx = compW / 2 + (ev.clientX - canvasCenterX) / viewZoom;
              let mCy = compH / 2 + (ev.clientY - canvasCenterY) / viewZoom;
              
              setDrawingPreview(prev => {
                  if (!prev || !prev.points || currentPtIndex < 0 || currentPtIndex >= prev.points.length) return prev;
                  const pts = [...prev.points];
                  const pt = pts[currentPtIndex];
                  const ptRaw = prev.rawPoints?.[currentPtIndex] || currentPointRaw;

                  let curLocal;
                  if (ev.shiftKey && ptRaw) {
                      const snapped = snapToStraightAngle(ptRaw.x, ptRaw.y, mCx, mCy);
                      curLocal = unprojectCoordinates(snapped.x, snapped.y, targetTrackId);
                  } else {
                      curLocal = unprojectCoordinates(mCx, mCy, targetTrackId);
                  }

                  const handleOut = { x: curLocal.x - pt.x, y: curLocal.y - pt.y };
                  const handleIn = { x: -(curLocal.x - pt.x), y: -(curLocal.y - pt.y) };
                  pts[currentPtIndex] = { ...pt, handleOut, handleIn };
                  return { ...prev, points: pts };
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

      const clickedTrackId = handleCanvasClick(e)
      if (clickedTrackId) {
          // Temporarily set the track as the gizmoTrack for dragging if it just got selected
          const trackToDrag = activeComp.tracks.find(t => t.id === clickedTrackId);
          handleGizmoDrag(e, 'move', null, trackToDrag);
      }
    }
  }, [viewPan, handleCanvasClick, editingTextTrackId, handleGizmoDrag, activeComp, compW, compH, viewZoom])

  const zoomPct = Math.round(viewZoom * 100)

  return (
    <div className="flex flex-col w-full h-full min-w-0 min-h-0 overflow-hidden">
      <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 gap-2 shrink-0 z-10">
        <button
          onClick={fitToScreen}
          className="text-[10px] px-2 py-0.5 border border-ae-border rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
          title="Fit to Screen (double-click canvas)"
        >Fit</button>
        <div className="flex items-center gap-1">
          <button onClick={() => setViewZoom(z => Math.max(0.05, z / 1.25))} className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover text-sm font-bold">-</button>
          <span className="text-[10px] font-mono text-ae-muted w-10 text-center tabular-nums">{zoomPct}%</span>
          <button onClick={() => setViewZoom(z => Math.min(8, z * 1.25))} className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover text-sm font-bold">+</button>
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
        style={{ cursor: isPanning ? 'grabbing' : (['pen', 'rect', 'ellipse'].includes(activeTool) ? 'crosshair' : (activeTool === 'text' ? 'text' : 'default')) }}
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
              const px = gizmoTransform.position?.[0] ?? compW / 2;
              const py = gizmoTransform.position?.[1] ?? compH / 2;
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

              const rotRad = (rot * Math.PI) / 180;
              const overlayPx = px + (overlayOffsetCX * Math.cos(rotRad)) * scX;
              const overlayPy = py + (overlayOffsetCX * Math.sin(rotRad)) * scY;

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
                  onMouseDown={e => e.stopPropagation()} // Prevent canvas click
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
                    minWidth: `${gizmoW + 20}px`, // padding so cursor fits comfortably
                    minHeight: `${gizmoH + 20}px`,
                    overflow: 'visible',
                    whiteSpace: 'pre',
                    padding: 0,
                    margin: 0
                  }}
                />
              )
            })()}

            {showGizmo && gizmoTransform && isGizmoTrackActive && !editingTextTrackId && (() => {
              const px = gizmoTransform.position?.[0] ?? compW / 2
              const py = gizmoTransform.position?.[1] ?? compH / 2
              
              let sc = gizmoTransform.scale ?? [100, 100];
              if (typeof sc === 'number') sc = [sc, sc];
              const scX = sc[0] / 100;
              const scY = sc[1] / 100;

              const rot = gizmoTransform.rotation ?? 0
              const cxOff = gizmoCX * scX
              const cyOff = gizmoCY * scY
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

              return (
                <svg
                  className="absolute inset-0 overflow-visible pointer-events-none"
                  width={compW}
                  height={compH}
                  style={{ position: 'absolute', top: 0, left: 0 }}
                >
                  <g transform={`translate(${px},${py}) rotate(${rot})`} style={{ pointerEvents: 'auto' }}>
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
                            onMouseDown={(e) => handleGizmoDrag(e, 'scale', scaleCursorClass, null, i)}
                          />
                        </g>
                      )
                    })}
                    
                    {/* Shape / Mask Vertices */}
                    {(() => {
                        const clip = gizmoTrack.clips?.find(c => currentTime >= c.start && currentTime <= c.start + c.duration);
                        const elementsToRender = [];
                        
                        const renderShapes = (shapes, isMask) => {
                            if (!shapes) return;
                            shapes.forEach((shape, shapeIdx) => {
                                const mColor = shape.color || (isMask ? '#ffab40' : pColor);
                                if (shape.type === 'path' && shape.points) {
                                    shape.points.forEach((pt, ptIdx) => {
                                        elementsToRender.push(
                                            <g key={`shape-${isMask ? 'mask' : 'shape'}-${shapeIdx}-${ptIdx}`}>
                                                {/* Handle In Control Line & Circle */}
                                                {pt.handleIn && (
                                                    <g>
                                                        <line 
                                                            x1={pt.x} y1={pt.y} 
                                                            x2={pt.x + pt.handleIn.x} y2={pt.y + pt.handleIn.y} 
                                                            stroke={mColor} strokeWidth={1/viewZoom} 
                                                        />
                                                        <circle 
                                                            cx={pt.x + pt.handleIn.x} cy={pt.y + pt.handleIn.y} r={3/viewZoom} 
                                                            fill={mColor} stroke="#ffffff" strokeWidth={1/viewZoom}
                                                            className="cursor-pointer"
                                                            style={{ pointerEvents: 'all' }}
                                                            onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, ptIdx, 'handleIn')}
                                                        />
                                                    </g>
                                                )}

                                                {/* Handle Out Control Line & Circle */}
                                                {pt.handleOut && (
                                                    <g>
                                                        <line 
                                                            x1={pt.x} y1={pt.y} 
                                                            x2={pt.x + pt.handleOut.x} y2={pt.y + pt.handleOut.y} 
                                                            stroke={mColor} strokeWidth={1/viewZoom} 
                                                        />
                                                        <circle 
                                                            cx={pt.x + pt.handleOut.x} cy={pt.y + pt.handleOut.y} r={3/viewZoom} 
                                                            fill={mColor} stroke="#ffffff" strokeWidth={1/viewZoom}
                                                            className="cursor-pointer"
                                                            style={{ pointerEvents: 'all' }}
                                                            onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, ptIdx, 'handleOut')}
                                                        />
                                                    </g>
                                                )}

                                                {/* Main Vertex Square */}
                                                <rect 
                                                    x={pt.x - 3/viewZoom} y={pt.y - 3/viewZoom} width={6/viewZoom} height={6/viewZoom} 
                                                    fill="white" stroke={mColor} strokeWidth={1/viewZoom}
                                                    className="cursor-move"
                                                    style={{ pointerEvents: 'all' }}
                                                    onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, ptIdx)}
                                                />
                                            </g>
                                        );
                                    });
                                } else if (shape.type === 'rect') {
                                    // Render corner handles for rectangle resizing
                                    const hw = (shape.width || 0) / 2;
                                    const hh = (shape.height || 0) / 2;
                                    const corners = [
                                        [shape.x - hw, shape.y - hh],
                                        [shape.x + hw, shape.y - hh],
                                        [shape.x + hw, shape.y + hh],
                                        [shape.x - hw, shape.y + hh]
                                    ];
                                    corners.forEach(([cx, cy], cIdx) => {
                                        elementsToRender.push(
                                            <rect
                                                key={`shape-${isMask ? 'mask' : 'shape'}-${shapeIdx}-corner-${cIdx}`}
                                                x={cx - 3/viewZoom} y={cy - 3/viewZoom} width={6/viewZoom} height={6/viewZoom}
                                                fill="white" stroke={mColor} strokeWidth={1/viewZoom}
                                                className="cursor-nwse-resize"
                                                style={{ pointerEvents: 'all' }}
                                                onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, -1, 'rect-handle')}
                                            />
                                        );
                                    });

                                    // Render a roundness handle inside the top right corner
                                    const rx = (shape.x + hw) - (shape.roundness || 0);
                                    const ry = (shape.y - hh) + (shape.roundness || 0);
                                    elementsToRender.push(
                                        <g key={`shape-${isMask ? 'mask' : 'shape'}-${shapeIdx}-roundness`}>
                                            <circle 
                                                cx={rx} cy={ry} r={4/viewZoom} 
                                                fill="white" stroke={mColor} strokeWidth={1/viewZoom}
                                                className="cursor-nwse-resize"
                                                style={{ pointerEvents: 'all' }}
                                                onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, -1, 'roundness')}
                                            />
                                        </g>
                                    );
                                } else if (shape.type === 'ellipse') {
                                    // Render 4 radius handles for ellipse resizing
                                    const rx = shape.rx || 20;
                                    const ry = shape.ry || 20;
                                    const pts = [
                                        [shape.x + rx, shape.y],
                                        [shape.x - rx, shape.y],
                                        [shape.x, shape.y + ry],
                                        [shape.x, shape.y - ry]
                                    ];
                                    pts.forEach(([cx, cy], eIdx) => {
                                        elementsToRender.push(
                                            <rect
                                                key={`shape-${isMask ? 'mask' : 'shape'}-${shapeIdx}-ellipse-${eIdx}`}
                                                x={cx - 3/viewZoom} y={cy - 3/viewZoom} width={6/viewZoom} height={6/viewZoom}
                                                fill="white" stroke={mColor} strokeWidth={1/viewZoom}
                                                className="cursor-nwse-resize"
                                                style={{ pointerEvents: 'all' }}
                                                onMouseDown={(e) => handleVertexDrag(e, isMask, shapeIdx, -1, 'ellipse-handle')}
                                            />
                                        );
                                    });
                                }
                            });
                        };
                        
                        renderShapes(gizmoTrack.masks, true);
                        if (clip && clip.isShape) renderShapes(clip.paths, false);
                        
                        return elementsToRender;
                    })()}

                    <circle cx={cxOff} cy={cyOff} r={hs * 0.5} fill="none" stroke={pColor} strokeWidth={strokeW * 1.5} className="cursor-move" style={{ filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.5))', pointerEvents: 'all' }} onMouseDown={(e) => handleGizmoDrag(e, 'move')} />
                    <circle cx={cxOff} cy={cyOff} r={hs * 0.2} fill={pColor} className="cursor-move" style={{ pointerEvents: 'all' }} onMouseDown={(e) => handleGizmoDrag(e, 'move')} />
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