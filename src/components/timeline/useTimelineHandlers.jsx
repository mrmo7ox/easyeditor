/**
 * useTimelineHandlers.js
 * Custom hook that encapsulates all mouse/drag/drop interaction logic for the Timeline.
 * Keeps Timeline.jsx focused on layout rather than event handling.
 */
import { useCallback } from 'react'
import useStore from '../../store/useStore'
import { LAYER_TYPES } from '../../layers/LayerTypes'
import { createDragGesture } from '../../hooks/dragGesture'
import { isSameKeyframe } from '../../hooks/keyframeSelection'
import { Scissors, Trash2, Type, SlidersHorizontal, BoxSelect, Camera, Square, Sparkles, Copy, Clipboard, Minimize2, Layers } from 'lucide-react'

const deleteTracksById = (trackIds) => {
    const state = useStore.getState()
    const comp = state.getActiveComposition()
    if (!comp || !comp.tracks?.some(t => trackIds.includes(t.id))) return
    state.commitHistory(trackIds.length > 1 ? 'Delete Layers' : 'Delete Layer')
    state.updateActiveComposition(c => ({
        ...c,
        tracks: c.tracks
            .filter(t => !trackIds.includes(t.id))
            .map(t => (trackIds.includes(t.parentId) ? { ...t, parentId: null } : t))
    }))
    state.setSelectedTrackIds([])
}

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
    }, [activeComp, zoom, setCurrentTime, rulerRef, stopPlayback])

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
    }, [activeComp, zoom, workArea, setWorkArea, stopPlayback])

    // ── Clip interaction (move / resize) ────────────────────────────────────
    const handleClipInteraction = useCallback((e, track, clip, type) => {
        stopPlayback()
        e.stopPropagation()
        if (track.locked) return
        setSelectedClip({ trackId: track.id, clipId: clip.id })
        setSelectedTrack(track.id)

        const startX        = e.clientX
        const gesture       = createDragGesture(startX, e.clientY, type === 'move' ? 'Move Clip' : 'Resize Clip')
        const iStart        = clip.start
        const iDuration     = clip.duration
        const iSourceOffset = clip.sourceOffset || 0
        const initialClipEnd = iStart + iDuration
        const spx           = 1 / zoom
        const snapThr       = 10 / zoom
        let   curTrackId    = track.id
        let   baseTx        = JSON.parse(JSON.stringify(track.transform || {}))
        let   baseStart     = iStart
        const downstreamStarts = new Map(
            (track.clips || [])
                .filter(c => c.id !== clip.id && c.start >= initialClipEnd - 0.001)
                .map(c => [c.id, c.start])
        )

        const getOrderedTrackRows = (comp) => (comp.tracks || [])
            .map(t => [t.id, trackRefs.current[t.id]])
            .filter(([, el]) => el)

        const shiftTransformKeyframes = (nextStart) => {
            const shifted = JSON.parse(JSON.stringify(baseTx))
            Object.keys(shifted).forEach(k => {
                shifted[k]?.keyframes?.forEach(kf => { kf.time += nextStart - baseStart })
            })
            return shifted
        }

        const onMove = (evt) => {
            if (!gesture.begin(evt)) return
            const state = useStore.getState()
            const liveComp = state.getActiveComposition()
            if (!liveComp) return

            const ds = (evt.clientX - startX) * spx
            let ns = iStart, nd = iDuration, nso = iSourceOffset
            const snaps = [0, state.currentTime]
            if (state.workArea) { snaps.push(state.workArea[0]); snaps.push(state.workArea[1]) }
            if (liveComp.markers) { liveComp.markers.forEach(m => snaps.push(m.time)) }
            liveComp.tracks.forEach(t => t.clips?.forEach(c => {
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

                const trackRows = getOrderedTrackRows(liveComp)
                let hoverId = curTrackId, minDist = Infinity
                trackRows.forEach(([id, el]) => {
                    const r = el.getBoundingClientRect()
                    const d = Math.abs(evt.clientY - (r.top + r.height / 2))
                    if (d < minDist) { minDist = d; hoverId = id }
                })
                const lastEl = trackRows[trackRows.length - 1]?.[1]
                if (lastEl && evt.clientY > lastEl.getBoundingClientRect().bottom + 20) {
                    const newTrackTransform = shiftTransformKeyframes(ns)
                    state.moveClipToNewTrack(curTrackId, clip.id, ns, newTrackTransform)
                    document.removeEventListener('mousemove', onMove)
                    document.removeEventListener('mouseup', onUp)
                    return
                }
                const hoverTrack = liveComp.tracks.find(t => t.id === hoverId)
                if (hoverId !== curTrackId && minDist < 40 && !hoverTrack?.locked) {
                    state.moveClip(curTrackId, clip.id, hoverId, ns)
                    curTrackId = hoverId
                    baseTx = JSON.parse(JSON.stringify(hoverTrack?.transform || {}))
                    baseStart = ns
                    setSelectedClip({ trackId: hoverId, clipId: clip.id })
                    setSelectedTrack(hoverId)
                    return
                }
            }

            const isOnSourceTrack = curTrackId === track.id
            const shiftedTx = type === 'move' ? shiftTransformKeyframes(ns) : null

            const rippleActive = state.rippleTrimEnabled && type !== 'move' && isOnSourceTrack
            const rippleDelta = type === 'resizeRight' ? nd - iDuration : iStart - ns

            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    if (t.id !== curTrackId) return t;
                    const updatedClips = t.clips.map(c => {
                        if (c.id === clip.id) {
                            return { ...c, start: ns, duration: nd, sourceOffset: nso };
                        }
                        if (rippleActive && downstreamStarts.has(c.id)) {
                            return { ...c, start: Math.max(0, downstreamStarts.get(c.id) + rippleDelta) };
                        }
                        return c;
                    });
                    return {
                        ...t,
                        transform: shiftedTx || t.transform,
                        clips: updatedClips
                    };
                })
            }))
        }
        const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
    }, [zoom, setSelectedClip, setSelectedTrack, updateActiveComposition, trackRefs, stopPlayback])

    // ── Keyframe drag ───────────────────────────────────────────────────────
    const handleKeyframeInteraction = useCallback((e, track, propKey, kf) => {
        stopPlayback()
        e.stopPropagation()
        if (track.locked) return

        const isClicked = (sk) => isSameKeyframe(sk, track.id, propKey, kf.id)
        let activeSelection;
        if (e.shiftKey) {
            if (selectedKeyframes.some(isClicked)) {
                activeSelection = selectedKeyframes.filter(sk => !isClicked(sk));
            } else {
                activeSelection = [...selectedKeyframes, { trackId: track.id, propKey, keyframeId: kf.id }];
            }
            setSelectedKeyframes(activeSelection);
        } else {
            if (!selectedKeyframes.some(isClicked)) {
                activeSelection = [{ trackId: track.id, propKey, keyframeId: kf.id }];
                setSelectedKeyframes(activeSelection);
            } else {
                activeSelection = selectedKeyframes;
            }
        }

        const startX = e.clientX;
        const gesture = createDragGesture(startX, e.clientY, 'Move Keyframe');
        const comp = useStore.getState().getActiveComposition();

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
            Object.entries(t.transform || {}).forEach(([pKey, prop]) => {
                prop?.keyframes?.forEach(k => {
                    if (!activeSelection.some(sk => isSameKeyframe(sk, t.id, pKey, k.id))) {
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

        const primaryInit = initialKeyframeTimes.find(isClicked) || initialKeyframeTimes[0];

        const onMove = (evt) => {
            if (!gesture.begin(evt)) return;
            const rawDeltaTime = (evt.clientX - startX) / zoom;
            let effectiveDeltaTime = rawDeltaTime;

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
                                const initKf = initialKeyframeTimes.find(ikf => isSameKeyframe(ikf, t.id, pKey, k.id));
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
    }, [zoom, selectedKeyframes, setSelectedKeyframes, updateActiveComposition, stopPlayback]);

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
                    sel.forEach(ns => { if (!ex.some(sk => isSameKeyframe(sk, ns.trackId, ns.propKey, ns.keyframeId))) ex.push(ns) })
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
    }, [selectedKeyframes, setSelectedKeyframes, setSelectedTrack, setSelectedClip, stopPlayback])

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
            const dur = asset.type === 'image' ? 5 : (asset.duration || 5)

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
        } catch {
            return
        }
    }, [activeComp, assets, zoom, commitHistory, updateActiveComposition, trackAreaRef, stopPlayback])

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
                { label: 'Cut Layer (Split at Playhead)', icon: <Scissors size={14} />, onClick: () => splitTrack(idsToUse) },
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
                { label: idsToUse.length > 1 ? `Delete ${idsToUse.length} Layers` : 'Delete Layer', icon: <Trash2 size={14} />, onClick: () => deleteTracksById(idsToUse) },
            ]
        })
    }, [setSelectedTrack, setContextMenu, splitTrack, stopPlayback])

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
    }, [activeComp, setContextMenu, addSpecialLayer, stopPlayback])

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
