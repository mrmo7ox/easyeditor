import React, { useEffect, useRef, useState, useCallback } from 'react'
import useStore from '../store/useStore'
import { getInterpolatedTransform } from '../utils/interpolation'
import { getAllEffects } from '../text-effects'
import RenderEngine from '../engine/RenderEngine'

const HANDLE_SIZE = 8

export default function Viewport() {
  const activeCompositionId = useStore(state => state.activeCompositionId)
  const activeComp = useStore(state => state.assets.find(a => a.id === activeCompositionId))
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

    for (let i = 0; i < activeComp.tracks.length; i++) {
      const track = activeComp.tracks[i];
      if (track.visible === false || track.locked) continue;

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
        const textStr = track.textOptions?.text || 'Text';
        const fontSize = track.textOptions?.fontSize || 100;
        const lines = textStr.split('\n');
        const maxLen = Math.max(...lines.map(l => l.length), 1);
        w = Math.max(100, maxLen * fontSize * 0.65);
        h = Math.max(50, lines.length * fontSize * 1.2);
      } else if (asset) {
        w = asset.width || (asset.type === 'composition' ? compW : 400);
        h = asset.height || (asset.type === 'composition' ? compH : 300);
        const mediaEl = window.__mediaElements?.get(asset.id);
        if (mediaEl) {
          w = mediaEl.naturalWidth || mediaEl.videoWidth || w;
          h = mediaEl.naturalHeight || mediaEl.videoHeight || h;
        }
      } else if (clip?.isSolid || track.type === 'solid') {
        w = clip?.solidWidth || track.width || compW;
        h = clip?.solidHeight || track.height || compH;
      } else {
        w = track.width || compW;
        h = track.height || compH;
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
          commitHistory();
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

  const gizmoTrack = activeComp?.tracks?.find(t => t.id === selectedTrack)
  const gizmoTransform = gizmoTrack ? getInterpolatedTransform(gizmoTrack?.transform, currentTime) : null
  const compW = activeComp?.width || 1920
  const compH = activeComp?.height || 1080

  let gizmoW = 100, gizmoH = 100
  if (gizmoTrack) {
    const clip = gizmoTrack.clips?.find(c => currentTime >= c.start && currentTime < c.start + c.duration)
    if (gizmoTrack.type === 'solid' || clip?.isSolid) {
        const asset = clip ? assets.find(a => a.id === clip.assetId) : null;
        gizmoW = clip?.solidWidth || asset?.width || compW;
        gizmoH = clip?.solidHeight || asset?.height || compH;
    } else if (gizmoTrack.type === 'text') {
        const opts = gizmoTrack.textOptions;
        if (opts && opts.text) {
            const tempCanvas = document.createElement('canvas');
            const ctx = tempCanvas.getContext('2d');
            ctx.font = `${opts.fontSize}px ${opts.fontFamily}`;
            let totalWidth = 0;
            const chars = opts.text.split('');
            chars.forEach(char => {
                totalWidth += ctx.measureText(char).width + (opts.tracking || 0);
            });
            if (chars.length > 0) totalWidth -= (opts.tracking || 0);
            gizmoW = totalWidth || 100;
            gizmoH = opts.fontSize * (opts.lineHeight || 1.2);
        }
    } else if (gizmoTrack.type === 'null' || gizmoTrack.type === 'adjustment' || gizmoTrack.type === 'camera') {
        gizmoW = 100;
        gizmoH = 100;
    } else {
        const asset = clip ? assets.find(a => a.id === clip.assetId) : null
        if (asset) {
            const mediaEl = window.__mediaElements?.get(asset.id);
            gizmoW = mediaEl?.naturalWidth || mediaEl?.videoWidth || asset.width || 100;
            gizmoH = mediaEl?.naturalHeight || mediaEl?.videoHeight || asset.height || 100;
        }
    }
  }

  const getScaleCursor = (x, y) => {
    if (x === 0) return 'cursor-ns-resize';
    if (y === 0) return 'cursor-ew-resize';
    return Math.sign(x) === Math.sign(y) ? 'cursor-nwse-resize' : 'cursor-nesw-resize';
  };

  const handleGizmoDrag = useCallback((e, mode, cursorClass = null, trackOverride = null, handleIndex = -1) => {
    e.stopPropagation()
    e.preventDefault()
    
    const trackToUse = trackOverride || gizmoTrack;
    if (!trackToUse) return

    commitHistory();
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
    if (e.button === 1 || e.button === 2) {
      e.preventDefault()
      setIsPanning(true)
      panStartRef.current = { x: e.clientX - viewPan.x, y: e.clientY - viewPan.y }
    } else if (e.button === 0) {
      const clickedTrackId = handleCanvasClick(e)
      if (clickedTrackId) {
          // Temporarily set the track as the gizmoTrack for dragging if it just got selected
          const trackToDrag = activeComp.tracks.find(t => t.id === clickedTrackId);
          handleGizmoDrag(e, 'move', null, trackToDrag);
      }
    }
  }, [viewPan, handleCanvasClick, editingTextTrackId, handleGizmoDrag, activeComp])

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
          className={`text-[10px] px-2.5 py-0.5 border rounded transition-colors font-bold ${showAlpha ? 'border-ae-accent text-white bg-ae-accent font-bold shadow-md' : 'border-ae-border text-ae-muted hover:text-white hover:bg-ae-hover'}`}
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
        onWheel={handleWheel}
        onDrop={handleDrop}
        onDragOver={e => e.preventDefault()}
        style={{ cursor: isPanning ? 'grabbing' : (activeTool === 'text' ? 'text' : 'default') }}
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
              style={{ backgroundImage: 'linear-gradient(45deg,#383838 25%,transparent 25%),linear-gradient(-45deg,#383838 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#383838 75%),linear-gradient(-45deg,transparent 75%,#383838 75%)', backgroundSize: '20px 20px', backgroundPosition: '0 0,0 10px,10px -10px,-10px 0', backgroundColor: '#1e1e1e' }}
            />

            <canvas
              id="viewport-canvas"
              ref={canvasRef}
              width={compW}
              height={compH}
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
              const px = gizmoTransform.position?.[0] ?? compW / 2
              const py = gizmoTransform.position?.[1] ?? compH / 2
              let sc = gizmoTransform.scale ?? [100, 100];
              if (typeof sc === 'number') sc = [sc, sc];
              const scX = sc[0] / 100;
              const scY = sc[1] / 100;
              const rot = gizmoTransform.rotation ?? 0
              
              const opts = gizmoTrack.textOptions;
              if (!opts) return null;

              return (
                <textarea
                  ref={el => {
                      if (el && document.activeElement !== el) {
                          setTimeout(() => el.focus(), 10);
                      }
                  }}
                  onBlur={() => {
                      if (!opts.text || opts.text.trim() === '') {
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
                    left: px,
                    top: py,
                    transform: `translate(-50%, -50%) rotate(${rot}deg) scale(${scX}, ${scY})`,
                    transformOrigin: 'center',
                    fontFamily: opts.fontFamily,
                    fontSize: `${opts.fontSize}px`,
                    color: 'transparent',
                    caretColor: opts.fillColor,
                    letterSpacing: `${opts.tracking || 0}px`,
                    lineHeight: opts.lineHeight || 1.2,
                    textAlign: 'center',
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

            {showGizmo && gizmoTransform && !editingTextTrackId && (() => {
              const px = gizmoTransform.position?.[0] ?? compW / 2
              const py = gizmoTransform.position?.[1] ?? compH / 2
              
              let sc = gizmoTransform.scale ?? [100, 100];
              if (typeof sc === 'number') sc = [sc, sc];
              const scX = sc[0] / 100;
              const scY = sc[1] / 100;

              const rot = gizmoTransform.rotation ?? 0
              const hw = Math.abs(gizmoW * scX) / 2
              const hh = Math.abs(gizmoH * scY) / 2
              const rWidth = Math.abs(gizmoW * scX)
              const rHeight = Math.abs(gizmoH * scY)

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
                      x={-hw} y={-hh} width={rWidth} height={rHeight}
                      fill="none" stroke={pColor} strokeWidth={strokeW}
                      style={{ filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.5))' }}
                    />
                    <rect
                      x={-hw} y={-hh} width={rWidth} height={rHeight}
                      fill="transparent"
                      className="cursor-move"
                      style={{ pointerEvents: 'none' }}
                    />
                    {[[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [0, -hh], [0, hh], [-hw, 0], [hw, 0]].map(([cx, cy], i) => {
                      const scaleCursorClass = getScaleCursor(cx, cy);
                      return (
                        <g key={i}>
                          {i < 4 && (
                            <circle
                              cx={cx + Math.sign(cx) * hs * 1.5} cy={cy + Math.sign(cy) * hs * 1.5} r={hs * 2}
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
                    <circle cx={0} cy={0} r={hs * 0.4} fill="none" stroke={pColor} strokeWidth={strokeW * 1.5} style={{ filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.5))' }} />
                    <circle cx={0} cy={0} r={hs * 0.15} fill={pColor} />
                  </g>
                </svg>
              )
            })()}
          </div>
        )}
      </div>
    </div>
  )
}