import React from 'react'
import useStore from '../store/useStore'
import { getInterpolatedValue } from '../utils/interpolation'
import { getEffectById } from '../text-effects'

const AlignBtn = ({ title, onClick, children }) => (
    <button
        title={title}
        onClick={onClick}
        className="w-7 h-7 flex items-center justify-center rounded hover:bg-ae-hover hover:text-white text-ae-muted transition-colors border border-transparent hover:border-ae-border"
    >
        {children}
    </button>
)

const IconAlignLeft = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="1" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="3" y="4" width="6" height="3" rx="0.5" />
        <rect x="3" y="9" width="9" height="3" rx="0.5" />
    </svg>
)

const IconAlignCenterH = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="7.25" y="1" width="1.5" height="14" rx="0.5" />
        <rect x="4" y="4" width="8" height="3" rx="0.5" />
        <rect x="2" y="9" width="12" height="3" rx="0.5" />
    </svg>
)

const IconAlignRight = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="13.5" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="7" y="4" width="6" height="3" rx="0.5" />
        <rect x="4" y="9" width="9" height="3" rx="0.5" />
    </svg>
)

const IconAlignTop = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="2" y="1" width="12" height="1.5" rx="0.5" />
        <rect x="4" y="3" width="3" height="6" rx="0.5" />
        <rect x="9" y="3" width="3" height="9" rx="0.5" />
    </svg>
)

const IconAlignCenterV = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="1" y="7.25" width="14" height="1.5" rx="0.5" />
        <rect x="4" y="4" width="3" height="8" rx="0.5" />
        <rect x="9" y="2" width="3" height="12" rx="0.5" />
    </svg>
)

const IconAlignBottom = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="2" y="13.5" width="12" height="1.5" rx="0.5" />
        <rect x="4" y="7" width="3" height="6" rx="0.5" />
        <rect x="9" y="4" width="3" height="9" rx="0.5" />
    </svg>
)

const IconDistLeft = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="1" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="13.5" y="2" width="1.5" height="12" rx="0.5" />
        <rect x="5" y="5" width="3" height="6" rx="0.5" />
    </svg>
)

const IconDistTop = () => (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
        <rect x="2" y="1" width="12" height="1.5" rx="0.5" />
        <rect x="2" y="13.5" width="12" height="1.5" rx="0.5" />
        <rect x="5" y="5" width="6" height="3" rx="0.5" />
    </svg>
)

export default function AlignPanel() {
    const assets = useStore(state => state.assets)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const activeComp = assets.find(a => a.id === activeCompositionId)
    const selectedTrack = useStore(state => state.selectedTrack)
    const updateActiveComposition = useStore(state => state.updateActiveComposition)
    const currentTime = useStore(state => state.currentTime)
    const commitHistory = useStore(state => state.commitHistory)
    const setKeyframeEasing = useStore(state => state.setKeyframeEasing)
    const addToast = useStore(state => state.addToast)
    const addTrackEffect = useStore(state => state.addTrackEffect)
    const focusTab = useStore(state => state.focusTab)

    let selectedTrackObj = null
    if (activeComp && selectedTrack) {
        selectedTrackObj = activeComp.tracks?.find(t => t.id === selectedTrack)
    }

    const compWidth = activeComp?.width || 1920
    const compHeight = activeComp?.height || 1080

    const alignSelected = (type) => {
        if (!activeComp || !selectedTrack) return

        commitHistory();

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id !== selectedTrack) return t

                const clip = t.clips?.find(c => currentTime >= c.start && currentTime <= c.start + c.duration) || t.clips?.[0];
                const transform = t.transform || {};
                const scaleVal = getInterpolatedValue(transform.scale, currentTime) || [100, 100];
                const scX = (Array.isArray(scaleVal) ? scaleVal[0] : scaleVal) / 100;
                const scY = (Array.isArray(scaleVal) ? scaleVal[1] : scaleVal) / 100;

                let minX = 0, maxX = 0, minY = 0, maxY = 0;
                let gizmoCX = 0, gizmoCY = 0;

                if (t.type === 'shape' || clip?.isShape) {
                    const paths = clip?.paths || [];
                    if (paths.length > 0) {
                        let mxX = Infinity, lxX = -Infinity, mxY = Infinity, lxY = -Infinity;
                        paths.forEach(p => {
                            if (p.type === 'rect') {
                                const hw = (p.width || 0) / 2;
                                const hh = (p.height || 0) / 2;
                                mxX = Math.min(mxX, p.x - hw); lxX = Math.max(lxX, p.x + hw);
                                mxY = Math.min(mxY, p.y - hh); lxY = Math.max(lxY, p.y + hh);
                            } else if (p.type === 'ellipse') {
                                const rx = p.rx || 0; const ry = p.ry || 0;
                                mxX = Math.min(mxX, p.x - rx); lxX = Math.max(lxX, p.x + rx);
                                mxY = Math.min(mxY, p.y - ry); lxY = Math.max(lxY, p.y + ry);
                            } else if (p.type === 'path' && p.points) {
                                p.points.forEach(pt => {
                                    mxX = Math.min(mxX, pt.x); lxX = Math.max(lxX, pt.x);
                                    mxY = Math.min(mxY, pt.y); lxY = Math.max(lxY, pt.y);
                                });
                            }
                        });
                        if (mxX !== Infinity) {
                            minX = mxX; maxX = lxX;
                            minY = mxY; maxY = lxY;
                            gizmoCX = (minX + maxX) / 2;
                            gizmoCY = (minY + maxY) / 2;
                        }
                    }
                } else if (t.type === 'text') {
                    const opts = t.textOptions || {};
                    const fontSize = opts.fontSize || 100;
                    const text = opts.text || '';
                    const lines = text.split('\n');
                    const maxLen = Math.max(...lines.map(l => l.length), 1);
                    const w = maxLen * fontSize * 0.65;
                    const h = lines.length * fontSize * 1.2;
                    minX = -w / 2; maxX = w / 2;
                    minY = -h / 2; maxY = h / 2;
                } else {
                    const asset = clip ? assets.find(a => a.id === clip.assetId) : null;
                    let w = clip?.solidWidth || asset?.width || compWidth;
                    let h = clip?.solidHeight || asset?.height || compHeight;
                    minX = -w / 2; maxX = w / 2;
                    minY = -h / 2; maxY = h / 2;
                }

                const oldProp = t.transform?.position;
                const newProp = typeof oldProp === 'number' || Array.isArray(oldProp)
                    ? { value: oldProp, keyframes: [] }
                    : { ...(oldProp || { value: [compWidth / 2, compHeight / 2], keyframes: [] }) };

                newProp.keyframes = newProp.keyframes || [];

                const currentPos = getInterpolatedValue(newProp, currentTime) || [compWidth / 2, compHeight / 2];
                const pos = [...currentPos];

                switch (type) {
                    case 'left': pos[0] = 0 - minX * scX; break
                    case 'centerH': pos[0] = compWidth / 2 - gizmoCX * scX; break
                    case 'right': pos[0] = compWidth - maxX * scX; break
                    case 'top': pos[1] = 0 - minY * scY; break
                    case 'centerV': pos[1] = compHeight / 2 - gizmoCY * scY; break
                    case 'bottom': pos[1] = compHeight - maxY * scY; break
                }

                const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - currentTime) < 0.01);
                let targetObj = newProp;

                if (existingIdx >= 0) {
                    targetObj = newProp.keyframes[existingIdx];
                } else if (newProp.keyframes.length > 0) {
                    const newKf = {
                        id: 'k' + Date.now(),
                        time: currentTime,
                        value: [...currentPos],
                        easing: 'linear'
                    };
                    newProp.keyframes.push(newKf);
                    newProp.keyframes.sort((a, b) => a.time - b.time);
                    targetObj = newKf;
                }

                targetObj.value = pos;

                return {
                    ...t,
                    transform: {
                        ...t.transform,
                        position: newProp
                    }
                }
            })
        }))
    }



    const handleApplyBounce = () => {
        if (!selectedTrackObj) {
            addToast('Select a layer with keyframes to apply Bounce easing.', 'warning', 'No Selection');
            return;
        }

        const selectedProps = [...new Set(useStore.getState().selectedKeyframes.filter(k => k.trackId === selectedTrackObj.id).map(k => k.propKey))];
        const propertiesToTarget = selectedProps.length > 0 ? selectedProps : ['All'];

        propertiesToTarget.forEach((prop, i) => {
            const hasBouncePlugin = selectedTrackObj.effects?.some(e => {
                const targetProp = e.controls?.find(c => c.id === 'targetProperty')?.default;
                return e.id === 'keyframe-bounce-controller' && targetProp === prop;
            });
            if (!hasBouncePlugin) {
                const bouncePlugin = getEffectById('keyframe-bounce-controller');
                if (bouncePlugin) {
                    const modifiedControls = bouncePlugin.controls.map(c => 
                        c.id === 'targetProperty' ? { ...c, default: prop } : c
                    );
                    const newEffect = { ...bouncePlugin, instanceId: Date.now() + i, controls: modifiedControls, name: `Physics Bounce (${prop})` };
                    addTrackEffect(selectedTrackObj.id, newEffect);
                }
            }
        });

        // Set bounce easing on selected keyframes (or all keyframes on the track)
        setKeyframeEasing('bounce');

        // Switch to Effect Controls panel so user can tweak the parameters
        focusTab('effectControls');
        addToast(`Applied Bounce easing to "${selectedTrackObj.name}" — adjust controls in Effect Controls panel`, 'success', 'Bounce Applied');
    };

    const handleApplyElastic = () => {
        if (!selectedTrackObj) {
            addToast('Select a layer with keyframes to apply Elastic easing.', 'warning', 'No Selection');
            return;
        }

        const selectedProps = [...new Set(useStore.getState().selectedKeyframes.filter(k => k.trackId === selectedTrackObj.id).map(k => k.propKey))];
        const propertiesToTarget = selectedProps.length > 0 ? selectedProps : ['All'];

        propertiesToTarget.forEach((prop, i) => {
            const hasBouncePlugin = selectedTrackObj.effects?.some(e => {
                const targetProp = e.controls?.find(c => c.id === 'targetProperty')?.default;
                return e.id === 'keyframe-bounce-controller' && targetProp === prop;
            });
            if (!hasBouncePlugin) {
                const bouncePlugin = getEffectById('keyframe-bounce-controller');
                if (bouncePlugin) {
                    const modifiedControls = bouncePlugin.controls.map(c => 
                        c.id === 'targetProperty' ? { ...c, default: prop } : c
                    );
                    const newEffect = { ...bouncePlugin, instanceId: Date.now() + i, controls: modifiedControls, name: `Elastic Spring (${prop})` };
                    addTrackEffect(selectedTrackObj.id, newEffect);
                }
            }
        });

        setKeyframeEasing('elastic');
        focusTab('effectControls');
        addToast(`Applied Elastic Spring easing to "${selectedTrackObj.name}" — adjust controls in Effect Controls panel`, 'success', 'Elastic Applied');
    };

    const hasSelection = !!selectedTrack

    return (
        <aside className="w-full h-full bg-ae-panel flex flex-col overflow-y-auto text-ae-text select-none">
            <div className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-3 shrink-0 panel-header">
                <span className="text-2xs font-semibold text-ae-text">Align &amp; Motion Presets</span>
            </div>

            <div className="p-3 space-y-4 text-2xs flex-1 overflow-y-auto custom-scrollbar">
                {/* Align to Composition label */}
                <div className="flex items-center gap-2">
                    <span className="text-[10px] text-ae-muted whitespace-nowrap">Align Layers to:</span>
                    <div className="text-[10px] bg-ae-hover border border-ae-border rounded px-2 py-0.5 text-ae-text select-none">
                        Composition
                    </div>
                </div>

                {/* Align buttons */}
                <div className="flex items-center gap-0.5">
                    <AlignBtn title="Align Left Edges to Comp" onClick={() => alignSelected('left')}>
                        <IconAlignLeft />
                    </AlignBtn>
                    <AlignBtn title="Align Centers Horizontally" onClick={() => alignSelected('centerH')}>
                        <IconAlignCenterH />
                    </AlignBtn>
                    <AlignBtn title="Align Right Edges to Comp" onClick={() => alignSelected('right')}>
                        <IconAlignRight />
                    </AlignBtn>

                    <div className="w-px bg-ae-border/60 mx-1 h-5" />

                    <AlignBtn title="Align Top Edges to Comp" onClick={() => alignSelected('top')}>
                        <IconAlignTop />
                    </AlignBtn>
                    <AlignBtn title="Align Centers Vertically" onClick={() => alignSelected('centerV')}>
                        <IconAlignCenterV />
                    </AlignBtn>
                    <AlignBtn title="Align Bottom Edges to Comp" onClick={() => alignSelected('bottom')}>
                        <IconAlignBottom />
                    </AlignBtn>
                </div>

                {/* Distribute */}
                <div>
                    <span className="text-[10px] text-ae-muted block mb-1">Distribute Layers:</span>
                    <div className="flex items-center gap-0.5">
                        <AlignBtn title="Distribute Left Edges" onClick={() => { }}>
                            <IconDistLeft />
                        </AlignBtn>
                        <AlignBtn title="Distribute Horizontally (Centers)" onClick={() => { }}>
                            <IconAlignCenterH />
                        </AlignBtn>
                        <AlignBtn title="Distribute Right Edges" onClick={() => { }}>
                            <IconAlignRight />
                        </AlignBtn>

                        <div className="w-px bg-ae-border/60 mx-1 h-5" />

                        <AlignBtn title="Distribute Top Edges" onClick={() => { }}>
                            <IconDistTop />
                        </AlignBtn>
                        <AlignBtn title="Distribute Vertically (Centers)" onClick={() => { }}>
                            <IconAlignCenterV />
                        </AlignBtn>
                        <AlignBtn title="Distribute Bottom Edges" onClick={() => { }}>
                            <IconAlignBottom />
                        </AlignBtn>
                    </div>
                </div>

                {/* Keyframe Motion & Bounce Expressions */}
                <div className="pt-3 border-t border-ae-border space-y-2">
                    <span className="text-[10px] font-semibold text-ae-text block uppercase tracking-wider">
                        Keyframe Motion &amp; Bounce
                    </span>
                    <p className="text-[10px] text-ae-muted leading-tight">
                        Select keyframe(s) or a layer, then click below to apply physics bounce easing:
                    </p>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                            onClick={handleApplyBounce}
                            className="px-3 py-2 rounded bg-ae-accent hover:bg-ae-accent/80 text-white font-semibold text-2xs transition-colors flex items-center justify-center gap-1.5 shadow-sm active:scale-95"
                            title="Apply physical Bounce easing to selected keyframe(s)"
                        >
                            <span>🏀</span>
                            <span>Bounce Effect</span>
                        </button>

                        <button
                            onClick={handleApplyElastic}
                            className="px-3 py-2 rounded bg-amber-600/80 hover:bg-amber-600 text-white font-semibold text-2xs transition-colors flex items-center justify-center gap-1.5 shadow-sm active:scale-95"
                            title="Apply Elastic spring easing to selected keyframe(s)"
                        >
                            <span>⚡</span>
                            <span>Elastic Spring</span>
                        </button>
                    </div>
                    <p className="text-[9px] text-ae-muted/60 leading-tight mt-1">
                        Controls appear in the <strong className="text-ae-accent/80">Effect Controls</strong> panel after applying.
                    </p>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                            onClick={() => { setKeyframeEasing('bezier'); addToast('Applied Easy Ease (F9) to keyframe(s)', 'info', 'Easy Ease'); }}
                            className="px-2 py-1 rounded border border-ae-border hover:bg-ae-hover text-ae-muted hover:text-ae-text text-[10px] transition-colors"
                        >
                            Easy Ease (F9)
                        </button>
                        <button
                            onClick={() => { setKeyframeEasing('linear'); addToast('Reset keyframe easing to Linear', 'info', 'Linear Easing'); }}
                            className="px-2 py-1 rounded border border-ae-border hover:bg-ae-hover text-ae-muted hover:text-ae-text text-[10px] transition-colors"
                        >
                            Reset to Linear
                        </button>
                    </div>
                </div>

                {!hasSelection && (
                    <p className="text-[9px] text-ae-muted/40 italic pt-1">Select a layer or keyframes to apply presets</p>
                )}
            </div>
        </aside>
    )
}