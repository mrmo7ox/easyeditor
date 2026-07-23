import React, { useEffect, useRef, useState } from 'react'
import useStore from '../store/useStore'
import ScrubbableInput from './ScrubbableInput'
import { getInterpolatedValue } from '../utils/interpolation'
import InlineGraphEditor from './GraphEditor'

const getRandomLightHex = () => {
    const r = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    const g = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    const b = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
};

// Returns '#fff' or '#111' for best readability on a given hex background
const getContrastColor = (hex) => {
    try {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        // Perceived luminance formula (WCAG)
        const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return luminance > 0.55 ? '#111111' : '#ffffff';
    } catch { return '#ffffff'; }
};

export default function Timeline() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const accentColor = useStore(state => state.accentColor)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const openCompositions = useStore(state => state.openCompositions)
    const setActiveCompositionId = useStore(state => state.setActiveCompositionId)
    const closeComposition = useStore(state => state.closeComposition)
    const zoom = useStore(state => state.zoom)
    const setZoom = useStore(state => state.setZoom)
    const currentTime = useStore(state => state.currentTime)
    const setCurrentTime = useStore(state => state.setCurrentTime)
    const isPlaying = useStore(state => state.isPlaying)
    const setIsPlaying = useStore(state => state.setIsPlaying)
    const tickTime = useStore(state => state.tickTime)
    const setStatusMessage = useStore(state => state.setStatusMessage)
    const selectedClip = useStore(state => state.selectedClip)
    const setSelectedClip = useStore(state => state.setSelectedClip)
    const selectedTrack = useStore(state => state.selectedTrack)
    const setSelectedTrack = useStore(state => state.setSelectedTrack)
    const selectedKeyframes = useStore(state => state.selectedKeyframes)
    const setSelectedKeyframes = useStore(state => state.setSelectedKeyframes)
    const setContextMenu = useStore(state => state.setContextMenu)
    const expandedGraphProps = useStore(state => state.expandedGraphProps)
    const toggleGraphProp = useStore(state => state.toggleGraphProp)
    const setKeyframeEasing = useStore(state => state.setKeyframeEasing)
    const workArea = useStore(state => state.workArea)
    const setWorkArea = useStore(state => state.setWorkArea)
    const deleteSelection = useStore(state => state.deleteSelection)
    const splitTrack = useStore(state => state.splitTrack)
    const commitHistory = useStore(state => state.commitHistory)

    const [marquee, setMarquee] = useState(null)
    const [scrollLeft, setScrollLeft] = useState(0)

    const trackAreaRef = useRef(null)
    const rulerRef = useRef(null)
    const headersRef = useRef(null)
    const playheadRef = useRef(null)
    const trackRefs = useRef({})

    const handleTrackContextMenu = (e, track) => {
        e.preventDefault();
        e.stopPropagation();
        setSelectedTrack(track.id);
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            options: [
                { label: 'Cut Layer (Split at Playhead)', onClick: () => splitTrack(track.id) },
                { label: 'Delete Layer', onClick: () => deleteSelection() },
            ]
        });
    };

    useEffect(() => {
        let req;
        if (isPlaying) {
            const loop = () => {
                tickTime();
                req = requestAnimationFrame(loop);
            }
            req = requestAnimationFrame(loop);
        }
        return () => cancelAnimationFrame(req);
    }, [isPlaying, tickTime])

    const handleWheel = (e) => {
        if (e.altKey) {
            const zoomDelta = e.deltaY < 0 ? 50 : -50;
            setZoom(Math.max(10, Math.min(3000, zoom + zoomDelta)));
        }
    };

    const handleScroll = (e) => {
        const sl = e.target.scrollLeft;
        if (rulerRef.current) rulerRef.current.scrollLeft = sl;
        if (headersRef.current) headersRef.current.scrollTop = e.target.scrollTop;
        if (playheadRef.current) playheadRef.current.style.transform = `translateX(-${sl}px)`;
        setScrollLeft(sl);
    };

    const handleRulerMouseDown = (e) => {
        if (!activeComp) return;
        const rect = rulerRef.current.getBoundingClientRect();
        const getSnapTime = (targetTime, thresholdPx = 10) => {
            const thresholdSeconds = thresholdPx / zoom;
            let closestTime = targetTime;
            let minDiff = thresholdSeconds;
            activeComp.tracks.forEach(t => {
                if (!t.transform) return;
                Object.values(t.transform).forEach(prop => {
                    if (prop.keyframes) {
                        prop.keyframes.forEach(k => {
                            const diff = Math.abs(k.time - targetTime);
                            if (diff > 0.001 && diff < minDiff) {
                                minDiff = diff;
                                closestTime = k.time;
                            }
                        });
                    }
                });
            });
            return closestTime;
        };

        const calculateTime = (evt) => {
            const x = evt.clientX - rect.left + rulerRef.current.scrollLeft;
            let time = Math.max(0, x / zoom);
            if (evt.shiftKey) time = getSnapTime(time);
            setCurrentTime(Math.min(activeComp.duration, time));
        };

        calculateTime(e);
        const onMouseMove = (evt) => calculateTime(evt);
        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const handleWorkAreaInteraction = (e, side) => {
        e.stopPropagation();
        if (!activeComp) return;
        const startX = e.clientX;
        const initialStart = workArea[0];
        const initialEnd = workArea[1] > activeComp.duration ? activeComp.duration : workArea[1];

        const onMouseMove = (evt) => {
            const dx = evt.clientX - startX;
            const deltaSeconds = dx / zoom;
            if (side === 'start') {
                const newStart = Math.min(initialEnd - 0.1, Math.max(0, initialStart + deltaSeconds));
                setWorkArea(newStart, initialEnd);
            } else if (side === 'end') {
                const newEnd = Math.min(activeComp.duration, Math.max(initialStart + 0.1, initialEnd + deltaSeconds));
                setWorkArea(initialStart, newEnd);
            } else if (side === 'move') {
                const duration = initialEnd - initialStart;
                let newStart = initialStart + deltaSeconds;
                let newEnd = initialEnd + deltaSeconds;
                if (newStart < 0) { newStart = 0; newEnd = duration; }
                if (newEnd > activeComp.duration) { newEnd = activeComp.duration; newStart = activeComp.duration - duration; }
                setWorkArea(newStart, newEnd);
            }
        };

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const handleAssetDrop = (e, targetTrackId = null) => {
        e.preventDefault();
        e.stopPropagation();
        if (!activeComp) return;
        try {
            const data = JSON.parse(e.dataTransfer.getData('application/json'));
            if (data.type === 'asset') {
                const asset = assets.find(a => a.id === data.assetId);
                if (asset) {
                    commitHistory();
                    const rect = trackAreaRef.current.getBoundingClientRect();
                    const x = e.clientX - rect.left + trackAreaRef.current.scrollLeft;
                    const startTime = Math.max(0, x / zoom);

                    let duration = asset.duration || 5;
                    if (asset.type === 'composition' && asset.workArea) duration = asset.workArea[1] - asset.workArea[0];
                    else if (asset.type === 'image') duration = 5;

                    if (targetTrackId) {
                        updateActiveComposition(comp => ({
                            ...comp,
                            tracks: comp.tracks.map(t => {
                                if (t.id === targetTrackId) {
                                    return {
                                        ...t,
                                        clips: [...t.clips, { id: 'c' + Date.now(), assetId: asset.id, start: startTime, duration: Math.max(0.1, duration) }]
                                    }
                                }
                                return t;
                            })
                        }));
                    } else {
                        const newTrack = {
                            id: 't' + Date.now(),
                            name: asset.name,
                            type: asset.type,
                            color: getRandomLightHex(),
                            visible: true,
                            locked: false,
                            expanded: false,
                            motionBlur: false,
                            blendMode: 'source-over',
                            transform: {
                                position: { value: [activeComp.width / 2 || 960, activeComp.height / 2 || 540], keyframes: [] },
                                scale: { value: 100, keyframes: [] },
                                rotation: { value: 0, keyframes: [] },
                                opacity: { value: 100, keyframes: [] }
                            },
                            clips: [{ id: 'c' + Date.now(), assetId: asset.id, start: startTime, duration: Math.max(0.1, duration) }]
                        };
                        updateActiveComposition(comp => ({ ...comp, tracks: [newTrack, ...(comp.tracks || [])] }));
                    }
                    setCurrentTime(startTime);
                    setStatusMessage(`Added new layer: ${asset.name}`);
                }
            }
        } catch (err) { }
    };

    const updateTrackProperty = (trackId, prop, value) => {
        commitHistory();
        updateActiveComposition(comp => ({ ...comp, tracks: comp.tracks.map(t => t.id === trackId ? { ...t, [prop]: value } : t) }));
    };

    const toggleTrackProperty = (trackId, prop) => {
        commitHistory();
        updateActiveComposition(comp => ({ ...comp, tracks: comp.tracks.map(t => t.id === trackId ? { ...t, [prop]: !t[prop] } : t) }));
    };

    const toggleKeyframe = (trackId, propKey) => {
        commitHistory();
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const oldProp = t.transform[propKey];
                    const newProp = typeof oldProp === 'number' || Array.isArray(oldProp) ? { value: oldProp, keyframes: [] } : { ...oldProp };
                    newProp.keyframes = newProp.keyframes || [];
                    const time = currentTime;
                    const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01);

                    if (existingIdx >= 0) {
                        newProp.keyframes = newProp.keyframes.filter((_, i) => i !== existingIdx);
                    } else {
                        const valAtTime = getInterpolatedValue(newProp, time);
                        newProp.keyframes = [...newProp.keyframes, {
                            id: 'k' + Date.now(), time: time, value: Array.isArray(valAtTime) ? [...valAtTime] : valAtTime, easing: 'linear'
                        }].sort((a, b) => a.time - b.time);
                    }
                    return { ...t, transform: { ...t.transform, [propKey]: newProp } };
                }
                return t;
            })
        }));
    };

    const updateTrackTransform = (trackId, key, value, idx = null) => {
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const oldProp = t.transform[key];
                    const newProp = typeof oldProp === 'number' || Array.isArray(oldProp) ? { value: oldProp, keyframes: [] } : { ...oldProp };
                    newProp.keyframes = newProp.keyframes || [];

                    const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - currentTime) < 0.01);
                    let targetObj = newProp;

                    if (existingIdx >= 0) targetObj = newProp.keyframes[existingIdx];
                    else if (newProp.keyframes.length > 0) {
                        const interpolated = getInterpolatedValue(newProp, currentTime);
                        const newKf = { id: 'k' + Date.now(), time: currentTime, value: Array.isArray(interpolated) ? [...interpolated] : interpolated, easing: 'linear' };
                        newProp.keyframes.push(newKf);
                        newProp.keyframes.sort((a, b) => a.time - b.time);
                        targetObj = newKf;
                    }

                    if (idx !== null) {
                        targetObj.value = [...(targetObj.value || [0, 0])];
                        targetObj.value[idx] = Number(value);
                    } else targetObj.value = Number(value);
                    return { ...t, transform: { ...t.transform, [key]: newProp } };
                }
                return t;
            })
        }));
    };

    const handleClipInteraction = (e, track, clip, interactionType) => {
        e.stopPropagation();
        if (track.locked) return;

        commitHistory();
        setSelectedClip({ trackId: track.id, clipId: clip.id });
        setSelectedTrack(track.id);

        const startX = e.clientX;
        const startY = e.clientY;
        const initialStart = clip.start;
        const initialDuration = clip.duration;
        const secondsPerPixel = 1 / zoom;
        const snapThreshold = 10 / zoom;

        let currentTrackId = track.id;
        let hasSpawnedNewTrack = false;
        const initialTransform = JSON.parse(JSON.stringify(track.transform));

        const onMouseMove = (evt) => {
            let rawDx = evt.clientX - startX;
            let rawDy = evt.clientY - startY;
            let allowTrackChange = true;

            // ORTHOGONAL SNAPPING
            if (evt.shiftKey && interactionType === 'move') {
                if (Math.abs(rawDx) > Math.abs(rawDy)) {
                    allowTrackChange = false; // Horizontal lock
                } else {
                    rawDx = 0; // Vertical lock
                }
            }

            const deltaSeconds = rawDx * secondsPerPixel;

            let newStart = initialStart;
            let newDuration = initialDuration;

            const snapPoints = [0, currentTime];
            activeComp.tracks.forEach(t => {
                t.clips.forEach(c => {
                    if (c.id !== clip.id) {
                        snapPoints.push(c.start);
                        snapPoints.push(c.start + c.duration);
                    }
                });
            });

            if (interactionType === 'resizeLeft') {
                let targetStart = initialStart + deltaSeconds;
                if (!evt.ctrlKey) {
                    let minDistance = snapThreshold;
                    snapPoints.forEach(sp => {
                        if (Math.abs(sp - targetStart) < minDistance) {
                            minDistance = Math.abs(sp - targetStart);
                            targetStart = sp;
                        }
                    });
                }
                newStart = Math.max(0, targetStart);
                newDuration = initialStart + initialDuration - newStart;
                if (newDuration < 0.1) {
                    newDuration = 0.1;
                    newStart = initialStart + initialDuration - 0.1;
                }
            } else if (interactionType === 'resizeRight') {
                let targetEnd = initialStart + initialDuration + deltaSeconds;
                if (!evt.ctrlKey) {
                    let minDistance = snapThreshold;
                    snapPoints.forEach(sp => {
                        if (Math.abs(sp - targetEnd) < minDistance) {
                            minDistance = Math.abs(sp - targetEnd);
                            targetEnd = sp;
                        }
                    });
                }
                newDuration = Math.max(0.1, targetEnd - initialStart);
            } else if (interactionType === 'move') {
                let targetStart = initialStart + deltaSeconds;
                if (!evt.ctrlKey) {
                    let minDistance = snapThreshold;
                    let bestSnap = targetStart;
                    snapPoints.forEach(sp => {
                        if (Math.abs(sp - targetStart) < minDistance) {
                            minDistance = Math.abs(sp - targetStart);
                            bestSnap = sp;
                        }
                        let targetEnd = targetStart + initialDuration;
                        if (Math.abs(sp - targetEnd) < minDistance) {
                            minDistance = Math.abs(sp - targetEnd);
                            bestSnap = sp - initialDuration;
                        }
                    });
                    targetStart = bestSnap;
                }
                newStart = Math.max(0, targetStart);

                if (allowTrackChange) {
                    let hoverTrackId = currentTrackId;
                    let createNewTrack = false;
                    let minVertDist = Infinity;

                    const trackEls = Object.entries(trackRefs.current).filter(([_, el]) => el !== null);

                    if (trackEls.length > 0) {
                        trackEls.forEach(([id, el]) => {
                            const rect = el.getBoundingClientRect();
                            const center = rect.top + rect.height / 2;
                            const dist = Math.abs(evt.clientY - center);
                            if (dist < minVertDist) {
                                minVertDist = dist;
                                hoverTrackId = id;
                            }
                        });

                        const lastRect = trackEls[trackEls.length - 1][1].getBoundingClientRect();
                        if (!hasSpawnedNewTrack && evt.clientY > lastRect.bottom + 20) {
                            createNewTrack = true;
                        } else if (minVertDist > 40) {
                            hoverTrackId = currentTrackId;
                        }
                    }

                    if (createNewTrack) {
                        hasSpawnedNewTrack = true;
                        useStore.getState().moveClipToNewTrack(currentTrackId, clip.id, newStart, initialTransform);
                        document.removeEventListener('mousemove', onMouseMove);
                        document.removeEventListener('mouseup', onMouseUp);
                        return;
                    }

                    if (hoverTrackId !== currentTrackId) {
                        useStore.getState().moveClip(currentTrackId, clip.id, hoverTrackId, newStart, initialTransform);
                        currentTrackId = hoverTrackId;
                        setSelectedClip({ trackId: hoverTrackId, clipId: clip.id });
                        setSelectedTrack(hoverTrackId);
                        return;
                    }
                }
            }

            const timeShift = newStart - initialStart;
            const shiftedTransform = JSON.parse(JSON.stringify(initialTransform));

            if (interactionType === 'move' && timeShift !== 0) {
                Object.keys(shiftedTransform).forEach(key => {
                    if (shiftedTransform[key].keyframes) {
                        shiftedTransform[key].keyframes.forEach(kf => {
                            kf.time += timeShift;
                        });
                    }
                });
            }

            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    if (t.id === currentTrackId) {
                        return {
                            ...t,
                            transform: interactionType === 'move' ? shiftedTransform : t.transform,
                            clips: t.clips.map(c => {
                                if (c.id === clip.id) return { ...c, start: newStart, duration: newDuration };
                                return c;
                            })
                        }
                    }
                    return t;
                })
            }));
        };

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const handleKeyframeInteraction = (e, track, propKey, kf) => {
        e.stopPropagation();
        if (track.locked) return;

        commitHistory();

        if (e.shiftKey) {
            if (selectedKeyframes.some(sk => sk.keyframeId === kf.id)) setSelectedKeyframes(selectedKeyframes.filter(sk => sk.keyframeId !== kf.id));
            else setSelectedKeyframes([...selectedKeyframes, { trackId: track.id, propKey, keyframeId: kf.id }]);
        } else {
            if (!selectedKeyframes.some(sk => sk.keyframeId === kf.id)) setSelectedKeyframes([{ trackId: track.id, propKey, keyframeId: kf.id }]);
        }

        const startX = e.clientX;
        const initialTime = kf.time;
        const onMouseMove = (evt) => {
            let newTime = Math.max(0, initialTime + ((evt.clientX - startX) / zoom));
            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    if (t.id === track.id) {
                        const prop = t.transform[propKey];
                        if (prop && prop.keyframes) {
                            return { ...t, transform: { ...t.transform, [propKey]: { ...prop, keyframes: prop.keyframes.map(k => k.id === kf.id ? { ...k, time: newTime } : k).sort((a, b) => a.time - b.time) } } };
                        }
                    }
                    return t;
                })
            }));
        };

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const handlePropertyClick = (trackId, propKey, propData) => {
        if (!propData || !propData.keyframes) return;
        setSelectedKeyframes(propData.keyframes.map(k => ({ trackId, propKey, keyframeId: k.id })));
    };

    const handleMarqueeStart = (e) => {
        if (e.button !== 0) return;
        const rect = trackAreaRef.current.getBoundingClientRect();
        const startX = e.clientX - rect.left + trackAreaRef.current.scrollLeft;
        const startY = e.clientY - rect.top + trackAreaRef.current.scrollTop;
        const screenStartX = e.clientX;
        const screenStartY = e.clientY;

        setMarquee({ left: startX, top: startY, width: 0, height: 0 });

        const onMouseMove = (evt) => {
            const currentX = evt.clientX - rect.left + trackAreaRef.current.scrollLeft;
            const currentY = evt.clientY - rect.top + trackAreaRef.current.scrollTop;
            setMarquee({ left: Math.min(startX, currentX), top: Math.min(startY, currentY), width: Math.abs(currentX - startX), height: Math.abs(currentY - startY) });
        };

        const onMouseUp = (evt) => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            setMarquee(prev => {
                if (prev && prev.width > 5 && prev.height > 5) {
                    const selectionBox = { left: Math.min(screenStartX, evt.clientX), right: Math.max(screenStartX, evt.clientX), top: Math.min(screenStartY, evt.clientY), bottom: Math.max(screenStartY, evt.clientY) };
                    const newSelection = [];
                    document.querySelectorAll('.kf-diamond').forEach(el => {
                        const r = el.getBoundingClientRect();
                        if (!(r.left > selectionBox.right || r.right < selectionBox.left || r.top > selectionBox.bottom || r.bottom < selectionBox.top)) {
                            newSelection.push({ trackId: el.getAttribute('data-track'), propKey: el.getAttribute('data-prop'), keyframeId: el.getAttribute('data-id') });
                        }
                    });
                    if (evt.shiftKey) {
                        const existing = [...selectedKeyframes];
                        newSelection.forEach(ns => { if (!existing.some(e => e.keyframeId === ns.keyframeId)) existing.push(ns); });
                        setSelectedKeyframes(existing);
                    } else setSelectedKeyframes(newSelection);
                }
                return null;
            });
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const formatTime = (t) => {
        const h = Math.floor(t / 3600).toString().padStart(2, '0');
        const m = Math.floor((t % 3600) / 60).toString().padStart(2, '0');
        const s = Math.floor(t % 60).toString().padStart(2, '0');
        const f = Math.floor((t % 1) * 30).toString().padStart(2, '0');
        return `${h}:${m}:${s}:${f}`;
    };

    const formatRulerLabel = (t, showFrames) => {
        const EPSILON = 0.001;
        if (Math.abs(t) < EPSILON) return '0s';
        if (showFrames && Math.abs(t % 1) > EPSILON) {
            const s = Math.floor(t);
            const f = Math.round((t % 1) * 30).toString().padStart(2, '0');
            if (s > 0) return `${s}s ${f}f`;
            return `${f}f`;
        }
        if (t >= 60 && Math.abs(t % 60) < EPSILON) return `${Math.floor(t / 60).toString().padStart(2, '0')}m`;
        const m = Math.floor(t / 60);
        const s = Math.floor(t % 60).toString().padStart(2, '0');
        if (m > 0) return s === '00' ? `${m.toString().padStart(2, '0')}m` : `${m.toString().padStart(2, '0')}m ${s}s`;
        return `${s}s`;
    };

    const renderRuler = () => {
        if (!activeComp) return null;
        let majorInterval = 1; let minorInterval = 0.5; let showFrames = false;
        if (zoom < 10) { majorInterval = 60; minorInterval = 10; }
        else if (zoom < 25) { majorInterval = 30; minorInterval = 5; }
        else if (zoom < 150) { majorInterval = 5; minorInterval = 1; }
        else if (zoom < 300) { majorInterval = 1; minorInterval = 0.5; }
        else if (zoom < 500) { majorInterval = 1; minorInterval = 1 / 30; showFrames = true; }
        else { majorInterval = 0.5; minorInterval = 1 / 30; showFrames = true; }

        const ticks = [];
        const visibleStart = scrollLeft / zoom;
        const visibleEnd = visibleStart + ((trackAreaRef.current?.clientWidth || 2000) / zoom);
        const startT = Math.max(0, Math.floor(visibleStart / majorInterval) * majorInterval);
        const endT = Math.min(activeComp.duration, Math.ceil(visibleEnd / majorInterval) * majorInterval);

        for (let t = startT; t <= endT + 0.001; t += minorInterval) {
            const isMajor = (t % majorInterval) < 0.001 || (majorInterval - (t % majorInterval)) < 0.001;
            const leftPct = (t / activeComp.duration) * 100;
            if (isMajor) {
                ticks.push(
                    <React.Fragment key={t}>
                        <span className="absolute -translate-x-1/2 bottom-2" style={{ left: `${leftPct}%`, color: accentColor + '99' }}>{formatRulerLabel(t, showFrames)}</span>
                        <div className="absolute bottom-0 w-px bg-ae-muted" style={{ left: `${leftPct}%`, height: '8px' }}></div>
                    </React.Fragment>
                );
            } else {
                ticks.push(<div key={t} className="absolute bottom-0 w-px bg-ae-muted/50" style={{ left: `${leftPct}%`, height: '4px' }}></div>);
            }
        }
        return ticks;
    };

    const renderInlineProperty = (trackId, transform, propName, propKey, isArray = false, idx = null, suffix = '') => {
        const propData = transform[propKey];
        const currentValue = getInterpolatedValue(propData, currentTime);
        const displayValue = isArray ? (currentValue?.[idx] ?? 0) : (currentValue ?? 0);
        const hasKeyframes = propData?.keyframes?.length > 0;

        return (
            <div className="h-6 flex items-center pl-10 pr-2 border-b border-white/5 text-2xs text-ae-muted group">
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 rounded hover:text-ae-accent hover:bg-white/10 ${hasKeyframes ? 'text-ae-accent opacity-100' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleKeyframe(trackId, propKey)}
                >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L2 12l10 10 10-10L12 2zm0 14.5c-2.48 0-4.5-2.02-4.5-4.5S9.52 7.5 12 7.5s4.5 2.02 4.5 4.5-2.02 4.5-4.5 4.5z" /></svg>
                </button>
                <button
                    className={`mr-1 flex items-center justify-center w-4 h-4 rounded hover:text-ae-accent hover:bg-white/10 ${expandedGraphProps.includes(`${trackId}-${propKey}-${idx}`) ? 'text-ae-accent' : 'opacity-50 group-hover:opacity-100'}`}
                    onClick={() => toggleGraphProp(trackId, propKey, idx)}
                    title="Toggle Graph Mode"
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M3.5 18.49l6-6.01 4 4L22 6.92l-1.41-1.41-7.09 7.97-4-4L2 16.99z" /></svg>
                </button>
                <span className="w-16 cursor-pointer hover:text-white transition-colors" onClick={() => handlePropertyClick(trackId, propKey, propData)}>{propName}</span>
                <div className="flex-1 flex gap-1 items-center justify-end mr-2">
                    <ScrubbableInput className={`font-mono min-w-[32px] text-right ${hasKeyframes ? 'text-red-400' : 'text-ae-accent'}`} value={displayValue} onChange={(val) => updateTrackTransform(trackId, propKey, val, idx)} />
                    <span className="text-ae-muted/50 w-3 text-left">{suffix}</span>
                </div>
            </div>
        );
    };

    return (
        <div className="flex flex-col h-full w-full relative border-t border-ae-border bg-ae-panel overflow-hidden">
            {/* Composition Tabs */}
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center shrink-0 overflow-x-auto panel-header">
                {openCompositions.map(compId => {
                    const comp = assets.find(a => a.id === compId);
                    if (!comp) return null;
                    const isActive = activeComp?.id === compId;
                    return (
                        <div
                            key={compId}
                            onClick={() => setActiveCompositionId(compId)}
                            className={`flex items-center gap-1.5 px-3 h-full border-r border-ae-border cursor-pointer transition-colors ${isActive ? 'bg-ae-active text-white' : 'bg-ae-surface text-ae-muted hover:text-ae-text'}`}
                        >
                            <span> </span>
                            <span className="text-2xs truncate max-w-[120px]">{comp.name}</span>
                            <button className="hover:text-red-400 ml-1 text-xs font-bold" onClick={(e) => { e.stopPropagation(); closeComposition(compId); }}>×</button>
                        </div>
                    )
                })}
                {openCompositions.length === 0 && (
                    <div className="px-3 text-2xs text-ae-muted italic cursor-default">No open timeline</div>
                )}
            </div>

            {/* Ruler Row */}
            <div className="h-8 bg-ae-ruler border-b border-ae-border relative flex items-end overflow-hidden shrink-0">
                <div className="w-[320px] bg-ae-panel border-r border-ae-border h-full shrink-0 flex flex-col justify-end pb-1">
                    {activeComp && (
                        <div className="flex items-center px-2 text-[10px] text-ae-muted gap-2">
                            <button
                                className={`p-1.5 rounded transition-colors border ${activeComp.motionBlurEnabled ? 'text-white' : 'text-ae-muted border-transparent hover:bg-white/10 hover:text-white'}`}
                                style={activeComp.motionBlurEnabled ? { backgroundColor: accentColor, borderColor: accentColor } : {}}
                                onClick={() => { commitHistory(); updateActiveComposition(c => ({ ...c, motionBlurEnabled: !c.motionBlurEnabled })) }}
                                title="Enable Global Motion Blur"
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24"><circle cx="8" cy="12" r="4" fill="currentColor" opacity="0.5" /><circle cx="12" cy="12" r="4" fill="currentColor" opacity="0.7" /><circle cx="16" cy="12" r="4" fill="currentColor" /></svg>
                            </button>
                            <span>Global Switches / Modes</span>
                        </div>
                    )}
                </div>
                <div className="flex-1 overflow-hidden" ref={rulerRef}>
                    <div
                        className="h-full relative min-w-full flex flex-col"
                        style={{ width: `${activeComp ? activeComp.duration * zoom : 0}px` }}
                    >
                        <div className="flex-1 w-full relative flex text-2xs text-ae-muted cursor-ew-resize" style={{ fontSize: '9px' }} onMouseDown={handleRulerMouseDown}>
                            {renderRuler()}
                        </div>
                        {activeComp && (() => {
                            const wStart = Math.min(workArea[0], activeComp.duration);
                            const wEnd = Math.max(wStart + 0.1, Math.min(workArea[1] > 0 ? workArea[1] : activeComp.duration, activeComp.duration));
                            return (
                                <div className="h-2 w-full relative border-t border-ae-border/50 bg-black/20">
                                    <div
                                        className="absolute top-0 bottom-0 bg-[#555555] border-x border-[#333333] cursor-grab active:cursor-grabbing hover:bg-[#666666] transition-colors"
                                        style={{ left: `${wStart * zoom}px`, width: `${(wEnd - wStart) * zoom}px` }}
                                        onMouseDown={(e) => handleWorkAreaInteraction(e, 'move')}
                                    >
                                        <div className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize hover:brightness-125" style={{ transform: 'translateX(-100%)' }} onMouseDown={(e) => handleWorkAreaInteraction(e, 'start')}>
                                            <svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M0 0H8V2H2V8H0V0Z" fill={accentColor} /></svg>
                                        </div>
                                        <div className="absolute top-0 bottom-0 right-0 w-2 cursor-ew-resize hover:brightness-125" style={{ transform: 'translateX(100%)' }} onMouseDown={(e) => handleWorkAreaInteraction(e, 'end')}>
                                            <svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M8 0H0V2H6V8H8V0Z" fill={accentColor} /></svg>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                </div>
            </div>

            {/* Tracks Area */}
            <div className="flex-1 flex relative min-h-0 overflow-visible">
                {activeComp && (
                    <div className="absolute top-0 bottom-0 pointer-events-none z-[60] flex overflow-visible" style={{ left: 0, right: 0 }}>
                        <div className="w-[320px] shrink-0 h-full border-r border-transparent"></div>
                        <div className="flex-1 relative h-full overflow-visible">
                            <div
                                ref={playheadRef}
                                className="absolute top-0 bottom-0 w-px z-[60] pointer-events-none"
                                style={{ backgroundColor: accentColor, left: `${currentTime * zoom}px`, transform: `translateX(-${scrollLeft}px)` }}
                            >
                                <div
                                    className="absolute -top-[23px] -translate-x-1/2 cursor-ew-resize pointer-events-auto flex flex-col items-center drop-shadow-md group"
                                    onMouseDown={handleRulerMouseDown}
                                >
                                    <div className="text-white text-[9px] font-mono px-1.5 py-0.5 rounded-sm shadow-md whitespace-nowrap select-none font-bold tracking-tight border border-white/20 transition-colors" style={{ backgroundColor: accentColor }}>
                                        {formatTime(currentTime)}
                                    </div>
                                    <div className="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[6px]" style={{ borderTopColor: accentColor }}></div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Left Headers */}
                <div ref={headersRef} className="w-[320px] bg-ae-panel border-r border-ae-border overflow-hidden shrink-0 pb-10 z-50 relative">
                    {!activeComp && <div className="p-2 text-2xs text-ae-muted text-center mt-8">No Composition</div>}

                    {activeComp?.tracks?.map((track, i) => {
                        const isSelected = selectedTrack === track.id;
                        const rowTextColor = isSelected ? getContrastColor(accentColor) : undefined;
                        return (
                            <div key={track.id} className="flex flex-col">
                            <div
                                draggable
                                onDragStart={(e) => { e.dataTransfer.setData('trackIndex', i.toString()); }}
                                onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('bg-white/10'); }}
                                onDragLeave={(e) => { e.currentTarget.classList.remove('bg-white/10'); }}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    e.currentTarget.classList.remove('bg-white/10');
                                    const dragIndex = parseInt(e.dataTransfer.getData('trackIndex'));
                                    if (!isNaN(dragIndex) && dragIndex !== i) { useStore.getState().reorderTrack(dragIndex, i); }
                                }}
                                className={`h-7 border-b border-ae-border flex items-center px-2 text-2xs cursor-pointer select-none group transition-colors ${isSelected ? 'bg-ae-accent' : (i % 2 === 0 ? 'bg-ae-track' : 'bg-ae-trackAlt')}`}
                                style={isSelected ? { backgroundColor: accentColor } : {}}
                                onClick={() => setSelectedTrack(track.id)}
                                onContextMenu={(e) => handleTrackContextMenu(e, track)}
                            >
                                <button
                                    className={`w-4 flex justify-center items-center text-center mr-1 hover:opacity-100 transition-transform ${track.expanded ? 'rotate-90' : ''}`}
                                    style={{ color: rowTextColor || '' }}
                                    onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'expanded'); }}
                                >
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6z" /></svg>
                                </button>
                                <div className="w-5 text-center flex items-center justify-center mr-1">
                                    <button style={{ color: rowTextColor || '' }} className="hover:opacity-100 opacity-70" onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'visible'); }}>
                                        {track.visible !== false ? (
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5 5zM12 9c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" /></svg>
                                        ) : (
                                            <div className="w-1.5 h-1.5 rounded-full bg-current opacity-50 mx-auto" />
                                        )}
                                    </button>
                                </div>
                                <div className="w-5 text-center flex items-center justify-center mr-1">
                                    <button style={{ color: rowTextColor || '' }} className="opacity-60 hover:opacity-100" onClick={(e) => { e.stopPropagation(); }}>
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" /></svg>
                                    </button>
                                </div>
                                <div className="w-5 text-center flex items-center justify-center mr-1.5">
                                    <button
                                        style={{ color: rowTextColor || '' }}
                                        className={`hover:opacity-100 flex items-center justify-center ${track.locked ? 'opacity-90' : 'opacity-30'}`}
                                        onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'locked'); }}
                                    >
                                        {track.locked ? (
                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm9 14H6V10h12v10zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" /></svg>
                                        ) : (
                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z" /></svg>
                                        )}
                                    </button>
                                </div>

                                <div className="w-5 text-center flex items-center justify-center mr-1">
                                    <button
                                        className={`w-5 h-5 flex items-center justify-center rounded hover:bg-black/10 ${track.motionBlur ? '' : 'opacity-30'}`}
                                        style={{ color: isSelected ? rowTextColor : (track.motionBlur ? accentColor : '') }}
                                        onClick={(e) => { e.stopPropagation(); toggleTrackProperty(track.id, 'motionBlur'); }}
                                        title="Motion Blur"
                                    >
                                        <svg width="12" height="12" viewBox="0 0 24 24"><circle cx="8" cy="12" r="4" fill="currentColor" opacity="0.5" /><circle cx="12" cy="12" r="4" fill="currentColor" opacity="0.7" /><circle cx="16" cy="12" r="4" fill="currentColor" /></svg>
                                    </button>
                                </div>

                                <select
                                    className="w-[65px] bg-[#1a1a1a] text-white text-[9px] border border-[#333] rounded outline-none mr-2 cursor-pointer hover:border-[#858585] py-0.5 px-1"
                                    onFocus={e => e.target.style.borderColor = accentColor}
                                    onBlur={e => e.target.style.borderColor = ''}
                                    value={track.blendMode || 'source-over'}
                                    onChange={(e) => updateTrackProperty(track.id, 'blendMode', e.target.value)}
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <option value="source-over">Normal</option>
                                    <option value="multiply">Multiply</option>
                                    <option value="screen">Screen</option>
                                    <option value="overlay">Overlay</option>
                                    <option value="darken">Darken</option>
                                    <option value="lighten">Lighten</option>
                                    <option value="color-dodge">Color Dodge</option>
                                    <option value="color-burn">Color Burn</option>
                                    <option value="hard-light">Hard Light</option>
                                    <option value="soft-light">Soft Light</option>
                                    <option value="difference">Difference</option>
                                    <option value="exclusion">Exclusion</option>
                                    <option value="hue">Hue</option>
                                    <option value="saturation">Saturation</option>
                                    <option value="color">Color</option>
                                    <option value="luminosity">Luminosity</option>
                                </select>

                                <div className="w-3 h-3 rounded-sm mr-1.5 shrink-0 overflow-hidden border border-white/20 relative cursor-pointer" title="Change layer color">
                                    <input
                                        type="color"
                                        value={track.color || '#2D8CFF'}
                                        onChange={(e) => updateTrackProperty(track.id, 'color', e.target.value)}
                                        className="absolute -inset-2 w-8 h-8 cursor-pointer opacity-0"
                                    />
                                    <div className="w-full h-full pointer-events-none" style={{ backgroundColor: track.color || '#2D8CFF' }}></div>
                                </div>

                                <span className="truncate flex-1 font-medium" style={{ color: rowTextColor || '' }}>{track.name}</span>
                            </div>
                            {track.expanded && (
                                <div className="flex flex-col bg-ae-surface/30 border-b border-ae-border">
                                    {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('position')) && renderInlineProperty(track.id, track.transform, 'Position X', 'position', true, 0, 'px')}
                                    {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('position')) && renderInlineProperty(track.id, track.transform, 'Position Y', 'position', true, 1, 'px')}
                                    {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('scale')) && renderInlineProperty(track.id, track.transform, 'Scale', 'scale', false, null, '%')}
                                    {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('rotation')) && renderInlineProperty(track.id, track.transform, 'Rotation', 'rotation', false, null, '°')}
                                    {(!track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes('opacity')) && renderInlineProperty(track.id, track.transform, 'Opacity', 'opacity', false, null, '%')}
                                </div>
                            )}
                            </div>
                        )
                    })}
                </div>


                {/* Right Timelines */}
                <div
                    ref={trackAreaRef}
                    className="flex-1 bg-ae-timeline relative overflow-x-auto overflow-y-auto pb-10 custom-scrollbar"
                    onDragOver={e => e.preventDefault()}
                    onDrop={(e) => handleAssetDrop(e, null)}
                    onScroll={handleScroll}
                    onWheel={handleWheel}
                    onMouseDown={handleMarqueeStart}
                >
                    {marquee && (
                        <div
                            className="absolute border border-ae-blue bg-ae-blue/20 z-50 pointer-events-none"
                            style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }}
                        ></div>
                    )}

                    {activeComp?.tracks?.map((track, i) => (
                        <div key={track.id} className="flex flex-col min-w-full">
                            <div
                                ref={(el) => { trackRefs.current[track.id] = el; }}
                                data-track-id={track.id}
                                className={`h-7 border-b border-ae-border relative min-w-full ${i % 2 === 0 ? 'bg-ae-track' : 'bg-ae-trackAlt'}`}
                                style={{ width: `${activeComp.duration * zoom}px` }}
                                onContextMenu={(e) => handleTrackContextMenu(e, track)}
                                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.add('bg-white/10'); }}
                                onDragLeave={(e) => { e.currentTarget.classList.remove('bg-white/10'); }}
                                onDrop={(e) => { e.stopPropagation(); e.currentTarget.classList.remove('bg-white/10'); handleAssetDrop(e, track.id); }}
                            >
                                {track.clips?.map(clip => {
                                    const isSelected = selectedClip?.clipId === clip.id;
                                    const clipBg = track.color || '#2D8CFF';
                                    const clipTextColor = getContrastColor(clipBg);
                                    return (
                                        <div key={clip.id}
                                            className={`absolute h-5 top-1 rounded text-2xs shadow-sm flex group ${isSelected ? 'border border-white/70 ring-1 ring-white/50' : 'hover:brightness-110'} ${track.locked ? 'opacity-50 pointer-events-none' : ''}`}
                                            style={{
                                                left: `${(clip.start / activeComp.duration) * 100}%`,
                                                width: `${(clip.duration / activeComp.duration) * 100}%`,
                                                backgroundColor: clipBg,
                                            }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (!track.locked) {
                                                    setSelectedClip({ trackId: track.id, clipId: clip.id })
                                                    setSelectedTrack(track.id)
                                                }
                                            }}>
                                            <div className="w-1.5 h-full cursor-w-resize shrink-0 hover:bg-black/20 transition-colors rounded-l" onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeLeft')}></div>
                                            <div className="flex-1 h-full px-0.5 truncate cursor-grab active:cursor-grabbing flex items-center" onMouseDown={(e) => handleClipInteraction(e, track, clip, 'move')}>
                                                <span className="font-semibold truncate select-none" style={{ color: clipTextColor, fontSize: '9px', opacity: 0.9 }}>{clip.name || track.name}</span>
                                            </div>
                                            <div className="w-1.5 h-full cursor-e-resize shrink-0 hover:bg-black/20 transition-colors rounded-r" onMouseDown={(e) => handleClipInteraction(e, track, clip, 'resizeRight')}></div>
                                        </div>
                                    )
                                })}
                            </div>
                            {track.expanded && (
                                <div className="flex flex-col bg-black/10 border-b border-ae-border min-w-full" style={{ width: `${activeComp.duration * zoom}px` }}>
                                    {[
                                        { key: 'position', idx: 0 }, { key: 'position', idx: 1 }, { key: 'scale', idx: null }, { key: 'rotation', idx: null }, { key: 'opacity', idx: null }
                                    ].filter(p => !track.visibleProps || track.visibleProps.length === 0 || track.visibleProps.includes(p.key)).map((propInfo, renderIndex) => {
                                        const { key: propKey, idx } = propInfo;
                                        const isGraphExpanded = expandedGraphProps.includes(`${track.id}-${propKey}-${idx}`);
                                        return (
                                            <div key={`${propKey}-${renderIndex}`} className={`${isGraphExpanded ? 'h-32' : 'h-6'} border-b border-white/5 relative`}>
                                                <div className="absolute inset-y-0 w-full hover:bg-white/5 transition-colors"></div>
                                                {isGraphExpanded ? (
                                                    <InlineGraphEditor track={track} propKey={propKey} idx={idx} activeComp={activeComp} />
                                                ) : (
                                                    track.transform[propKey]?.keyframes?.map(kf => {
                                                        const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
                                                        return (
                                                            <div
                                                                key={kf.id}
                                                                data-track={track.id} data-prop={propKey} data-id={kf.id}
                                                                className={`kf-diamond absolute top-2 w-2 h-2 rotate-45 border cursor-pointer transition-colors ${isSelected ? 'bg-white scale-125 z-10' : 'hover:bg-white z-0'}`}
                                                                style={isSelected
                                                                    ? { borderColor: accentColor, left: `calc(${(kf.time / activeComp.duration) * 100}% - 4px)` }
                                                                    : { backgroundColor: accentColor, borderColor: '#2d2d30', left: `calc(${(kf.time / activeComp.duration) * 100}% - 4px)` }
                                                                }
                                                                onMouseDown={(e) => handleKeyframeInteraction(e, track, propKey, kf)}
                                                                onContextMenu={(e) => {
                                                                    e.preventDefault(); e.stopPropagation();
                                                                    if (!isSelected) setSelectedKeyframes([{ trackId: track.id, propKey, keyframeId: kf.id }]);
                                                                    setContextMenu({
                                                                        x: e.clientX, y: e.clientY,
                                                                        options: [
                                                                            { label: '  Easy Ease (Bezier)', onClick: () => setKeyframeEasing('bezier') },
                                                                            { label: '  Linear', onClick: () => setKeyframeEasing('linear') },
                                                                            { label: '  Hold', onClick: () => setKeyframeEasing('hold') }
                                                                        ]
                                                                    });
                                                                }}
                                                            ></div>
                                                        )
                                                    })
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            </div>

            {/* Transport Bar */}
            <div className="h-8 bg-ae-surface border-t border-ae-border flex items-center px-3 gap-1.5 shrink-0 relative z-20 select-none">
                <div className="flex items-center gap-0.5">
                    <button
                        className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors text-xs"
                        title="Go to Start (Home)" onClick={() => setCurrentTime(0)}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" /></svg>
                    </button>
                    <button
                        className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors text-xs"
                        title="Previous Frame (Page Up)" onClick={() => activeComp && setCurrentTime(Math.max(0, currentTime - (1 / 30)))}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z" /></svg>
                    </button>
                    <button
                        className="w-7 h-7 flex items-center justify-center rounded-full bg-ae-accent/10 border border-ae-accent/30 text-ae-accent hover:bg-ae-accent hover:text-white hover:border-ae-accent transition-all text-sm shadow-sm"
                        title="Play/Pause (Space)" onClick={() => setIsPlaying(!isPlaying)}
                    >
                        {isPlaying ? (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" /></svg>
                        ) : (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                        )}
                    </button>
                    <button
                        className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors text-xs"
                        title="Next Frame (Page Down)" onClick={() => activeComp && setCurrentTime(Math.min(activeComp.duration, currentTime + (1 / 30)))}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6 1.41-1.41z" /></svg>
                    </button>
                    <button
                        className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors text-xs"
                        title="Go to End (End)" onClick={() => activeComp && setCurrentTime(activeComp.duration)}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" /></svg>
                    </button>
                </div>
                <div className="w-px h-4 bg-ae-border mx-1 shrink-0" />
                <div className="flex items-center gap-1 font-mono text-[11px]">
                    <span className="text-ae-text tabular-nums tracking-wide">{formatTime(currentTime)}</span>
                    <span className="text-ae-muted/50">/</span>
                    <span className="text-ae-muted tabular-nums">{activeComp ? formatTime(activeComp.duration) : '00:00:00:00'}</span>
                </div>
                <div className="w-px h-4 bg-ae-border mx-1 shrink-0" />
                {activeComp && <span className="text-[10px] text-ae-muted/60 border border-ae-border/50 rounded px-1.5 py-px select-none">{activeComp.fps || 30} fps</span>}
                <div className="flex-1" />
                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-ae-muted/60 tabular-nums w-8 text-right">{zoom}px</span>
                    <button
                        className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors text-sm leading-none"
                        onClick={() => setZoom(Math.max(10, zoom - 50))}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13H5v-2h14v2z" /></svg>
                    </button>
                    <input
                        type="range" min="10" max="3000" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}
                        className="w-24 accent-ae-accent h-1" style={{ accentColor: 'var(--ae-accent, #2D8CFF)' }}
                    />
                    <button
                        className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors text-sm leading-none"
                        onClick={() => setZoom(Math.min(3000, zoom + 50))}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" /></svg>
                    </button>
                    <button className="ml-1 text-[10px] px-1.5 py-px border border-ae-border/50 rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors" onClick={() => setZoom(100)} title="Reset zoom">Fit</button>
                </div>
            </div>
        </div>
    )
}