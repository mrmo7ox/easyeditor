/**
 * useTimelineHandlers.js
 * Custom hook that encapsulates all mouse/drag/drop interaction logic for the Timeline.
 * Keeps Timeline.jsx focused on layout rather than event handling.
 */
import { useCallback } from 'react'
import useStore from '../../store/useStore'
import { LAYER_TYPES } from '../../layers/LayerTypes'
import { Scissors, Trash2, Type, SlidersHorizontal, BoxSelect, Camera, Square, Sparkles, Copy, Clipboard, Minimize2, Layers } from 'lucide-react'

export function useTimelineHandlers({
    activeComp,
    zoom,
    workArea,
    selectedKeyframes,
    trackAreaRef,
    rulerRef,
    trackRefs,
}) {
    const setCurrentTime        = useStore(s => s.setCurrentTime)
    const setWorkArea           = useStore(s => s.setWorkArea)
    const setSelectedClip       = useStore(s => s.setSelectedClip)
    const setSelectedTrack      = useStore(s => s.setSelectedTrack)
    const setSelectedKeyframes  = useStore(s => s.setSelectedKeyframes)
    const setContextMenu        = useStore(s => s.setContextMenu)
    const updateActiveComposition = useStore(s => s.updateActiveComposition)
    const commitHistory         = useStore(s => s.commitHistory)
    const deleteSelection       = useStore(s => s.deleteSelection)
    const splitTrack            = useStore(s => s.splitTrack)
    const addSpecialLayer       = useStore(s => s.addSpecialLayer)
    const assets                = useStore(s => s.assets)

    const stopPlayback = useCallback(() => {
        if (useStore.getState().isPlaying) {
            useStore.getState().setIsPlaying(false)
        }
    }, [])

    // ── Ruler click/drag ────────────────────────────────────────────────────
    const handleRulerMouseDown = useCallback((e) => {
        stopPlayback()
        if (!activeComp) return
        const rect = rulerRef.current.getBoundingClientRect()
        const calculate = (evt) => {
            const x = evt.clientX - rect.left + rulerRef.current.scrollLeft
            let t = Math.max(0, x / zoom)
            if (evt.shiftKey) {
                // Snap to nearest keyframe
                const threshold = 10 / zoom
                let best = t, minD = threshold
                activeComp.tracks?.forEach(track => {
                    Object.values(track.transform || {}).forEach(prop => {
                        prop?.keyframes?.forEach(kf => {
                            const d = Math.abs(kf.time - t)
                            if (d > 0.001 && d < minD) { minD = d; best = kf.time }
                        })
                    })
                })
                t = best
            }
            setCurrentTime(Math.min(activeComp.duration, t))
        }
        calculate(e)
        const onMove = (ev) => calculate(ev)
        const onUp   = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
    }, [activeComp, zoom, setCurrentTime, rulerRef])

    // ── Work-area drag ──────────────────────────────────────────────────────
    const handleWorkAreaInteraction = useCallback((e, side) => {
        stopPlayback()
        e.stopPropagation()
        if (!activeComp) return
        const startX = e.clientX
        const iStart = workArea[0]
        const iEnd   = workArea[1] > activeComp.duration ? activeComp.duration : workArea[1]
        const onMove = (evt) => {
            const ds = (evt.clientX - startX) / zoom
            if (side === 'start') {
                setWorkArea(Math.min(iEnd - 0.1, Math.max(0, iStart + ds)), iEnd)
            } else if (side === 'end') {
                setWorkArea(iStart, Math.min(activeComp.duration, Math.max(iStart + 0.1, iEnd + ds)))
            } else {
                const dur = iEnd - iStart
                let ns = iStart + ds, ne = iEnd + ds
                if (ns < 0) { ns = 0; ne = dur }
                if (ne > activeComp.duration) { ne = activeComp.duration; ns = activeComp.duration - dur }
                setWorkArea(ns, ne)
            }
        }
        const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
    }, [activeComp, zoom, workArea, setWorkArea])

    // ── Clip interaction (move / resize) ────────────────────────────────────
    const handleClipInteraction = useCallback((e, track, clip, type) => {
        stopPlayback()
        e.stopPropagation()
        if (track.locked) return
        commitHistory(type === 'move' ? 'Move Clip' : 'Resize Clip')
        setSelectedClip({ trackId: track.id, clipId: clip.id })
        setSelectedTrack(track.id)

        const startX     = e.clientX
        const iStart     = clip.start
        const iDuration  = clip.duration
        const iSourceOffset = clip.sourceOffset || 0
        const spx        = 1 / zoom
        const snapThr    = 10 / zoom
        let   curTrackId = track.id
        let   spawnedNew = false
        const iTx        = JSON.parse(JSON.stringify(track.transform))

        const onMove = (evt) => {
            const dx = evt.clientX - startX
            const dy = evt.clientY - startY   // eslint-disable-line no-use-before-define
            const ds = dx * spx
            const currentTime = useStore.getState().currentTime
            let ns = iStart, nd = iDuration, nso = iSourceOffset
            const snaps = [0, currentTime]
            if (workArea) { snaps.push(workArea[0]); snaps.push(workArea[1]) }
            if (activeComp.markers) { activeComp.markers.forEach(m => snaps.push(m.time)) }
            activeComp.tracks.forEach(t => t.clips?.forEach(c => {
                if (c.id !== clip.id) { snaps.push(c.start); snaps.push(c.start + c.duration) }
            }))

            const snap = (val) => {
                if (evt.ctrlKey) return val
                let best = val, minD = snapThr
                snaps.forEach(sp => { if (Math.abs(sp - val) < minD) { minD = Math.abs(sp - val); best = sp } })
                return best
            }

            if (type === 'resizeLeft') {
                ns = Math.max(0, snap(iStart + ds))
                nd = iStart + iDuration - ns
                if (nd < 0.1) { nd = 0.1; ns = iStart + iDuration - 0.1 }
                nso = Math.max(0, iSourceOffset + (ns - iStart))
            } else if (type === 'resizeRight') {
                nd = Math.max(0.1, snap(iStart + iDuration + ds) - iStart)
            } else {
                ns = Math.max(0, snap(iStart + ds))

                // Vertical track change
                const trackEls = Object.entries(trackRefs.current).filter(([, el]) => el)
                let hoverId = curTrackId, minDist = Infinity
                trackEls.forEach(([id, el]) => {
                    const r = el.getBoundingClientRect()
                    const d = Math.abs(evt.clientY - (r.top + r.height / 2))
                    if (d < minDist) { minDist = d; hoverId = id }
                })
                const lastEl = trackEls[trackEls.length - 1]?.[1]
                if (!spawnedNew && lastEl && evt.clientY > lastEl.getBoundingClientRect().bottom + 20) {
                    spawnedNew = true
                    useStore.getState().moveClipToNewTrack(curTrackId, clip.id, ns, iTx)
                    document.removeEventListener('mousemove', onMove)
                    document.removeEventListener('mouseup', onUp)  // eslint-disable-line no-use-before-define
                    return
                }
                const hoverTrack = activeComp.tracks.find(t => t.id === hoverId)
                if (hoverId !== curTrackId && minDist < 40 && !hoverTrack?.locked) {
                    useStore.getState().moveClip(curTrackId, clip.id, hoverId, ns, iTx)
                    curTrackId = hoverId
                    setSelectedClip({ trackId: hoverId, clipId: clip.id })
                    setSelectedTrack(hoverId)
                    return
                }
            }

            // Shift keyframes along
            const dt = ns - iStart
            const shiftedTx = JSON.parse(JSON.stringify(iTx))
            if (type === 'move' && dt !== 0) {
                Object.keys(shiftedTx).forEach(k => {
                    shiftedTx[k]?.keyframes?.forEach(kf => { kf.time += dt })
                })
            }

            const rippleTrimEnabled = useStore.getState().rippleTrimEnabled;
            const initialClipEnd = iStart + iDuration;
            let rippleDelta = 0;

            if (rippleTrimEnabled) {
                if (type === 'resizeRight') {
                    rippleDelta = nd - iDuration;
                } else if (type === 'resizeLeft') {
                    rippleDelta = (iStart - ns);
                }
            }

            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    if (t.id !== curTrackId) return t;
                    const updatedClips = t.clips.map(c => {
                        if (c.id === clip.id) {
                            return { ...c, start: ns, duration: nd, sourceOffset: nso };
                        }
                        if (rippleTrimEnabled && rippleDelta !== 0 && c.start >= initialClipEnd - 0.001) {
                            return { ...c, start: Math.max(0, c.start + rippleDelta) };
                        }
                        return c;
                    });
                    return {
                        ...t,
                        transform: type === 'move' ? shiftedTx : t.transform,
                        clips: updatedClips
                    };
                })
            }))
        }
        const startY = e.clientY
        const onUp   = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
    }, [activeComp, zoom, commitHistory, setSelectedClip, setSelectedTrack, updateActiveComposition, trackRefs, stopPlayback])

    // ── Keyframe drag ───────────────────────────────────────────────────────
    const handleKeyframeInteraction = useCallback((e, track, propKey, kf) => {
        stopPlayback()
        e.stopPropagation()
        if (track.locked) return
        commitHistory('Move Keyframe')

        let activeSelection;
        if (e.shiftKey) {
            if (selectedKeyframes.some(sk => sk.keyframeId === kf.id)) {
                activeSelection = selectedKeyframes.filter(sk => sk.keyframeId !== kf.id);
            } else {
                activeSelection = [...selectedKeyframes, { trackId: track.id, propKey, keyframeId: kf.id }];
            }
            setSelectedKeyframes(activeSelection);
        } else {
            if (!selectedKeyframes.some(sk => sk.keyframeId === kf.id)) {
                activeSelection = [{ trackId: track.id, propKey, keyframeId: kf.id }];
                setSelectedKeyframes(activeSelection);
            } else {
                activeSelection = selectedKeyframes;
            }
        }

        const startX = e.clientX;
        const comp = useStore.getState().assets.find(a => a.id === useStore.getState().activeCompositionId);

        const initialKeyframeTimes = activeSelection.map(sk => {
            const tTrack = comp?.tracks?.find(t => t.id === sk.trackId);
            const tProp = tTrack?.transform?.[sk.propKey];
            const tKf = tProp?.keyframes?.find(k => k.id === sk.keyframeId);
            return {
                ...sk,
                initialTime: tKf ? tKf.time : 0
            };
        });

        const snapThr = 10 / zoom;
        const currentTime = useStore.getState().currentTime;
        const currentWorkArea = useStore.getState().workArea;

        const snaps = [0, currentTime];
        if (currentWorkArea) { snaps.push(currentWorkArea[0]); snaps.push(currentWorkArea[1]); }
        if (comp?.markers) { comp.markers.forEach(m => snaps.push(m.time)); }
        comp?.tracks?.forEach(t => {
            t.clips?.forEach(c => { snaps.push(c.start); snaps.push(c.start + c.duration); });
            Object.values(t.transform || {}).forEach(prop => {
                prop?.keyframes?.forEach(k => {
                    if (!activeSelection.some(sk => sk.keyframeId === k.id)) {
                        snaps.push(k.time);
                    }
                });
            });
        });

        const snapTime = (val, evt) => {
            if (evt.ctrlKey) return val;
            let best = val, minD = snapThr;
            snaps.forEach(sp => {
                const d = Math.abs(sp - val);
                if (d < minD) { minD = d; best = sp; }
            });
            return best;
        };

        const onMove = (evt) => {
            const rawDeltaTime = (evt.clientX - startX) / zoom;
            let effectiveDeltaTime = rawDeltaTime;

            const primaryInit = initialKeyframeTimes.find(ikf => ikf.keyframeId === kf.id) || initialKeyframeTimes[0];
            if (primaryInit) {
                const rawTargetTime = Math.max(0, primaryInit.initialTime + rawDeltaTime);
                const snappedTargetTime = snapTime(rawTargetTime, evt);
                effectiveDeltaTime = snappedTargetTime - primaryInit.initialTime;
            }

            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    let trackModified = false;
                    const newTransform = { ...t.transform };

                    Object.keys(newTransform).forEach(pKey => {
                        const prop = newTransform[pKey];
                        if (prop && prop.keyframes) {
                            let propModified = false;
                            const newKeyframes = prop.keyframes.map(k => {
                                const initKf = initialKeyframeTimes.find(
                                    ikf => ikf.trackId === t.id && ikf.propKey === pKey && ikf.keyframeId === k.id
                                );
                                if (initKf) {
                                    propModified = true;
                                    trackModified = true;
                                    const newTime = Math.max(0, initKf.initialTime + effectiveDeltaTime);
                                    return { ...k, time: newTime };
                                }
                                return k;
                            });

                            if (propModified) {
                                newTransform[pKey] = {
                                    ...prop,
                                    keyframes: newKeyframes.sort((a, b) => a.time - b.time)
                                };
                            }
                        }
                    });

                    return trackModified ? { ...t, transform: newTransform } : t;
                })
            }));
        };

        const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    }, [zoom, commitHistory, selectedKeyframes, setSelectedKeyframes, updateActiveComposition, stopPlayback]);

    // ── Marquee selection ───────────────────────────────────────────────────
    const handleMarqueeStart = useCallback((e, setMarquee) => {
        if (e.button !== 0) return
        stopPlayback()
        const startX = e.clientX
        const startY = e.clientY
        setMarquee({ left: startX, top: startY, width: 0, height: 0 })
        const onMove = (evt) => {
            const cx = evt.clientX
            const cy = evt.clientY
            setMarquee({ left: Math.min(startX, cx), top: Math.min(startY, cy), width: Math.abs(cx - startX), height: Math.abs(cy - startY) })
        }
        const onUp = (evt) => {
            document.removeEventListener('mousemove', onMove)
            document.removeEventListener('mouseup', onUp)
            const w = Math.abs(evt.clientX - startX)
            const h = Math.abs(evt.clientY - startY)
            if (w > 5 && h > 5) {
                const box = { left: Math.min(startX, evt.clientX), right: Math.max(startX, evt.clientX), top: Math.min(startY, evt.clientY), bottom: Math.max(startY, evt.clientY) }
                const sel = []
                document.querySelectorAll('.kf-diamond').forEach(el => {
                    const r = el.getBoundingClientRect()
                    if (!(r.left > box.right || r.right < box.left || r.top > box.bottom || r.bottom < box.top))
                        sel.push({ trackId: el.dataset.track, propKey: el.dataset.prop, keyframeId: el.dataset.id })
                })
                if (evt.shiftKey) {
                    const ex = [...selectedKeyframes]
                    sel.forEach(ns => { if (!ex.some(e => e.keyframeId === ns.keyframeId)) ex.push(ns) })
                    setSelectedKeyframes(ex)
                } else setSelectedKeyframes(sel)
            } else if (!evt.shiftKey) {
                setSelectedKeyframes([])
                setSelectedTrack(null)
                setSelectedClip(null)
            }
            setMarquee(null)
        }
        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
    }, [trackAreaRef, selectedKeyframes, setSelectedKeyframes, setSelectedTrack, setSelectedClip, stopPlayback])

    // ── Asset drop ──────────────────────────────────────────────────────────
    const handleAssetDrop = useCallback((e, targetTrackId = null) => {
        e.preventDefault(); e.stopPropagation()
        stopPlayback()
        if (!activeComp) return
        try {
            const data = JSON.parse(e.dataTransfer.getData('application/json'))
            if (data.type !== 'asset') return
            const asset = assets.find(a => a.id === data.assetId)
            if (!asset) return
            if (targetTrackId) {
                const targetTrack = activeComp.tracks?.find(t => t.id === targetTrackId)
                if (targetTrack?.locked) {
                    useStore.getState().addToast('Cannot add a clip to a locked layer.', 'warning', 'Layer Locked')
                    return
                }
            }
            commitHistory('Add Clip')
            const rect = trackAreaRef.current.getBoundingClientRect()
            const x    = e.clientX - rect.left + trackAreaRef.current.scrollLeft
            const startTime = Math.max(0, x / zoom)
            let dur = asset.duration || 5
            if (asset.type === 'composition' && asset.workArea) dur = asset.workArea[1] - asset.workArea[0]
            else if (asset.type === 'image') dur = 5

            if (targetTrackId) {
                updateActiveComposition(comp => ({
                    ...comp,
                    tracks: comp.tracks.map(t => t.id !== targetTrackId ? t : {
                        ...t,
                        clips: [...t.clips, { id: 'c' + Date.now(), assetId: asset.id, start: startTime, duration: Math.max(0.1, dur) }]
                    })
                }))
            } else {
                const isAudio = asset.type === 'audio';
                const newTrack = {
                    id: 't' + Date.now(), name: asset.name, type: asset.type,
                    color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'),
                    visible: true, locked: false, expanded: false,
                    motionBlur: false, blendMode: 'source-over', parentId: null,
                    masks: [],
                    transform: isAudio ? {
                        volume: { value: 100, keyframes: [] }
                    } : {
                        position: { value: [activeComp.width / 2 || 960, activeComp.height / 2 || 540], keyframes: [] },
                        scale: { value: [100, 100], keyframes: [] }, rotation: { value: 0, keyframes: [] }, opacity: { value: 100, keyframes: [] }
                    },
                    clips: [{ id: 'c' + Date.now(), assetId: asset.id, start: startTime, duration: Math.max(0.1, dur) }]
                }
                updateActiveComposition(comp => ({ ...comp, tracks: [newTrack, ...(comp.tracks || [])] }))
            }
            useStore.getState().setCurrentTime(startTime)
            useStore.getState().setStatusMessage(`Added: ${asset.name}`)
        } catch (_) {}
    }, [activeComp, assets, zoom, commitHistory, updateActiveComposition, trackAreaRef])

    // ── Track context menu ──────────────────────────────────────────────────
    const handleTrackContextMenu = useCallback((e, track) => {
        e.preventDefault(); e.stopPropagation()
        stopPlayback()

        const store = useStore.getState();
        const selectedIds = store.selectedTrackIds || [];
        const isTargetSelected = selectedIds.includes(track.id);
        const idsToUse = isTargetSelected && selectedIds.length > 0 ? selectedIds : [track.id];

        if (!isTargetSelected) {
            setSelectedTrack(track.id);
            store.setSelectedClip(null);
        }

        const isAudioOrVideo = track.type === 'audio' || track.type === 'video' || track.type === 'composition'
        setContextMenu({
            x: e.clientX, y: e.clientY,
            options: [
                ...(isAudioOrVideo ? [
                    {
                        label: 'Generate Caption...',
                        icon: <Sparkles size={14} className="text-ae-accent" />,
                        onClick: () => useStore.getState().openCaptionStudio(track.id)
                    }
                ] : []),
                { label: 'Cut Layer (Split at Playhead)', icon: <Scissors size={14} />, onClick: () => splitTrack(track.id) },
                {
                    label: 'Precompose...',
                    icon: <Layers size={14} className="text-purple-400" />,
                    onClick: () => {
                        store.openPrecomposeModal(idsToUse);
                    }
                },
                { label: 'Remove Gaps', icon: <Minimize2 size={14} className="text-amber-400" />, onClick: () => useStore.getState().removeGapsOnTrack(track.id) },
                { label: 'Copy Effects', icon: <Copy size={14} />, onClick: () => useStore.getState().copyTrackEffects(track.id) },
                { label: 'Paste Effects', icon: <Clipboard size={14} />, onClick: () => useStore.getState().pasteTrackEffects(track.id) },
                { label: 'Delete Layer', icon: <Trash2 size={14} />, onClick: () => deleteSelection() },
            ]
        })
    }, [setSelectedTrack, setContextMenu, splitTrack, deleteSelection, stopPlayback])

    // ── Empty area right-click — "New Layer" menu ───────────────────────────
    const handleEmptyAreaContextMenu = useCallback((e) => {
        e.preventDefault()
        stopPlayback()
        if (!activeComp) return
        setContextMenu({
            x: e.clientX, y: e.clientY,
            options: [
                {
                    label: 'Text Layer',
                    icon: <Type size={14} />,
                    onClick: () => addSpecialLayer(LAYER_TYPES.TEXT)
                },
                {
                    label: 'Adjustment Layer',
                    icon: <SlidersHorizontal size={14} />,
                    onClick: () => addSpecialLayer(LAYER_TYPES.ADJUSTMENT)
                },
                {
                    label: 'Null Object',
                    icon: <BoxSelect size={14} />,
                    onClick: () => addSpecialLayer(LAYER_TYPES.NULL)
                },
                {
                    label: 'Camera',
                    icon: <Camera size={14} />,
                    onClick: () => addSpecialLayer(LAYER_TYPES.CAMERA)
                },
                {
                    label: 'Solid Layer',
                    icon: <Square size={14} />,
                    onClick: () => useStore.getState().setShowSolidModal(true)
                },
            ]
        })
    }, [activeComp, setContextMenu, addSpecialLayer])

    return {
        handleRulerMouseDown,
        handleWorkAreaInteraction,
        handleClipInteraction,
        handleKeyframeInteraction,
        handleMarqueeStart,
        handleAssetDrop,
        handleTrackContextMenu,
        handleEmptyAreaContextMenu,
    }
}
