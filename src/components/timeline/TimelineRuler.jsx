/**
 * TimelineRuler.jsx
 * Renders the top time ruler and the work-area overlay bar.
 */
import React from 'react'
import useStore from '../../store/useStore'

const formatRulerLabel = (t, showFrames) => {
    const EPSILON = 0.001
    if (Math.abs(t) < EPSILON) return '0s'
    if (showFrames && Math.abs(t % 1) > EPSILON) {
        const s = Math.floor(t)
        const f = Math.round((t % 1) * 30).toString().padStart(2, '0')
        if (s > 0) return `${s}s ${f}f`
        return `${f}f`
    }
    if (t >= 60 && Math.abs(t % 60) < EPSILON) return `${Math.floor(t / 60).toString().padStart(2, '0')}m`
    const m = Math.floor(t / 60)
    const s = Math.floor(t % 60).toString().padStart(2, '0')
    if (m > 0) return s === '00' ? `${m.toString().padStart(2, '0')}m` : `${m.toString().padStart(2, '0')}m ${s}s`
    return `${s}s`
}

export default function TimelineRuler({
    activeComp, zoom, scrollLeft, rulerRef, trackAreaWidth,
    handleRulerMouseDown, handleWorkAreaInteraction
}) {
    const accentColor = useStore(s => s.accentColor)
    const workArea    = useStore(s => s.workArea)

    const renderTicks = () => {
        if (!activeComp) return null
        let majorInterval = 1, minorInterval = 0.5, showFrames = false
        if (zoom < 10) { majorInterval = 60; minorInterval = 10 }
        else if (zoom < 25) { majorInterval = 30; minorInterval = 5 }
        else if (zoom < 150) { majorInterval = 5; minorInterval = 1 }
        else if (zoom < 300) { majorInterval = 1; minorInterval = 0.5 }
        else if (zoom < 500) { majorInterval = 1; minorInterval = 1 / 30; showFrames = true }
        else { majorInterval = 0.5; minorInterval = 1 / 30; showFrames = true }

        const ticks = []
        const visibleStart = scrollLeft / zoom
        const visibleEnd   = visibleStart + (trackAreaWidth / zoom)
        const startT       = Math.max(0, Math.floor(visibleStart / majorInterval) * majorInterval)
        const endT         = Math.min(activeComp.duration, Math.ceil(visibleEnd / majorInterval) * majorInterval)

        for (let t = startT; t <= endT + 0.001; t += minorInterval) {
            const isMajor = (t % majorInterval) < 0.001 || (majorInterval - (t % majorInterval)) < 0.001
            const leftPct = (t / activeComp.duration) * 100
            if (isMajor) {
                ticks.push(
                    <React.Fragment key={t}>
                        <span className="absolute -translate-x-1/2 bottom-2" style={{ left: `${leftPct}%`, color: accentColor + '99' }}>
                            {formatRulerLabel(t, showFrames)}
                        </span>
                        <div className="absolute bottom-0 w-px bg-ae-muted" style={{ left: `${leftPct}%`, height: '8px' }} />
                    </React.Fragment>
                )
            } else {
                ticks.push(
                    <div key={t} className="absolute bottom-0 w-px bg-ae-muted/50" style={{ left: `${leftPct}%`, height: '4px' }} />
                )
            }
        }
        return ticks
    }

    const renderWorkArea = () => {
        if (!activeComp) return null
        const wStart = Math.min(workArea[0], activeComp.duration)
        const wEnd   = Math.max(wStart + 0.1, Math.min(workArea[1] > 0 ? workArea[1] : activeComp.duration, activeComp.duration))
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
        )
    }

    return (
        <div className="flex-1 overflow-hidden" ref={rulerRef}>
            <div
                className="h-full relative min-w-full flex flex-col"
                style={{ width: `${activeComp ? activeComp.duration * zoom : 0}px` }}
            >
                <div className="flex-1 w-full relative flex text-2xs text-ae-muted cursor-ew-resize" style={{ fontSize: '9px' }} onMouseDown={handleRulerMouseDown}>
                    {renderTicks()}
                </div>
                {renderWorkArea()}
            </div>
        </div>
    )
}
