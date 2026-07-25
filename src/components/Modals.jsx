import React, { useState, useRef, useEffect } from 'react'
import useStore from '../store/useStore'
import { getMediaMetadata } from '../utils'

export default function Modals() {
    const showImportModal = useStore(state => state.showImportModal)
    const setShowImportModal = useStore(state => state.setShowImportModal)
    const showCompModal = useStore(state => state.showCompModal)
    const setShowCompModal = useStore(state => state.setShowCompModal)

    const editingCompId = useStore(state => state.editingCompId)
    const setEditingCompId = useStore(state => state.setEditingCompId)
    const setActiveCompositionId = useStore(state => state.setActiveCompositionId)

    const assets = useStore(state => state.assets)
    const addAsset = useStore(state => state.addAsset)
    const updateAsset = useStore(state => state.updateAsset)
    const setStatusMessage = useStore(state => state.setStatusMessage)

    const [compSettings, setCompSettings] = useState({
        name: 'Comp 1', width: 1920, height: 1080, fps: 30, duration: 60,
        bgColor: '#000000', shutterAngle: 180, shutterSamples: 8, motionBlurEnabled: false
    });

    // Sync Modal inputs if we are in "Edit Mode"
    useEffect(() => {
        if (showCompModal) {
            if (editingCompId) {
                const comp = assets.find(a => a.id === editingCompId);
                if (comp) {
                    setCompSettings({
                        name: comp.name, width: comp.width, height: comp.height, fps: comp.fps, duration: comp.duration,
                        bgColor: comp.bgColor || '#000000',
                        shutterAngle: comp.shutterAngle ?? 180,
                        shutterSamples: comp.shutterSamples ?? 8,
                        motionBlurEnabled: !!comp.motionBlurEnabled
                    });
                }
            } else {
                setCompSettings({ name: 'Comp 1', width: 1920, height: 1080, fps: 30, duration: 60, bgColor: '#000000', shutterAngle: 180, shutterSamples: 8, motionBlurEnabled: false });
            }
        }
    }, [showCompModal, editingCompId, assets]);

    const handleSaveComp = () => {
        if (editingCompId) {
            updateAsset(editingCompId, {
                name: compSettings.name,
                width: compSettings.width,
                height: compSettings.height,
                fps: compSettings.fps,
                duration: compSettings.duration,
                bgColor: compSettings.bgColor,
                shutterAngle: compSettings.shutterAngle,
                shutterSamples: compSettings.shutterSamples,
                motionBlurEnabled: compSettings.motionBlurEnabled
            });
            setStatusMessage(`Updated Composition: ${compSettings.name}`);
        } else {
            const newId = 'comp_' + Date.now();
            addAsset({
                id: newId,
                type: 'composition',
                name: compSettings.name,
                width: compSettings.width,
                height: compSettings.height,
                fps: compSettings.fps,
                duration: compSettings.duration,
                bgColor: compSettings.bgColor,
                shutterAngle: compSettings.shutterAngle,
                shutterSamples: compSettings.shutterSamples,
                motionBlurEnabled: compSettings.motionBlurEnabled,
                workArea: [0, Math.min(10, compSettings.duration)],
                tracks: []
            });
            setActiveCompositionId(newId);
            setStatusMessage(`Created Composition: ${compSettings.name}`);
        }
        setShowCompModal(false);
        setEditingCompId(null);
    }

    const closeComp = () => {
        setShowCompModal(false);
        setEditingCompId(null);
    }

    return (
        <>

            {showCompModal && (
                <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
                    <div className="bg-ae-panel border border-ae-border rounded-lg p-6 max-w-lg w-full mx-4">
                        <h3 className="text-sm font-semibold text-ae-text mb-4">{editingCompId ? 'Composition Settings' : 'New Composition'}</h3>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-2xs text-ae-muted mb-1">Composition Name</label>
                                <input type="text" value={compSettings.name} onChange={e => setCompSettings({ ...compSettings, name: e.target.value })} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                            </div>

                            <div className="flex gap-4">
                                <div className="flex-1">
                                    <label className="block text-2xs text-ae-muted mb-1">Width</label>
                                    <input type="number" value={compSettings.width} onChange={e => setCompSettings({ ...compSettings, width: +e.target.value })} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                                </div>
                                <div className="flex-1">
                                    <label className="block text-2xs text-ae-muted mb-1">Height</label>
                                    <input type="number" value={compSettings.height} onChange={e => setCompSettings({ ...compSettings, height: +e.target.value })} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                                </div>
                            </div>

                            <div className="flex gap-4">
                                <div className="flex-1">
                                    <label className="block text-2xs text-ae-muted mb-1">Frame Rate (fps)</label>
                                    <input type="number" value={compSettings.fps} onChange={e => setCompSettings({ ...compSettings, fps: +e.target.value })} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                                </div>
                                <div className="flex-1">
                                    <label className="block text-2xs text-ae-muted mb-1">Duration (seconds)</label>
                                    <input type="number" value={compSettings.duration} onChange={e => setCompSettings({ ...compSettings, duration: +e.target.value })} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                                </div>
                            </div>

                            <div className="pt-2 border-t border-ae-border">
                                <h4 className="text-xs font-semibold text-ae-text mb-3">Advanced Settings</h4>

                                <div className="flex items-center gap-4 mb-3">
                                    <div className="flex-1">
                                        <label className="block text-2xs text-ae-muted mb-1">Background Color</label>
                                        <div className="flex items-center gap-2">
                                            <input type="color" value={compSettings.bgColor} onChange={e => setCompSettings({ ...compSettings, bgColor: e.target.value })} className="w-8 h-8 rounded cursor-pointer border-none bg-transparent" />
                                            <span className="text-xs font-mono text-ae-muted uppercase">{compSettings.bgColor}</span>
                                        </div>
                                    </div>
                                    <div className="flex-1 flex items-center mt-4">
                                        <label className="flex items-center gap-2 cursor-pointer text-xs text-ae-text">
                                            <input 
                                                type="checkbox" 
                                                checked={compSettings.motionBlurEnabled} 
                                                onChange={e => setCompSettings({ ...compSettings, motionBlurEnabled: e.target.checked })}
                                                className="accent-ae-accent w-4 h-4 rounded border-ae-border bg-ae-dark"
                                            />
                                            Enable Motion Blur
                                        </label>
                                    </div>
                                </div>

                                <div className="flex gap-4">
                                    <div className="flex-1">
                                        <label className="block text-2xs text-ae-muted mb-1">Shutter Angle (Motion Blur)</label>
                                        <input type="number" min="0" max="720" value={compSettings.shutterAngle} onChange={e => setCompSettings({ ...compSettings, shutterAngle: +e.target.value })} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                                    </div>
                                    <div className="flex-1">
                                        <label className="block text-2xs text-ae-muted mb-1">Shutter Samples (Quality)</label>
                                        <input type="number" min="2" max="32" value={compSettings.shutterSamples} onChange={e => setCompSettings({ ...compSettings, shutterSamples: +e.target.value })} className="w-full bg-ae-dark border border-ae-border rounded px-2 py-1.5 text-xs text-ae-text outline-none focus:border-ae-accent" />
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="mt-6 flex justify-end gap-2">
                            <button onClick={closeComp} className="px-4 py-1.5 bg-ae-surface border border-ae-border rounded text-xs text-ae-muted hover:text-ae-text transition-colors">Cancel</button>
                            <button onClick={handleSaveComp} className="px-4 py-1.5 bg-ae-accent text-white rounded text-xs hover:bg-ae-blue transition-colors">OK</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    )
}