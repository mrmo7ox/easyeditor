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
    
    const isArrayProperty = kfs.length > 0 && Array.isArray(kfs[0].value);
    const dimensions = isArrayProperty ? (idx !== null ? 1 : kfs[0].value.length) : 1;
    
    let minVal = Infinity, maxVal = -Infinity;

    kfs.forEach(kf => {
        if (isArrayProperty) {
            if (idx !== null) {
                const v = kf.value[idx];
                if (v < minVal) minVal = v;
                if (v > maxVal) maxVal = v;
            } else {
                kf.value.forEach(v => {
                    if (v < minVal) minVal = v;
                    if (v > maxVal) maxVal = v;
                });
            }
        } else {
            const v = kf.value;
            if (v < minVal) minVal = v;
            if (v > maxVal) maxVal = v;
        }
    });

    if (minVal === maxVal) {
        minVal -= 10;
        maxVal += 10;
    }

    const range = maxVal - minVal;

    const getX = (time) => (time / activeComp.duration) * 1000;
    const getY = (val, d) => {
        let v;
        if (isArrayProperty) {
            v = idx !== null ? val[idx] : val[d];
        } else {
            v = val;
        }
        return 100 - (((v - minVal) / range) * 80 + 10);
    }

    const handleNodeInteraction = (e, kf, draggedDim) => {
        e.stopPropagation();

        const currentSelectedKeyframes = useStore.getState().selectedKeyframes;
        const isAlreadySelected = currentSelectedKeyframes.some(
            sk => sk.trackId === track.id && sk.propKey === propKey && sk.keyframeId === kf.id
        );

        let activeSelection;
        if (!isAlreadySelected) {
            activeSelection = [{ trackId: track.id, propKey, keyframeId: kf.id }];
            setSelectedKeyframes(activeSelection);
        } else {
            activeSelection = currentSelectedKeyframes;
        }

        const startX = e.clientX;
        const startY = e.clientY;

        const currentComp = useStore.getState().assets.find(a => a.id === useStore.getState().activeCompositionId);

        const initialKeyframeStates = activeSelection.map(sk => {
            const targetTrack = currentComp?.tracks?.find(t => t.id === sk.trackId);
            const targetProp = targetTrack?.transform?.[sk.propKey];
            const targetKf = targetProp?.keyframes?.find(k => k.id === sk.keyframeId);
            return {
                ...sk,
                initialTime: targetKf ? targetKf.time : 0,
                initialValue: targetKf ? (Array.isArray(targetKf.value) ? [...targetKf.value] : targetKf.value) : 0
            };
        });

        const graphContainer = e.currentTarget.parentElement;
        const rect = graphContainer.getBoundingClientRect();

        const secondsPerPixel = 1 / zoom;
        const valuePerPixel = range / (rect.height * 0.8);

        const snapThr = 10 / zoom;
        const currentTime = useStore.getState().currentTime;
        const workArea = useStore.getState().workArea;

        const snaps = [0, currentTime];
        if (workArea) { snaps.push(workArea[0]); snaps.push(workArea[1]); }
        if (currentComp?.markers) { currentComp.markers.forEach(m => snaps.push(m.time)); }
        currentComp?.tracks?.forEach(t => {
            t.clips?.forEach(c => { snaps.push(c.start); snaps.push(c.start + c.duration); });
            Object.values(t.transform || {}).forEach(p => {
                p?.keyframes?.forEach(k => {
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

            const rawDeltaTime = rawDx * secondsPerPixel;
            const deltaValue = rawDy * valuePerPixel;

            let effectiveDeltaTime = rawDeltaTime;
            const primaryInit = initialKeyframeStates.find(ikf => ikf.keyframeId === kf.id) || initialKeyframeStates[0];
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
                                const initKf = initialKeyframeStates.find(
                                    ikf => ikf.trackId === t.id && ikf.propKey === pKey && ikf.keyframeId === k.id
                                );
                                if (initKf) {
                                    propModified = true;
                                    trackModified = true;

                                    const newTime = Math.max(0, initKf.initialTime + effectiveDeltaTime);

                                    let finalVal = Array.isArray(initKf.initialValue) 
                                        ? [...initKf.initialValue] 
                                        : initKf.initialValue;

                                    if (Array.isArray(finalVal)) {
                                        const dimIdx = idx !== null ? idx : draggedDim;
                                        if (dimIdx !== undefined && dimIdx !== null) {
                                            finalVal[dimIdx] = initKf.initialValue[dimIdx] - deltaValue;
                                        }
                                    } else {
                                        finalVal = initKf.initialValue - deltaValue;
                                    }

                                    return { ...k, time: newTime, value: finalVal };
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

        const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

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
                                    if (Array.isArray(k.value)) {
                                        newKf.handleOut = newKf.handleOut || k.value.map(() => ({ x: 0.33, y: 0 }));
                                        newKf.handleIn = newKf.handleIn || k.value.map(() => ({ x: -0.33, y: 0 }));
                                    } else {
                                        newKf.handleOut = newKf.handleOut || { x: 0.33, y: 0 };
                                        newKf.handleIn = newKf.handleIn || { x: -0.33, y: 0 };
                                    }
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

    const handleBezierDrag = (e, kfId, handleType, dx, dy, originX, originY, draggedDim) => {
        e.stopPropagation();
        const container = e.currentTarget.parentElement;
        const startX = e.clientX;
        const startY = e.clientY;

        const kfToEdit = track.transform[propKey].keyframes.find(k => k.id === kfId);
        
        let currentHandle;
        if (Array.isArray(kfToEdit.value)) {
            const hRaw = kfToEdit[handleType];
            currentHandle = Array.isArray(hRaw) ? hRaw[draggedDim] : (hRaw || (handleType === 'handleOut' ? { x: 0.33, y: 0 } : { x: -0.33, y: 0 }));
        } else {
            currentHandle = kfToEdit[handleType] || (handleType === 'handleOut' ? { x: 0.33, y: 0 } : { x: -0.33, y: 0 });
        }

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
                                if (Array.isArray(k.value)) {
                                    let handles;
                                    if (Array.isArray(k[handleType])) {
                                        handles = [...k[handleType]];
                                    } else if (k[handleType]) {
                                        handles = k.value.map(() => ({ ...k[handleType] }));
                                    } else {
                                        handles = k.value.map(() => (handleType === 'handleOut' ? { x: 0.33, y: 0 } : { x: -0.33, y: 0 }));
                                    }
                                    handles[draggedDim] = { x: newX, y: newY };
                                    return { ...k, [handleType]: handles };
                                } else {
                                    return { ...k, [handleType]: { x: newX, y: newY } };
                                }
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

    const paths = [];
    const colors = ['#DEDEDE', '#FF5555', '#55FF55', '#5555FF']; // Default, Red(X), Green(Y), Blue(Z)
    
    for (let d = 0; d < dimensions; d++) {
        let dStr = '';
        if (kfs.length > 0) {
            dStr += `M ${getX(kfs[0].time)} ${getY(kfs[0].value, d)}`;
            for (let i = 0; i < kfs.length - 1; i++) {
                const kf = kfs[i];
                const next = kfs[i + 1];
                const x1 = getX(kf.time), y1 = getY(kf.value, d);
                const x2 = getX(next.time), y2 = getY(next.value, d);
                const dx = x2 - x1, dy = y2 - y1;

                if (kf.easing === 'hold') {
                    dStr += ` L ${x2} ${y1} L ${x2} ${y2}`;
                } else if (kf.easing === 'bezier') {
                    const hOutRaw = kf.handleOut || (Array.isArray(kf.value) ? kf.value.map(() => ({ x: 0.33, y: 0 })) : { x: 0.33, y: 0 });
                    const hOut = Array.isArray(hOutRaw) ? hOutRaw[d] : hOutRaw;
                    
                    const hInRaw = next.handleIn || (Array.isArray(next.value) ? next.value.map(() => ({ x: -0.33, y: 0 })) : { x: -0.33, y: 0 });
                    const hIn = Array.isArray(hInRaw) ? hInRaw[d] : hInRaw;
                    
                    const safeDy = dy !== 0 ? dy : -20;

                    const cx1 = x1 + hOut.x * dx;
                    const cy1 = y1 + hOut.y * safeDy;
                    const cx2 = x2 + hIn.x * dx;
                    const cy2 = y2 + hIn.y * safeDy;

                    dStr += ` C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
                } else {
                    dStr += ` L ${x2} ${y2}`;
                }
            }
        }
        
        const strokeColor = (isArrayProperty && idx === null) ? colors[d + 1] : colors[0];
        
        paths.push(
            <path
                key={`path-${d}`}
                d={dStr}
                fill="none"
                stroke={strokeColor}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
            />
        );
    }

    const renderHandles = () => {
        const svgLines = [];
        const domDots = [];

        for (let d = 0; d < dimensions; d++) {
            for (let i = 0; i < kfs.length; i++) {
                const kf = kfs[i];
                const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
                if (!isSelected) continue;

                const x = getX(kf.time);
                const y = getY(kf.value, d);

                if (i < kfs.length - 1 && kf.easing === 'bezier') {
                    const next = kfs[i + 1];
                    const dx = getX(next.time) - x;
                    const dy = getY(next.value, d) - y;
                    const safeDy = dy !== 0 ? dy : -20;

                    const hOutRaw = kf.handleOut || (Array.isArray(kf.value) ? kf.value.map(() => ({ x: 0.33, y: 0 })) : { x: 0.33, y: 0 });
                    const hOut = Array.isArray(hOutRaw) ? hOutRaw[d] : hOutRaw;
                    const hx = x + hOut.x * dx;
                    const hy = y + hOut.y * safeDy;

                    svgLines.push(
                        <line key={`out-line-${kf.id}-${d}`} x1={x} y1={y} x2={hx} y2={hy} stroke="#FFCC00" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    );
                    domDots.push(
                        <div key={`out-dot-${kf.id}-${d}`}
                            className="absolute w-2 h-2 -ml-1 -mt-1 rounded-full bg-[#FFCC00] cursor-pointer hover:bg-white z-20 shadow pointer-events-auto"
                            style={{ left: `${hx / 10}%`, top: `${hy}%` }}
                            onMouseDown={(e) => handleBezierDrag(e, kf.id, 'handleOut', dx, dy, x, y, d)}
                        ></div>
                    );
                }

                if (i > 0 && kfs[i - 1].easing === 'bezier') {
                    const prev = kfs[i - 1];
                    const prevX = getX(prev.time);
                    const prevY = getY(prev.value, d);
                    const dx = x - prevX;
                    const dy = y - prevY;
                    const safeDy = dy !== 0 ? dy : -20;

                    const hInRaw = kf.handleIn || (Array.isArray(kf.value) ? kf.value.map(() => ({ x: -0.33, y: 0 })) : { x: -0.33, y: 0 });
                    const hIn = Array.isArray(hInRaw) ? hInRaw[d] : hInRaw;
                    const hx = x + hIn.x * dx;
                    const hy = y + hIn.y * safeDy;

                    svgLines.push(
                        <line key={`in-line-${kf.id}-${d}`} x1={x} y1={y} x2={hx} y2={hy} stroke="#FFCC00" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    );
                    domDots.push(
                        <div key={`in-dot-${kf.id}-${d}`}
                            className="absolute w-2 h-2 -ml-1 -mt-1 rounded-full bg-[#FFCC00] cursor-pointer hover:bg-white z-20 shadow pointer-events-auto"
                            style={{ left: `${hx / 10}%`, top: `${hy}%` }}
                            onMouseDown={(e) => handleBezierDrag(e, kf.id, 'handleIn', dx, dy, prevX, prevY, d)}
                        ></div>
                    );
                }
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
                {paths}
                {svgLines}
            </svg>
            {domDots}
            {kfs.map(kf => {
                const isSelected = selectedKeyframes.some(sk => sk.keyframeId === kf.id);
                const x = (kf.time / activeComp.duration) * 100;
                const isBezier = kf.easing === 'bezier';
                
                const nodes = [];
                
                for (let d = 0; d < dimensions; d++) {
                    const y = getY(kf.value, d);
                    const nodeColor = (isArrayProperty && idx === null) ? colors[d + 1] : '#FFCC00';
                    const outlineClass = (isArrayProperty && idx === null) ? 'border-black' : 'border-[#333]';

                    // Only draw the vertical dashed line once per time segment
                    if (isSelected && d === 0) {
                        nodes.push(
                            <div key={`line-${kf.id}`}
                                className="absolute pointer-events-none w-px border-l border-dashed border-[#888]"
                                style={{ left: `${x}%`, top: `0%`, height: `100%` }}
                            ></div>
                        );
                    }
                    
                    if (isSelected) {
                        let valText = isArrayProperty ? 
                            (idx !== null ? kf.value[idx].toFixed(1) : kf.value[d].toFixed(1)) : 
                            kf.value.toFixed(1);
                        
                        nodes.push(
                            <div key={`text-${kf.id}-${d}`}
                                className="absolute text-[10px] pointer-events-none drop-shadow-md whitespace-nowrap z-30"
                                style={{ left: `calc(${x}% + 8px)`, top: `calc(${y}% - 14px)`, color: nodeColor }}
                            >
                                {valText} px/sec
                            </div>
                        );
                    }
                    
                    nodes.push(
                        <div key={`node-${kf.id}-${d}`}
                            className={`absolute -ml-1.5 -mt-1.5 shadow cursor-pointer transition-transform ${isBezier || isSelected ? `w-3 h-3 border ${outlineClass} z-10 scale-100` : `w-2.5 h-2.5 rounded-full bg-white border ${outlineClass} scale-100 hover:scale-125`}`}
                            style={{ 
                                left: `${x}%`, 
                                top: `${y}%`,
                                backgroundColor: isBezier || isSelected ? nodeColor : undefined,
                            }}
                            onMouseDown={(e) => handleNodeInteraction(e, kf, d)}
                            onDoubleClick={(e) => handleDoubleClick(e, kf.id)}
                            title="Double-click to toggle bezier handles"
                        ></div>
                    );
                }
                
                return nodes;
            })}
        </div>
    )
}