import React, { useEffect, useRef, useState } from 'react'
import useStore from '../store/useStore'
import { useTimelineHandlers } from './timeline/useTimelineHandlers'
import TimelineTransport from './timeline/TimelineTransport'
import TimelineRuler from './timeline/TimelineRuler'
import TimelineTrackHeader from './timeline/TimelineTrackHeader'
import TimelineTrackArea from './timeline/TimelineTrackArea'
import useResize from '../hooks/useResize'
import { formatTimecode } from '../utils'
import { Settings, X } from 'lucide-react'

function LayerPanelResizeHandle() {
    const layerPanelWidth = useStore(state => state.timelineLayerPanelWidth)
    const setTimelineLayerPanelWidth = useStore(state => state.setTimelineLayerPanelWidth)
    const startWidthRef = useRef(layerPanelWidth)
    const { onMouseDown } = useResize({
        direction: 'horizontal',
        onResize: (delta) => setTimelineLayerPanelWidth(startWidthRef.current + delta)
    })

    return (
        <div
            className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 cursor-col-resize z-[61] hover:bg-ae-accent/60 active:bg-ae-accent transition-colors"
            style={{ left: `${layerPanelWidth}px` }}
            title="Drag to resize the layer panel"
            onMouseDown={(e) => {
                startWidthRef.current = layerPanelWidth
                onMouseDown(e)
            }}
            onDoubleClick={() => setTimelineLayerPanelWidth(null)}
        />
    )
}

function CurrentTimeDisplay({ activeComp }) {
    const currentTime = useStore(state => state.currentTime)
    const accentColor = useStore(state => state.accentColor)
    if (!activeComp) return null
    const fps = activeComp.fps || 30
    return (
        <div className="flex flex-col justify-center leading-none select-none">
            <span className="font-mono text-sm font-semibold tabular-nums" style={{ color: accentColor }}>
                {formatTimecode(currentTime, fps)}
            </span>
            <span className="font-mono text-[9px] text-ae-muted tabular-nums mt-0.5">
                {Math.round(currentTime * fps).toString().padStart(5, '0')} ({fps} fps)
            </span>
        </div>
    )
}

function PlayheadOverlay({ activeComp, zoom, scrollLeft, handleRulerMouseDown }) {
    const currentTime = useStore(state => state.currentTime)
    const accentColor = useStore(state => state.accentColor)
    const layerPanelWidth = useStore(state => state.timelineLayerPanelWidth)
    if (!activeComp) return null

    const playheadPx = currentTime * zoom - scrollLeft;
    // Hide needle if it has scrolled past the left edge of the visible track area
    if (playheadPx < -6) return null;

    return (
        <div className="absolute top-0 bottom-0 pointer-events-none z-[60] flex overflow-visible" style={{ left: 0, right: 0 }}>
            <div className="shrink-0 h-full border-r border-transparent" style={{ width: `${layerPanelWidth}px` }} />
            <div className="flex-1 relative h-full overflow-visible">
                <div
                    className="absolute top-0 bottom-0 w-px z-[60] pointer-events-none"
                    style={{ backgroundColor: accentColor, left: `${playheadPx}px` }}
                >
                    <svg
                        className="absolute -top-[22px] -translate-x-1/2 cursor-ew-resize pointer-events-auto drop-shadow"
                        width="11" height="12" viewBox="0 0 11 12"
                        onMouseDown={handleRulerMouseDown}
                    >
                        <path d="M0 0H11V7L5.5 12L0 7Z" fill={accentColor} />
                    </svg>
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
    const layerPanelWidth = useStore(state => state.timelineLayerPanelWidth)
    const zoom = useStore(state => state.zoom)
    const selectedClip = useStore(state => state.selectedClip)
    const selectedTrack = useStore(state => state.selectedTrack)
    const selectedKeyframes = useStore(state => state.selectedKeyframes)
    const workArea = useStore(state => state.workArea)
    const isPlaying = useStore(state => state.isPlaying)

    // Local UI state
    const [marquee, setMarquee] = useState(null)
    const [scrollLeft, setScrollLeft] = useState(0)
    const [trackAreaWidth, setTrackAreaWidth] = useState(2000)

    // Refs
    const trackAreaRef = useRef(null)
    const rulerRef = useRef(null)
    const headersRef = useRef(null)
    const trackRefs = useRef({})

    // Initialize custom hook with all event handlers
    const handlers = useTimelineHandlers({
        activeComp, zoom, workArea, selectedKeyframes, 
        trackAreaRef, rulerRef, trackRefs
    })

    // Playback loop (UI updates only, global time ticked by App.jsx)
    const activeCompId = activeComp?.id

    useEffect(() => {
        if (!isPlaying || !activeCompId) return;
        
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
    }, [isPlaying, activeCompId]);

    // Scroll synchronization
    const handleScroll = (e) => {
        const left = e.target.scrollLeft
        const top = e.target.scrollTop
        setScrollLeft(left)
        if (rulerRef.current) rulerRef.current.scrollLeft = left
        if (headersRef.current) headersRef.current.scrollTop = top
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
                            onContextMenu={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                useStore.getState().setContextMenu({
                                    x: e.clientX, y: e.clientY,
                                    options: [
                                        {
                                            label: 'Composition Settings...',
                                            icon: <Settings size={14} />,
                                            onClick: () => useStore.getState().setEditingCompId(compId)
                                        },
                                        {
                                            label: 'Close Composition',
                                            icon: <X size={14} />,
                                            onClick: () => closeComposition(compId)
                                        }
                                    ]
                                })
                            }}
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
                className="h-9 bg-ae-ruler border-b border-ae-border relative flex items-end overflow-hidden shrink-0"
                onMouseDownCapture={() => {
                    if (useStore.getState().isPlaying) {
                        useStore.getState().setIsPlaying(false)
                    }
                }}
            >
                <div className="bg-ae-panel border-r border-ae-border h-full shrink-0 flex items-center px-3" style={{ width: `${layerPanelWidth}px` }}>
                    <CurrentTimeDisplay activeComp={activeComp} />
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
                <LayerPanelResizeHandle />
                <PlayheadOverlay 
                    activeComp={activeComp} zoom={zoom} scrollLeft={scrollLeft}
                    handleRulerMouseDown={handlers.handleRulerMouseDown}
                />

                <TimelineTrackHeader 
                    activeComp={activeComp} selectedTrack={selectedTrack} headersRef={headersRef}
                    handleTrackContextMenu={handlers.handleTrackContextMenu}
                />

                <TimelineTrackArea 
                    activeComp={activeComp} zoom={zoom} selectedClip={selectedClip} 
                    selectedTrack={selectedTrack} selectedKeyframes={selectedKeyframes} 
                    trackAreaRef={trackAreaRef} trackRefs={trackRefs}
                    handleAssetDrop={handlers.handleAssetDrop} handleScroll={handleScroll}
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