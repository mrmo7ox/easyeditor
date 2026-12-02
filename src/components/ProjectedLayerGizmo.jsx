import React from 'react'
import { getProjectedCorners } from '../hooks/layerScreenProjection'

const HANDLE_SIZE = 10

const getHandleCursor = (dx, dy) => {
    const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 180
    if (angle < 22.5 || angle >= 157.5) return 'cursor-ew-resize'
    if (angle < 67.5) return 'cursor-nwse-resize'
    if (angle < 112.5) return 'cursor-ns-resize'
    return 'cursor-nesw-resize'
}

export default function ProjectedLayerGizmo({ mapper, bounds, anchor, color, viewZoom, compW, compH, onMove, onScale, onRotate }) {
    const corners = getProjectedCorners(mapper, bounds)
    if (corners.length === 0) return null

    const midX = (bounds.left + bounds.right) / 2
    const midY = (bounds.top + bounds.bottom) / 2
    const localHandles = [
        [bounds.left, bounds.top], [bounds.right, bounds.top], [bounds.right, bounds.bottom], [bounds.left, bounds.bottom],
        [midX, bounds.top], [midX, bounds.bottom], [bounds.left, midY], [bounds.right, midY],
    ]
    const center = mapper(midX, midY) || corners[0]
    const anchorPoint = mapper(anchor[0], anchor[1])
    const strokeW = 1.5 / viewZoom
    const hs = HANDLE_SIZE / viewZoom
    const polygon = corners.map(c => `${c.x},${c.y}`).join(' ')

    return (
        <svg className="absolute inset-0 overflow-visible pointer-events-none" width={compW} height={compH} style={{ position: 'absolute', top: 0, left: 0 }}>
            <g style={{ pointerEvents: 'auto' }}>
                <polygon points={polygon} fill="transparent" className="cursor-move" style={{ pointerEvents: 'all' }} onMouseDown={onMove} />
                <polygon
                    points={polygon}
                    fill="none"
                    stroke={color}
                    strokeWidth={strokeW * 1.5}
                    style={{ filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.5))', pointerEvents: 'none' }}
                />
                {localHandles.map(([lx, ly], i) => {
                    const point = mapper(lx, ly)
                    if (!point) return null
                    const cursorClass = getHandleCursor(point.x - center.x, point.y - center.y)
                    const awayX = Math.sign(point.x - center.x || 1)
                    const awayY = Math.sign(point.y - center.y || 1)
                    return (
                        <g key={i}>
                            {i < 4 && (
                                <circle
                                    cx={point.x + awayX * hs * 1.5} cy={point.y + awayY * hs * 1.5} r={hs * 2}
                                    fill="transparent"
                                    className="cursor-rotate-custom"
                                    style={{ pointerEvents: 'all' }}
                                    onMouseDown={onRotate}
                                />
                            )}
                            <rect
                                x={point.x - hs / 2} y={point.y - hs / 2} width={hs} height={hs} rx={2 / viewZoom}
                                fill="#FFF" stroke={color} strokeWidth={strokeW}
                                className={cursorClass}
                                style={{ pointerEvents: 'all', filter: 'drop-shadow(0px 1px 3px rgba(0,0,0,0.5))' }}
                                onMouseDown={(e) => onScale(e, cursorClass, i, { x: lx, y: ly })}
                            />
                        </g>
                    )
                })}
                {anchorPoint && (
                    <>
                        <circle cx={anchorPoint.x} cy={anchorPoint.y} r={hs * 0.5} fill="none" stroke={color} strokeWidth={strokeW * 1.5} className="cursor-move" style={{ pointerEvents: 'all' }} onMouseDown={onMove} />
                        <circle cx={anchorPoint.x} cy={anchorPoint.y} r={hs * 0.2} fill={color} className="cursor-move" style={{ pointerEvents: 'all' }} onMouseDown={onMove} />
                    </>
                )}
            </g>
        </svg>
    )
}
