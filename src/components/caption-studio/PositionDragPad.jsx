import React, { useRef, useEffect } from 'react'

export default function PositionDragPad({
    compWidth = 1920,
    compHeight = 1080,
    position = [960, 950],
    isMixed = false,
    onChange, // (pos, shouldCommit) => void
}) {
    const padRef = useRef(null)
    const isDraggingRef = useRef(false)
    const activeListenersRef = useRef(null)

    // Guard against a drag that's still in progress when this pad unmounts
    // (e.g. the user closes the modal or switches tabs mid-drag) — without this,
    // the window-level listeners keep firing with stale onChange/props.
    useEffect(() => {
        return () => {
            if (activeListenersRef.current) {
                const { move, up } = activeListenersRef.current
                window.removeEventListener('pointermove', move)
                window.removeEventListener('pointerup', up)
                window.removeEventListener('pointercancel', up)
                activeListenersRef.current = null
                isDraggingRef.current = false
            }
        }
    }, [])

    const posX = position?.[0] ?? compWidth / 2
    const posY = position?.[1] ?? compHeight / 2

    // Compute normalized coordinates (0..1)
    const normX = Math.max(0, Math.min(1, posX / compWidth))
    const normY = Math.max(0, Math.min(1, posY / compHeight))

    const handlePointerDown = (e) => {
        e.preventDefault()
        e.stopPropagation()
        isDraggingRef.current = true

        const pad = padRef.current
        if (!pad) return

        const updateFromEvent = (evt, isEnd = false) => {
            const rect = pad.getBoundingClientRect()
            const clickX = Math.max(0, Math.min(rect.width, evt.clientX - rect.left))
            const clickY = Math.max(0, Math.min(rect.height, evt.clientY - rect.top))

            const targetX = Math.round((clickX / rect.width) * compWidth)
            const targetY = Math.round((clickY / rect.height) * compHeight)

            if (onChange) {
                onChange([targetX, targetY], isEnd)
            }
        }

        updateFromEvent(e, false)

        const handlePointerMove = (evt) => {
            if (!isDraggingRef.current) return
            evt.preventDefault()
            updateFromEvent(evt, false)
        }

        const handlePointerUp = (evt) => {
            if (!isDraggingRef.current) return
            isDraggingRef.current = false
            updateFromEvent(evt, true)
            window.removeEventListener('pointermove', handlePointerMove)
            window.removeEventListener('pointerup', handlePointerUp)
            window.removeEventListener('pointercancel', handlePointerUp)
            activeListenersRef.current = null
        }

        activeListenersRef.current = { move: handlePointerMove, up: handlePointerUp }
        window.addEventListener('pointermove', handlePointerMove)
        window.addEventListener('pointerup', handlePointerUp)
        window.addEventListener('pointercancel', handlePointerUp)
    }

    return (
        <div className="flex flex-col items-center justify-center p-3 bg-black/40 border border-ae-border rounded-lg">
            <div className="text-[10px] text-ae-muted mb-2 font-medium flex items-center justify-between w-full">
                <span>Interactive Placement Pad</span>
                <span className="font-mono text-ae-accent/80">{compWidth} × {compHeight}</span>
            </div>

            <div
                ref={padRef}
                onPointerDown={handlePointerDown}
                className="relative w-full max-w-[280px] bg-[#0c0d10] border border-white/10 rounded overflow-hidden shadow-inner cursor-crosshair select-none touch-none"
                style={{
                    aspectRatio: `${compWidth} / ${compHeight}`
                }}
            >
                {/* Center crosshairs */}
                <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/5 pointer-events-none" />
                <div className="absolute top-1/2 left-0 right-0 h-px bg-white/5 pointer-events-none" />

                {/* Safe title zone outline (80% and 90%) */}
                <div className="absolute inset-[5%] border border-dashed border-white/5 pointer-events-none rounded-sm" />
                <div className="absolute inset-[10%] border border-white/10 pointer-events-none rounded-sm" />

                {/* Draggable position indicator dot */}
                <div
                    className={`absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-transform pointer-events-none flex items-center justify-center shadow-lg ${
                        isMixed
                            ? 'bg-amber-400/80 border-white shadow-amber-500/50'
                            : 'bg-ae-accent border-white shadow-ae-accent/60'
                    }`}
                    style={{
                        left: `${normX * 100}%`,
                        top: `${normY * 100}%`,
                    }}
                >
                    <div className="w-1 h-1 bg-black rounded-full" />
                </div>
            </div>

            <div className="text-[10px] text-ae-muted mt-2 text-center">
                Click or drag dot to position subtitles inside the canvas frame
            </div>
        </div>
    )
}
