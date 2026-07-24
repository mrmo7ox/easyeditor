import React, { useEffect, useRef, useState, useCallback } from 'react'
import useStore from '../store/useStore'
import { getInterpolatedTransform } from '../utils/interpolation'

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

  const canvasRef = useRef(null)
  const containerRef = useRef(null)
  const mediaElementsRef = useRef(new Map())
  
  // Expose to window for RenderModal to capture audio
  useEffect(() => {
      window.__mediaElements = mediaElementsRef.current;
  }, [])

  const [viewZoom, setViewZoom] = useState(1)
  const [viewPan, setViewPan] = useState({ x: 0, y: 0 })
  const [showGizmo, setShowGizmo] = useState(true)
  const [showAlpha, setShowAlpha] = useState(false)
  const showAlphaRef = useRef(false)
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

  const handleWheel = useCallback((e) => {
    e.preventDefault()
    const delta = e.deltaY < 0 ? 1.1 : 0.9
    setViewZoom(z => Math.max(0.05, Math.min(8, z * delta)))
  }, [])

  const handleCanvasClick = useCallback((e) => {
    if (!activeComp || !containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    const compW = activeComp.width || 1920;
    const compH = activeComp.height || 1080;

    const cx = (clickX - (rect.width / 2 + viewPan.x)) / viewZoom + compW / 2;
    const cy = (clickY - (rect.height / 2 + viewPan.y)) / viewZoom + compH / 2;

    let clickedTrackId = null;
    let clickedClipId = null;

    for (let i = 0; i < activeComp.tracks.length; i++) {
      const track = activeComp.tracks[i];
      if (track.visible === false || track.locked) continue;

      const clip = track.clips?.find(c => currentTime >= c.start && currentTime < c.start + c.duration);
      if (!clip) continue;

      const asset = assets.find(a => a.id === clip.assetId);
      if (!asset && !clip.isSolid && track.type !== 'solid') continue;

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

      let w = asset.width || (asset.type === 'composition' ? 1920 : 400);
      let h = asset.height || (asset.type === 'composition' ? 1080 : 300);

      const mediaEl = mediaElementsRef.current.get(asset.id);
      if (mediaEl) {
        w = mediaEl.naturalWidth || mediaEl.videoWidth || w;
        h = mediaEl.naturalHeight || mediaEl.videoHeight || h;
      }

      if (localX >= -w / 2 && localX <= w / 2 && localY >= -h / 2 && localY <= h / 2) {
        clickedTrackId = track.id;
        clickedClipId = clip.id;
        break;
      }
    }

    useStore.getState().setSelectedTrack(clickedTrackId);
    if (clickedTrackId) {
      useStore.getState().setSelectedClip({ trackId: clickedTrackId, clipId: clickedClipId });
    } else {
      useStore.getState().setSelectedClip(null);
    }
  }, [activeComp, currentTime, viewZoom, viewPan, assets]);

  const handleMouseDown = useCallback((e) => {
    if (e.button === 1 || e.button === 2) {
      e.preventDefault()
      setIsPanning(true)
      panStartRef.current = { x: e.clientX - viewPan.x, y: e.clientY - viewPan.y }
    } else if (e.button === 0) {
      handleCanvasClick(e)
    }
  }, [viewPan, handleCanvasClick])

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
    if (!activeComp || !canvasRef.current) return
    let animationFrameId
    let renderDepth = 0

    const render = () => {
      const canvas = canvasRef.current
      if (!canvas) return
      const state = useStore.getState()
      const currentAssets = state.assets
      const currentComp = currentAssets.find(a => a.id === activeComp.id)
      const currentTime = state.currentTime
      const isPlaying = state.isPlaying
      if (!currentComp) return

      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!showAlphaRef.current) {
        ctx.fillStyle = currentComp.bgColor || '#000000'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      renderDepth = 0
      const usedMediaIds = new Set();

      const drawComposition = (compId, timeOffset) => {
        if (renderDepth > 10) return
        const comp = currentAssets.find(a => a.id === compId)
        if (!comp || comp.type !== 'composition') return

        const tracks = comp.tracks || []

        // Helper to recursively resolve parent transforms
        const resolveAbsoluteTransform = (trackId, timeOffset, visited = new Set()) => {
          const track = tracks.find(t => t.id === trackId)
          if (!track) return getInterpolatedTransform({}, timeOffset)
          const local = getInterpolatedTransform(track.transform, timeOffset)
          
          if (!track.parentId || visited.has(track.parentId)) return local
          visited.add(track.id)
          
          const parentAbsolute = resolveAbsoluteTransform(track.parentId, timeOffset, visited)
          
          let pScale = parentAbsolute.scale ?? [100, 100];
          if (typeof pScale === 'number') pScale = [pScale, pScale];
          let lScale = local.scale ?? [100, 100];
          if (typeof lScale === 'number') lScale = [lScale, lScale];

          return {
            ...local,
            // Simple additive positioning for 2D parenting (relative to comp center)
            position: [
              (parentAbsolute.position?.[0] ?? 0) + (local.position?.[0] ?? 0) - (comp.width / 2 || 960),
              (parentAbsolute.position?.[1] ?? 0) + (local.position?.[1] ?? 0) - (comp.height / 2 || 540)
            ],
            rotation: (parentAbsolute.rotation ?? 0) + (local.rotation ?? 0),
            scale: [(pScale[0] / 100) * lScale[0], (pScale[1] / 100) * lScale[1]],
            opacity: ((parentAbsolute.opacity ?? 100) / 100) * (local.opacity ?? 100)
          }
        }

        for (let i = tracks.length - 1; i >= 0; i--) {
          const track = tracks[i]
          const clip = track.clips?.find(c => timeOffset >= c.start && timeOffset < c.start + c.duration)
          if (!clip) continue

          const asset = currentAssets.find(a => a.id === clip.assetId)
          const transform = resolveAbsoluteTransform(track.id, timeOffset)
          const opacity = (transform.opacity ?? 100) / 100

          let mediaEl = null;
          let w = track.width || 400;
          let h = track.height || 300;
          let isVideoReady = false;
          let isImageReady = false;

          if (asset && asset.type === 'solid') {
              w = asset.width || comp.width || 1920;
              h = asset.height || comp.height || 1080;
          } else if (clip.isSolid) {
              w = clip.solidWidth || comp.width || 1920;
              h = clip.solidHeight || comp.height || 1080;
          }

          if (asset) {
            mediaEl = mediaElementsRef.current.get(asset.id)
            if (!mediaEl) {
              if (asset.type === 'video') {
                mediaEl = document.createElement('video');
                mediaEl.src = asset.url;
                mediaEl.muted = track.audioEnabled === false;
                mediaEl.playsInline = true;
                mediaEl.preload = "auto";
                mediaEl.load();
              }
              else if (asset.type === 'audio') {
                mediaEl = new Audio();
                mediaEl.src = asset.url;
                mediaEl.muted = track.audioEnabled === false;
                mediaEl.preload = "auto";
                mediaEl.load();
              }
              else if (asset.type === 'image') { mediaEl = new Image(); mediaEl.src = asset.url; }
              if (mediaEl) mediaElementsRef.current.set(asset.id, mediaEl)
            }

            if (asset.type === 'video' && mediaEl && mediaEl.readyState >= 2) isVideoReady = true;
            if (asset.type === 'image' && mediaEl && mediaEl.complete && mediaEl.naturalWidth > 0) isImageReady = true;

            if (asset.type !== 'solid' && asset.type !== 'composition') {
                w = mediaEl?.naturalWidth || mediaEl?.videoWidth || asset.width || w;
                h = mediaEl?.naturalHeight || mediaEl?.videoHeight || asset.height || h;
            }

            if (mediaEl && (asset.type === 'video' || asset.type === 'audio')) {
              usedMediaIds.add(asset.id);
              mediaEl.muted = track.audioEnabled === false;
              // Audio volume from transform, default 100
              const vol = transform.volume !== undefined ? Math.max(0, Math.min(100, transform.volume)) / 100 : 1;
              if (mediaEl.volume !== vol) mediaEl.volume = vol;
              
              const targetTime = timeOffset - clip.start + (clip.sourceOffset || 0)
              const drift = Math.abs(mediaEl.currentTime - targetTime)
              // Only seek if drift is large (during playback) or if paused and the target time changed
              if (drift > (isPlaying ? 0.25 : 0.01)) {
                  if (mediaEl._lastTargetTime !== targetTime) {
                      mediaEl.currentTime = targetTime
                      mediaEl._lastTargetTime = targetTime
                  }
              }
              if (isPlaying && mediaEl.paused) mediaEl.play().catch(() => { })
              else if (!isPlaying && !mediaEl.paused) mediaEl.pause()
            }
          }

          ctx.save();
          const blendMode = track.blendMode || 'source-over';
          ctx.globalCompositeOperation = blendMode;

          let renderedWithBlur = false;
          if (track.motionBlur && isPlaying) {
            const blurDuration = 1 / (comp.fps || 30);
            const shutterSamples = 8;
            
            // Only blur if the layer is actually moving
            if (timeOffset > 0) {
              const tA = resolveAbsoluteTransform(track.id, Math.max(0, timeOffset - blurDuration / 2));
              const tB = resolveAbsoluteTransform(track.id, timeOffset + blurDuration / 2);
              let sA = tA.scale ?? [100,100]; if (typeof sA === 'number') sA = [sA, sA];
              let sB = tB.scale ?? [100,100]; if (typeof sB === 'number') sB = [sB, sB];
              const isMoving =
                Math.abs((tA.position?.[0] ?? 0) - (tB.position?.[0] ?? 0)) > 0.1 ||
                Math.abs((tA.position?.[1] ?? 0) - (tB.position?.[1] ?? 0)) > 0.1 ||
                Math.abs(sA[0] - sB[0]) > 0.1 || Math.abs(sA[1] - sB[1]) > 0.1 ||
                Math.abs((tA.rotation ?? 0) - (tB.rotation ?? 0)) > 0.1;

              if (isMoving) {
                renderedWithBlur = true;
                for (let s = 1; s <= shutterSamples; s++) {
                  const phaseOffset = (s / shutterSamples) - 0.5;
                  const blurTime = Math.max(0, timeOffset + phaseOffset * blurDuration);

                  const bTrans = resolveAbsoluteTransform(track.id, blurTime);
                  const bx = bTrans.position?.[0] ?? comp.width / 2;
                  const by = bTrans.position?.[1] ?? comp.height / 2;
                  
                  let bSc = bTrans.scale ?? [100, 100];
                  if (typeof bSc === 'number') bSc = [bSc, bSc];
                  const bScaleX = bSc[0] / 100;
                  const bScaleY = bSc[1] / 100;
                  
                  const bRot = ((bTrans.rotation ?? 0) * Math.PI) / 180;

                  ctx.save();
                  ctx.globalAlpha = opacity * (2.5 / shutterSamples);
                  ctx.translate(bx, by);
                  ctx.rotate(bRot);
                  ctx.scale(bScaleX, bScaleY);

                  try {
                    if (clip.isSolid || track.type === 'solid') {
                      ctx.fillStyle = clip.solidColor || track.color || '#2D8CFF';
                      ctx.fillRect(-w / 2, -h / 2, w, h);
                    } else if (!asset) {
                      ctx.fillStyle = track.color || '#2D8CFF';
                      ctx.fillRect(-w / 2, -h / 2, w, h);
                    } else if (asset.type === 'composition') {
                      ctx.translate(-w / 2, -h / 2);
                      drawComposition(asset.id, blurTime - clip.start);
                    } else if (isVideoReady || isImageReady) {
                      ctx.drawImage(mediaEl, -w / 2, -h / 2, w, h);
                    }
                  } catch (e) { }
                  ctx.restore();
                }
              }
            }
          }

          if (!renderedWithBlur) {
            const x = transform.position?.[0] ?? comp.width / 2;
            const y = transform.position?.[1] ?? comp.height / 2;
            
            let sc = transform.scale ?? [100, 100];
            if (typeof sc === 'number') sc = [sc, sc];
            const scaleX = sc[0] / 100;
            const scaleY = sc[1] / 100;
            
            const rotation = ((transform.rotation ?? 0) * Math.PI / 180);

            ctx.globalAlpha = opacity;
            ctx.translate(x, y);
            ctx.rotate(rotation);
            ctx.scale(scaleX, scaleY);

            if (track.type === 'adjustment' || clip.isAdjustment) {
                // Adjustment layers are invisible
            } else if (track.type === 'null' || clip.isNull) {
                // Null layers are invisible
            } else if (track.type === 'camera' || clip.isCamera) {
                // Cameras are invisible
            } else if (track.visible !== false) {
                let drawn = false;
                try {
                    if (asset && (asset.type === 'video' || asset.type === 'image')) {
                        ctx.save(); // Isolate clip() region
                        ctx.beginPath();
                        ctx.rect(-w/2, -h/2, w, h);
                        ctx.clip();
                        if (asset.type === 'video' && isVideoReady) {
                            ctx.drawImage(mediaEl, -w/2, -h/2, w, h);
                            drawn = true;
                        } else if (asset.type === 'image' && isImageReady) {
                            ctx.drawImage(mediaEl, -w/2, -h/2, w, h);
                            drawn = true;
                        }
                        ctx.restore(); // Release clip() region
                    } else if (clip.isSolid || track.type === 'solid') {
                        ctx.fillStyle = clip.solidColor || track.color || '#ffffff';
                        ctx.fillRect(-w/2, -h/2, w, h);
                        drawn = true;
                    } else if (!asset) {
                        ctx.fillStyle = track.color || '#2D8CFF';
                        ctx.fillRect(-w/2, -h/2, w, h);
                        drawn = true;
                    } else if (asset?.type === 'composition') {
                        ctx.translate(-w / 2, -h / 2);
                        drawComposition(asset.id, timeOffset - clip.start);
                        drawn = true;
                    }
                } catch (e) { drawn = false; }

                if (!drawn && asset && asset.type !== 'audio' && asset.type !== 'composition') {
                    ctx.fillStyle = 'rgba(80, 80, 80, 0.8)';
                    ctx.fillRect(-w / 2, -h / 2, w, h);
                    ctx.strokeStyle = '#fff';
                    ctx.strokeRect(-w / 2, -h / 2, w, h);
                    ctx.fillStyle = '#fff';
                    ctx.font = '14px Arial';
                    ctx.textAlign = 'center';
                    ctx.fillText(asset.name + ' (Loading...)', 0, 0);
                }
            }
          }
          ctx.restore();
        }
      }

      drawComposition(currentComp.id, currentTime)

      // Pause any media elements that weren't drawn in this frame (e.g. clip ended or cut)
      mediaElementsRef.current.forEach((mediaEl, assetId) => {
          if (!usedMediaIds.has(assetId) && typeof mediaEl.pause === 'function' && !mediaEl.paused) {
              mediaEl.pause();
          }
      });

      animationFrameId = requestAnimationFrame(render)
    }

    render()
    return () => { if (animationFrameId) cancelAnimationFrame(animationFrameId) }
  }, [activeComp ? activeComp.id : null])

  const gizmoTrack = activeComp?.tracks?.find(t => t.id === selectedTrack)
  const gizmoTransform = gizmoTrack ? getInterpolatedTransform(gizmoTrack?.transform, currentTime) : null
  const compW = activeComp?.width || 1920
  const compH = activeComp?.height || 1080

  let gizmoW = 100, gizmoH = 100
  if (gizmoTrack) {
    const clip = gizmoTrack.clips?.find(c => currentTime >= c.start && currentTime < c.start + c.duration)
    if (gizmoTrack.type === 'solid' || clip?.isSolid) {
        // Solid layer: check clip dimensions, then asset, then comp defaults
        const asset = clip ? assets.find(a => a.id === clip.assetId) : null;
        gizmoW = clip?.solidWidth || asset?.width || compW;
        gizmoH = clip?.solidHeight || asset?.height || compH;
    } else if (gizmoTrack.type === 'null' || gizmoTrack.type === 'adjustment' || gizmoTrack.type === 'camera') {
        gizmoW = 100;
        gizmoH = 100;
    } else {
        const asset = clip ? assets.find(a => a.id === clip.assetId) : null
        if (asset) {
            const mediaEl = mediaElementsRef.current.get(asset.id);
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

  const handleGizmoDrag = useCallback((e, mode, customCursor = null, handleIndex = -1) => {
    e.stopPropagation()
    e.preventDefault()
    if (!gizmoTrack) return

    commitHistory();
    const startX = e.clientX
    const startY = e.clientY
    const startTransform = getInterpolatedTransform(gizmoTrack.transform, currentTime)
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
          if (t.id !== gizmoTrack.id) return t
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
      document.body.style.cursor = mode === 'move' ? 'grabbing' : (customCursor || 'crosshair');
    }

    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [gizmoTrack, currentTime, compW, compH, viewZoom, viewPan, updateActiveComposition, commitHistory])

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
          className={`text-[10px] px-2 py-0.5 border rounded transition-colors ${showGizmo ? 'border-ae-accent text-ae-accent bg-ae-accent/10' : 'border-ae-border text-ae-muted hover:text-white hover:bg-ae-hover'}`}
          title="Toggle Transform Gizmo (select a layer first)"
        >Gizmo</button>

        <button
          onClick={() => {
            showAlphaRef.current = !showAlphaRef.current;
            setShowAlpha(showAlphaRef.current);
          }}
          className={`text-[10px] px-2 py-0.5 border rounded transition-colors ${showAlpha ? 'border-ae-accent text-ae-accent bg-ae-accent/10' : 'border-ae-border text-ae-muted hover:text-white hover:bg-ae-hover'}`}
          title="Toggle Transparency Grid"
        >Alpha</button>

        <button
          onClick={() => setShowGrid(g => !g)}
          className={`text-[10px] px-2 py-0.5 border rounded transition-colors ${showGrid ? 'border-ae-accent text-ae-accent bg-ae-accent/10' : 'border-ae-border text-ae-muted hover:text-white hover:bg-ae-hover'}`}
          title="Toggle Proportional Grid & Safe Zones"
        >Grid</button>

        <div className="flex-1" />
        {activeComp && (
          <span className="text-[10px] text-ae-muted/60">{activeComp.width} x {activeComp.height}</span>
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
        className="flex-1 bg-[#1a1a1a] relative overflow-hidden cursor-default w-full h-full"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onDoubleClick={fitToScreen}
        onDragOver={e => e.preventDefault()}
        onDrop={handleDrop}
        style={{ cursor: isPanning ? 'grabbing' : 'default' }}
      >
        {!activeComp ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-center">
              <div className="text-4xl font-bold text-white/80 mb-2">MOTION STUDIO</div>
              <div className="text-sm text-ae-muted mb-4">No Composition Open</div>
              <button onClick={() => setShowCompModal(true)} className="px-4 py-2 bg-ae-accent hover:bg-ae-blue text-white rounded text-xs transition-colors">New Composition</button>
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
              className="absolute inset-0 opacity-40"
              style={{ backgroundImage: 'linear-gradient(45deg,#333 25%,transparent 25%),linear-gradient(-45deg,#333 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#333 75%),linear-gradient(-45deg,transparent 75%,#333 75%)', backgroundSize: '20px 20px', backgroundPosition: '0 0,0 10px,10px -10px,-10px 0' }}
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

            {showGizmo && gizmoTransform && (() => {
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
                      style={{ pointerEvents: 'all' }}
                      onMouseDown={(e) => handleGizmoDrag(e, 'move')}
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
                            onMouseDown={(e) => handleGizmoDrag(e, 'scale', scaleCursorClass, i)}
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