import React, { useEffect, useRef, useState } from 'react'
import useStore from '../store/useStore'
import { useTimelineHandlers } from './timeline/useTimelineHandlers'
import { Scissors, Minimize2 } from 'lucide-react'
import TimelineTransport from './timeline/TimelineTransport'
import TimelineRuler from './timeline/TimelineRuler'
import TimelineTrackHeader from './timeline/TimelineTrackHeader'
import TimelineTrackArea from './timeline/TimelineTrackArea'

function PlayheadOverlay({ activeComp, zoom, scrollLeft, playheadRef, handleRulerMouseDown }) {
    const currentTime = useStore(state => state.currentTime)
    const accentColor = useStore(state => state.accentColor)
    if (!activeComp) return null

    return (
        <div className="absolute top-0 bottom-0 pointer-events-none z-[60] flex overflow-visible" style={{ left: 0, right: 0 }}>
            <div className="w-[380px] shrink-0 h-full border-r border-transparent" />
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
                            {currentTime.toFixed(2)}s
                        </div>
                        <div className="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[6px]" style={{ borderTopColor: accentColor }} />
                    </div>
                </div>
            </div>
        </div>
    )
}

export default function Timeline() {
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const assets = useStore(state => state.assets)
    const openCompositions = useStore(state => state.openCompositions)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const setActiveCompositionId = useStore(state => state.setActiveCompositionId)
    const closeComposition = useStore(state => state.closeComposition)
    
    // Extracted state for playback and view
    const accentColor = useStore(state => state.accentColor)
    const zoom = useStore(state => state.zoom)
    const trackRowHeight = useStore(state => state.trackRowHeight || 40)
    const setTrackRowHeight = useStore(state => state.setTrackRowHeight)
    const rippleTrimEnabled = useStore(state => state.rippleTrimEnabled)
    const toggleRippleTrim = useStore(state => state.toggleRippleTrim)
    const removeAllGaps = useStore(state => state.removeAllGaps)
    const tickTime = useStore(state => state.tickTime)
    const selectedClip = useStore(state => state.selectedClip)
    const selectedTrack = useStore(state => state.selectedTrack)
    const selectedKeyframes = useStore(state => state.selectedKeyframes)
    const setSelectedKeyframes = useStore(state => state.setSelectedKeyframes)
    const workArea = useStore(state => state.workArea)

    // Deselect keyframes when clicking anywhere away from keyframes
    useEffect(() => {
        if (!selectedKeyframes || selectedKeyframes.length === 0) return;
        const handleGlobalMouseDown = (e) => {
            if (e.target.closest('.kf-diamond')) return;
            if (e.target.closest('.fixed')) return;
            setSelectedKeyframes([]);
        };
        window.addEventListener('mousedown', handleGlobalMouseDown);
        return () => window.removeEventListener('mousedown', handleGlobalMouseDown);
    }, [selectedKeyframes, setSelectedKeyframes]);

    // Local UI state
    const [marquee, setMarquee] = useState(null)
    const [scrollLeft, setScrollLeft] = useState(0)
    const [trackAreaWidth, setTrackAreaWidth] = useState(2000)

    // Refs
    const trackAreaRef = useRef(null)
    const rulerRef = useRef(null)
    const headersRef = useRef(null)
    const playheadRef = useRef(null)
    const trackRefs = useRef({})

    // Initialize custom hook with all event handlers
    const handlers = useTimelineHandlers({
        activeComp, zoom, workArea, selectedKeyframes, 
        trackAreaRef, rulerRef, trackRefs
    })

    // Playback loop (UI updates only, global time ticked by App.jsx)
    useEffect(() => {
        // Only run loop if playing
        const state = useStore.getState();
        if (!state.isPlaying || !activeComp) return;
        
        let rafId;
        
        const loop = () => {
            // Auto-scroll timeline to keep needle in view during playback
            if (trackAreaRef.current) {
                const currentState = useStore.getState();
                const needleX = currentState.currentTime * currentState.zoom;
                const containerWidth = trackAreaRef.current.clientWidth;
                const currentScroll = trackAreaRef.current.scrollLeft;
                
                if (needleX > currentScroll + containerWidth * 0.9 || needleX < currentScroll) {
                    trackAreaRef.current.scrollLeft = Math.max(0, needleX - containerWidth * 0.1);
                }
            }
            rafId = requestAnimationFrame(loop);
        }
        rafId = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(rafId);
    }, [useStore(state => state.isPlaying), activeComp?.id]);

    // Scroll synchronization
    const handleScroll = (e) => {
        const left = e.target.scrollLeft
        const top = e.target.scrollTop
        setScrollLeft(left)
        if (rulerRef.current) rulerRef.current.scrollLeft = left
        if (headersRef.current) headersRef.current.scrollTop = top
        if (playheadRef.current) playheadRef.current.style.transform = `translateX(-${left}px)`
    }

    const handleWheel = React.useCallback((e) => {
        if (e.shiftKey && trackAreaRef.current) {
            e.preventDefault()
            trackAreaRef.current.scrollLeft += e.deltaY
            return
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
            // Normal vertical scrolling: if scrolling over headers panel (which has overflow-hidden), manually update trackAreaRef.scrollTop
            if (headersRef.current && (headersRef.current === e.target || headersRef.current.contains(e.target))) {
                e.preventDefault()
                if (trackAreaRef.current) {
                    trackAreaRef.current.scrollTop += e.deltaY
                }
            }
            return
        }
        e.preventDefault()
        const factor = e.deltaY > 0 ? 0.85 : 1.15
        const currentZoom = useStore.getState().zoom
        const currentTime = useStore.getState().currentTime
        const newZoom = Math.max(10, Math.min(3000, Math.round(currentZoom * factor)))

        if (trackAreaRef.current) {
            const containerWidth = trackAreaRef.current.clientWidth || 800
            const currentScrollLeft = trackAreaRef.current.scrollLeft
            const needleX = currentTime * currentZoom
            const needleScreenX = needleX - currentScrollLeft

            useStore.getState().setZoom(newZoom)

            // Keep needle at exact same screen X position (or centered if off-screen)
            let targetScrollLeft;
            if (needleScreenX >= 0 && needleScreenX <= containerWidth) {
                targetScrollLeft = (currentTime * newZoom) - needleScreenX
            } else {
                targetScrollLeft = (currentTime * newZoom) - (containerWidth / 2)
            }

            const clampedScroll = Math.max(0, targetScrollLeft)
            trackAreaRef.current.scrollLeft = clampedScroll
            if (rulerRef.current) rulerRef.current.scrollLeft = clampedScroll
            if (playheadRef.current) playheadRef.current.style.transform = `translateX(-${clampedScroll}px)`
        } else {
            useStore.getState().setZoom(newZoom)
        }
    }, []);

    useEffect(() => {
        const trackAreaEl = trackAreaRef.current;
        const headersEl = headersRef.current;
        if (trackAreaEl) trackAreaEl.addEventListener('wheel', handleWheel, { passive: false });
        if (headersEl) headersEl.addEventListener('wheel', handleWheel, { passive: false });
        return () => {
            if (trackAreaEl) trackAreaEl.removeEventListener('wheel', handleWheel);
            if (headersEl) headersEl.removeEventListener('wheel', handleWheel);
        };
    }, [handleWheel, activeComp]);

    // Sync width for ruler rendering
    useEffect(() => {
        if (!trackAreaRef.current) return
        const ro = new ResizeObserver((entries) => {
            setTrackAreaWidth(entries[0].contentRect.width)
        })
        ro.observe(trackAreaRef.current)
        return () => ro.disconnect()
    }, [])

    useEffect(() => {
        const handleGlobalTimelineZoom = (e) => {
            const { delta } = e.detail;
            const currentZoom = useStore.getState().zoom;
            const newZoom = Math.max(10, Math.min(3000, Math.round(currentZoom * delta)));
            
            if (trackAreaRef.current) {
                const containerWidth = trackAreaRef.current.clientWidth || 800;
                const currentTime = useStore.getState().currentTime;
                const currentScrollLeft = trackAreaRef.current.scrollLeft;
                const needleX = currentTime * currentZoom;
                const needleScreenX = needleX - currentScrollLeft;

                useStore.getState().setZoom(newZoom);
                let targetScrollLeft;
                if (needleScreenX >= 0 && needleScreenX <= containerWidth) {
                    targetScrollLeft = (currentTime * newZoom) - needleScreenX;
                } else {
                    targetScrollLeft = (currentTime * newZoom) - (containerWidth / 2);
                }
                const clampedScroll = Math.max(0, targetScrollLeft);
                trackAreaRef.current.scrollLeft = clampedScroll;
                if (rulerRef.current) rulerRef.current.scrollLeft = clampedScroll;
                if (playheadRef.current) playheadRef.current.style.transform = `translateX(-${clampedScroll}px)`;
            } else {
                useStore.getState().setZoom(newZoom);
            }
        };

        window.addEventListener('timeline-zoom', handleGlobalTimelineZoom);
        return () => window.removeEventListener('timeline-zoom', handleGlobalTimelineZoom);
    }, []);

    return (
        <div className="flex flex-col h-full w-full relative border-t border-ae-border bg-ae-panel overflow-hidden timeline-container-custom">
            {/* Composition Tabs */}
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center shrink-0 overflow-x-auto panel-header">
                {openCompositions.map(compId => {
                    const comp = assets.find(a => a.id === compId)
                    if (!comp) return null
                    const isActive = activeComp?.id === compId
                    return (
                        <div
                            key={compId}
                            onClick={() => setActiveCompositionId(compId)}
                            className={`flex items-center gap-1.5 px-3 h-full border-r border-ae-border cursor-pointer transition-colors ${isActive ? 'bg-ae-active text-white' : 'bg-ae-surface text-ae-muted hover:text-ae-text'}`}
                        >
                            <span></span>
                            <span className="text-2xs truncate max-w-[120px]">{comp.name}</span>
                            <button className="hover:text-red-400 ml-1 text-xs font-bold" onClick={(e) => { e.stopPropagation(); closeComposition(compId) }}>×</button>
                        </div>
                    )
                })}
                {openCompositions.length === 0 && (
                    <div className="px-3 text-2xs text-ae-muted italic cursor-default">No open timeline</div>
                )}
            </div>

            {/* Ruler Row */}
            <div 
                className="h-8 bg-ae-ruler border-b border-ae-border relative flex items-end overflow-hidden shrink-0"
                onMouseDownCapture={() => {
                    if (useStore.getState().isPlaying) {
                        useStore.getState().setIsPlaying(false)
                    }
                }}
            >
                <div className="w-[380px] bg-ae-panel border-r border-ae-border h-full shrink-0 flex items-center justify-between px-2 text-[10px] text-ae-muted">
                    {activeComp ? (
                        <div className="flex items-center gap-1.5">
                            <button
                                className={`p-1 rounded transition-colors border ${activeComp.motionBlurEnabled ? 'text-white' : 'text-ae-muted border-transparent hover:bg-white/10 hover:text-white'}`}
                                style={activeComp.motionBlurEnabled ? { backgroundColor: accentColor, borderColor: accentColor } : {}}
                                onClick={() => { useStore.getState().commitHistory(); useStore.getState().updateActiveComposition(c => ({ ...c, motionBlurEnabled: !c.motionBlurEnabled })) }}
                                title="Enable Global Motion Blur"
                            >
                                <svg width="12" height="12" viewBox="0 0 24 24"><circle cx="8" cy="12" r="4" fill="currentColor" opacity="0.5" /><circle cx="12" cy="12" r="4" fill="currentColor" opacity="0.7" /><circle cx="16" cy="12" r="4" fill="currentColor" /></svg>
                            </button>
                            <span className="truncate font-semibold text-ae-text">Switches</span>
                        </div>
                    ) : <div />}

                    {/* Track Row Height Presets & Ripple Trim Controls */}
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => toggleRippleTrim()}
                            title="Ripple Trim Mode — Shifts later clips on the track automatically when trimming"
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-1 transition-colors border ${
                                rippleTrimEnabled
                                    ? 'bg-amber-500 text-black border-amber-400'
                                    : 'text-ae-muted border-ae-border/60 hover:text-white hover:bg-white/10'
                            }`}
                        >
                            <Scissors size={10} className="transform -scale-x-100" />
                            <span>Ripple Trim</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => removeAllGaps()}
                            title="Remove All Gaps — Shifts clips to close gaps across all non-locked tracks in the composition"
                            className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-1 text-ae-muted border border-ae-border/60 hover:text-white hover:bg-white/10 transition-colors"
                        >
                            <Minimize2 size={10} className="text-amber-400" />
                            <span>Remove All Gaps</span>
                        </button>

                        <div className="flex items-center gap-1 bg-black/40 px-1.5 py-0.5 rounded border border-ae-border/60">
                            <span className="text-[9px] text-ae-muted font-mono">Row:</span>
                            {[
                                { label: 'S', height: 24, title: 'Small row height (24px)' },
                                { label: 'M', height: 40, title: 'Medium row height (40px)' },
                                { label: 'L', height: 64, title: 'Large row height (64px)' }
                            ].map(preset => (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => setTrackRowHeight(preset.height)}
                                    title={preset.title}
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold transition-colors ${
                                        trackRowHeight === preset.height
                                            ? 'bg-ae-accent text-white'
                                            : 'text-ae-muted hover:text-white hover:bg-white/10'
                                    }`}
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
                <TimelineRuler 
                    activeComp={activeComp} zoom={zoom} scrollLeft={scrollLeft} rulerRef={rulerRef} trackAreaWidth={trackAreaWidth}
                    handleRulerMouseDown={handlers.handleRulerMouseDown}
                    handleWorkAreaInteraction={handlers.handleWorkAreaInteraction}
                />
            </div>

            {/* Main Tracks Area */}
            <div 
                className="flex-1 flex relative min-h-0 overflow-visible"
                onMouseDownCapture={() => {
                    if (useStore.getState().isPlaying) {
                        useStore.getState().setIsPlaying(false)
                    }
                }}
            >
                <PlayheadOverlay 
                    activeComp={activeComp} zoom={zoom} scrollLeft={scrollLeft} 
                    playheadRef={playheadRef} handleRulerMouseDown={handlers.handleRulerMouseDown} 
                />

                <TimelineTrackHeader 
                    activeComp={activeComp} selectedTrack={selectedTrack} headersRef={headersRef}
                    handleTrackContextMenu={handlers.handleTrackContextMenu}
                />

                <TimelineTrackArea 
                    activeComp={activeComp} zoom={zoom} selectedClip={selectedClip} 
                    selectedTrack={selectedTrack} selectedKeyframes={selectedKeyframes} 
                    trackAreaRef={trackAreaRef} trackRefs={trackRefs}
                    handleAssetDrop={handlers.handleAssetDrop} handleScroll={handleScroll} handleWheel={handleWheel} 
                    handleMarqueeStart={(e) => handlers.handleMarqueeStart(e, setMarquee)}
                    handleClipInteraction={handlers.handleClipInteraction}
                    handleKeyframeInteraction={handlers.handleKeyframeInteraction}
                    handleEmptyAreaContextMenu={handlers.handleEmptyAreaContextMenu}
                />

                {/* Marquee box */}
                {marquee && (
                    <div className="fixed border border-blue-400 bg-blue-400/20 pointer-events-none z-[100]" style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }} />
                )}
            </div>

            <TimelineTransport activeComp={activeComp} />
        </div>
    )
}