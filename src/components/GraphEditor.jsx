import React, { useState } from 'react'
import useStore from '../store/useStore'

export default function InlineGraphEditor({ track, propKey, idx = null, activeComp }) {
    const zoom = useStore(state => state.zoom)
    const selectedKeyframes = useStore(state => state.selectedKeyframes)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const setSelectedKeyframes = useStore(state => state.setSelectedKeyframes)

    if (!activeComp || !track || !propKey) return null;

    const propData = track.transform[propKey];

    if (!propData || !propData.keyframes || propData.keyframes.length === 0) {
        return (
            <div className="absolute inset-0 z-10 flex items-center justify-center text-ae-muted text-xs text-center p-4">
                Add keyframes to this property to use the Graph Editor.
            </div>
        )
    }

    const kfs = [...propData.keyframes].sort((a, b) => a.time - b.time);
    let minVal = Infinity, maxVal = -Infinity;

    kfs.forEach(kf => {
        let v;
        if (Array.isArray(kf.value)) {
            v = idx !== null ? kf.value[idx] : kf.value[0];
        } else {
            v = kf.value;
        }
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
    });

    if (minVal === maxVal) {
        minVal -= 10;
        maxVal += 10;
    }

    const range = maxVal - minVal;

    const getX = (time) => (time / activeComp.duration) * 1000;
    const getY = (val) => {
        let v;
        if (Array.isArray(val)) {
            v = idx !== null ? val[idx] : val[0];
        } else {
            v = val;
        }
        return 100 - (((v - minVal) / range) * 80 + 10);
    }

    const handleNodeInteraction = (e, kf) => {
        e.stopPropagation();
        setSelectedKeyframes([{ trackId: track.id, propKey, keyframeId: kf.id }]);

        const startX = e.clientX;
        const startY = e.clientY;
        const initialTime = kf.time;
        const initialValue = Array.isArray(kf.value) ? kf.value[0] : kf.value;

        const graphContainer = e.currentTarget.parentElement;
        const rect = graphContainer.getBoundingClientRect();

        const secondsPerPixel = 1 / zoom;
        const valuePerPixel = range / (rect.height * 0.8);

        const onMouseMove = (evt) => {
            let rawDx = evt.clientX - startX;
            let rawDy = evt.clientY - startY;

            // ORTHOGONAL SNAPPING
            if (evt.shiftKey) {
                if (Math.abs(rawDx) > Math.abs(rawDy)) {
                    rawDy = 0;
                } else {
                    rawDx = 0;
                }
            }

            const deltaX = rawDx * secondsPerPixel;
            const deltaY = rawDy * valuePerPixel;

            const newTime = Math.max(0, initialTime + deltaX);
            const newValue = initialValue - deltaY;

            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    if (t.id === track.id) {
                        const prop = t.transform[propKey];
                        if (prop && prop.keyframes) {
                            const newKeyframes = prop.keyframes.map(k => {
                                if (k.id === kf.id) {
                                    let finalVal = Array.isArray(k.value) ? [...k.value] : k.value;
                                    if (Array.isArray(finalVal)) {
                                        finalVal[idx !== null ? idx : 0] = newValue;
                                    } else {
                                        finalVal = newValue;
                                    }
                                    return { ...k, time: newTime, value: finalVal };
                                }
                                return k;
                            });
                            return {
                                ...t,
                                transform: {
                                    ...t.transform,
                                    [propKey]: { ...prop, keyframes: newKeyframes.sort((a, b) => a.time - b.time) }
                                }
                            };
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
    }

    const handleDoubleClick = (e, kfId) => {
        e.stopPropagation();
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === track.id) {
                    const prop = t.transform[propKey];
                    if (prop && prop.keyframes) {
                        const newKeyframes = prop.keyframes.map(k => {
                            if (k.id === kfId) {
                                const newEasing = k.easing === 'bezier' ? 'linear' : 'bezier';
                                const newKf = { ...k, easing: newEasing };
                                if (newEasing === 'bezier') {
                                    newKf.handleOut = newKf.handleOut || { x: 0.33, y: 0 };
                                    newKf.handleIn = newKf.handleIn || { x: 0.67, y: 1 };
                                }
                                return newKf;
                            }
                            return k;
                        });
                        return { ...t, transform: { ...t.transform, [propKey]: { ...prop, keyframes: newKeyframes } } };
                    }
                }
                return t;
            })
        }));
    }

    const handleBezierDrag = (e, kfId, handleType, dx, dy, originX, originY) => {
        e.stopPropagation();
        const container = e.currentTarget.parentElement;
        const startX = e.clientX;
        const startY = e.clientY;

        const kfToEdit = track.transform[propKey].keyframes.find(k => k.id === kfId);
        let currentHandle = kfToEdit[handleType] || (handleType === 'handleOut' ? { x: 0.33, y: 0 } : { x: -0.33, y: 0 });

        const rect = container.getBoundingClientRect();
        const svgUnitsPerPixelX = 1000 / rect.width;
        const svgUnitsPerPixelY = 100 / rect.height;

        const onMouseMove = (evt) => {
            let rawDx = evt.clientX - startX;
            let rawDy = evt.clientY - startY;

            // ORTHOGONAL SNAPPING
            if (evt.shiftKey) {
                if (Math.abs(rawDx) > Math.abs(rawDy)) {
                    rawDy = 0;
                } else {
                    rawDx = 0;
                }
            }

            const deltaX = rawDx * svgUnitsPerPixelX;
            const deltaY = rawDy * svgUnitsPerPixelY;
            const safeDy = dy !== 0 ? dy : -20;

            let newX = dx === 0 ? 0 : currentHandle.x + (deltaX / dx);
            let newY = currentHandle.y + (deltaY / safeDy);

            if (handleType === 'handleOut') {
                newX = Math.max(0, Math.min(1, newX));
            } else {
                newX = Math.max(-1, Math.min(0, newX));
            }

            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => {
                    if (t.id === track.id) {
                        const prop = t.transform[propKey];
                        const newKeyframes = prop.keyframes.map(k => {
                            if (k.id === kfId) {
                                return { ...k, [handleType]: { x: newX, y: newY } };
                            }
                            return k;
                        });
                        return { ...t, transform: { ...t.transform, [propKey]: { ...prop, keyframes: newKeyframes } } };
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
    }

    let d = '';
    if (kfs.length > 0) {
        d += `M ${getX(kfs[0].time)} ${getY(kfs[0].value)}`;
        for (let i = 0; i < kfs.length - 1; i++) {
            const kf = kfs[i];
            const next = kfs[i + 1];
            const x1 = getX(kf.time), y1 = getY(kf.value);
            const x2 = getX(next.time), y2 = getY(next.value);
            const dx = x2 - x1, dy = y2 - y1;

            if (kf.easing === 'hold') {
                d += ` L ${x2} ${y1} L ${x2} ${y2}`;
            } else if (kf.easing === 'bezier') {
                const hOut = kf.handleOut || { x: 0.33, y: 0 };
                const hIn = next.handleIn || { x: -0.33, y: 0 };
                const safeDy = dy !== 0 ? dy : -20;

                const cx1 = x1 + hOut.x * dx;
                const cy1 = y1 + hOut.y * safeDy;
                const cx2 = x2 + hIn.x * dx;
                const cy2 = y2 + hIn.y * safeDy;

                d += ` C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
            } else {
                d += ` L ${x2} ${y2}`;
            }
        }
    }

    const renderHandles = () => {
        const svgLines = [];
        const domDots = [];

        for (let i = 0; i < kfs.length; i++) {
            const kf = kfs[i];
            const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
            if (!isSelected) continue;

            const x = getX(kf.time);
            const y = getY(kf.value);

            if (i < kfs.length - 1 && kf.easing === 'bezier') {
                const next = kfs[i + 1];
                const dx = getX(next.time) - x;
                const dy = getY(next.value) - y;
                const safeDy = dy !== 0 ? dy : -20;

                const hOut = kf.handleOut || { x: 0.33, y: 0 };
                const hx = x + hOut.x * dx;
                const hy = y + hOut.y * safeDy;

                svgLines.push(
                    <line key={`out-line-${kf.id}`} x1={x} y1={y} x2={hx} y2={hy} stroke="#FFCC00" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                );
                domDots.push(
                    <div key={`out-dot-${kf.id}`}
                        className="absolute w-2 h-2 -ml-1 -mt-1 rounded-full bg-[#FFCC00] cursor-pointer hover:bg-white z-20 shadow pointer-events-auto"
                        style={{ left: `${hx / 10}%`, top: `${hy}%` }}
                        onMouseDown={(e) => handleBezierDrag(e, kf.id, 'handleOut', dx, dy, x, y)}
                    ></div>
                );
            }

            if (i > 0 && kfs[i - 1].easing === 'bezier') {
                const prev = kfs[i - 1];
                const prevX = getX(prev.time);
                const prevY = getY(prev.value);
                const dx = x - prevX;
                const dy = y - prevY;
                const safeDy = dy !== 0 ? dy : -20;

                const hIn = kf.handleIn || { x: -0.33, y: 0 };
                const hx = x + hIn.x * dx;
                const hy = y + hIn.y * safeDy;

                svgLines.push(
                    <line key={`in-line-${kf.id}`} x1={x} y1={y} x2={hx} y2={hy} stroke="#FFCC00" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                );
                domDots.push(
                    <div key={`in-dot-${kf.id}`}
                        className="absolute w-2 h-2 -ml-1 -mt-1 rounded-full bg-[#FFCC00] cursor-pointer hover:bg-white z-20 shadow pointer-events-auto"
                        style={{ left: `${hx / 10}%`, top: `${hy}%` }}
                        onMouseDown={(e) => handleBezierDrag(e, kf.id, 'handleIn', dx, dy, prevX, prevY)}
                    ></div>
                );
            }
        }
        return { svgLines, domDots };
    }

    const { svgLines, domDots } = renderHandles();

    return (
        <div className="absolute inset-0 bg-black/40 z-10 border-b border-ae-border shadow-[inset_0px_2px_10px_rgba(0,0,0,0.5)]">
            <svg className="w-full h-full overflow-visible absolute top-0 left-0 pointer-events-none" viewBox="0 0 1000 100" preserveAspectRatio="none">
                <line x1="0" y1="10" x2="1000" y2="10" stroke="rgba(255,255,255,0.05)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
                <line x1="0" y1="90" x2="1000" y2="90" stroke="rgba(255,255,255,0.05)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
                <path
                    d={d}
                    fill="none"
                    stroke="#DEDEDE"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                />
                {svgLines}
            </svg>
            {domDots}
            {kfs.map(kf => {
                const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
                const x = (kf.time / activeComp.duration) * 100;
                const y = getY(kf.value);
                const isBezier = kf.easing === 'bezier';

                return (
                    <React.Fragment key={kf.id}>
                        {isSelected && (
                            <div
                                className="absolute pointer-events-none w-px border-l border-dashed border-[#888]"
                                style={{ left: `${x}%`, top: `${y}%`, height: `${100 - y}%` }}
                            ></div>
                        )}
                        {isSelected && (
                            <div
                                className="absolute text-[#FFCC00] text-[10px] pointer-events-none drop-shadow-md whitespace-nowrap"
                                style={{ left: `calc(${x}% + 8px)`, top: `calc(${y}% - 14px)` }}
                            >
                                {Array.isArray(kf.value) ? kf.value[idx !== null ? idx : 0].toFixed(1) : kf.value.toFixed(1)} px/sec
                            </div>
                        )}
                        <div
                            className={`absolute -ml-1.5 -mt-1.5 shadow cursor-pointer transition-transform ${isBezier || isSelected ? 'w-3 h-3 bg-[#FFCC00] border border-[#333] z-10 scale-100' : 'w-2.5 h-2.5 rounded-full bg-white border border-[#333] hover:bg-ae-accent scale-100'}`}
                            style={{ left: `${x}%`, top: `${y}%` }}
                            onMouseDown={(e) => handleNodeInteraction(e, kf)}
                            onDoubleClick={(e) => handleDoubleClick(e, kf.id)}
                            title="Double-click to toggle bezier handles"
                        ></div>
                    </React.Fragment>
                )
            })}
        </div>
    )
}