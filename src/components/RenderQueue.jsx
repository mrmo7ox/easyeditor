import React, { useState, useRef, useEffect } from 'react'
import useStore from '../store/useStore'
import { Play, Layers, Trash2, CheckCircle2, AlertCircle, StopCircle, X, Film, Download, RotateCcw, Bookmark, Save } from 'lucide-react'
import RenderMetadataPanel from './RenderMetadataPanel'

export default function RenderQueue() {
    const queue = useStore(state => state.renderQueue)
    const removeFromRenderQueue = useStore(state => state.removeFromRenderQueue)
    const updateRenderQueueItem = useStore(state => state.updateRenderQueueItem)
    const clearRenderQueue = useStore(state => state.clearRenderQueue)
    const assets = useStore(state => state.assets)
    const setIsPlaying = useStore(state => state.setIsPlaying)
    const addToast = useStore(state => state.addToast)
    const isExporting = useStore(state => state.isExporting)
    const renderPresets = useStore(state => state.renderPresets || [])
    const saveRenderPreset = useStore(state => state.saveRenderPreset)
    const deleteRenderPreset = useStore(state => state.deleteRenderPreset)

    const startRenderQueue = async () => {
        useStore.getState().setStartRenderCommand(true)
    }

    const stopRenderQueue = () => {
        useStore.getState().setStopRenderCommand(true)
    }

    return (
        <div className="w-full h-full bg-ae-panel flex flex-col text-ae-text select-none">
            <div className="h-9 shrink-0 flex items-center justify-between px-3 border-b border-ae-border bg-ae-surface">
                <div className="flex items-center gap-2 font-semibold text-xs text-ae-muted">
                    <Layers className="w-4 h-4" />
                    <span>Render Queue</span>
                </div>
                <div className="flex items-center gap-2">
                    <button 
                        onClick={clearRenderQueue}
                        disabled={isExporting || queue.length === 0}
                        className="p-1 rounded hover:bg-ae-hover text-ae-muted hover:text-white disabled:opacity-50"
                        title="Clear Queue"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    {!isExporting ? (
                        <button
                            onClick={startRenderQueue}
                            disabled={queue.length === 0}
                            className="px-3 py-1 rounded bg-ae-accent hover:bg-ae-accent/80 text-white font-medium text-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                            <Play className="w-3.5 h-3.5" />
                            Render All
                        </button>
                    ) : (
                        <button
                            onClick={stopRenderQueue}
                            className="px-3 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-medium text-xs flex items-center gap-1.5 transition-colors"
                        >
                            <StopCircle className="w-3.5 h-3.5" />
                            Stop
                        </button>
                    )}
                </div>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-2">
                {queue.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-ae-muted text-xs opacity-50">
                        <Film className="w-8 h-8 mb-2" />
                        <span>Add compositions to the render queue to batch export.</span>
                    </div>
                ) : (
                    queue.map((item, idx) => {
                        const comp = assets.find(a => a.id === item.compId)
                        const isItemRendering = item.status === 'rendering' || item.status === 'zipping'
                        const isItemDisabled = isExporting || isItemRendering || item.status === 'done'
                        return (
                            <div key={item.id} className={`bg-ae-surface border rounded overflow-hidden transition-colors ${isItemRendering ? 'border-ae-accent' : 'border-ae-border'}`}>
                                <div className="px-3 py-2 bg-black/20 flex items-center justify-between border-b border-ae-border">
                                    <div className="flex items-center gap-2 font-medium text-xs">
                                        <span className="text-ae-muted w-4">{idx + 1}.</span>
                                        <span className="text-white">{comp?.name || 'Deleted Composition'}</span>
                                        {item.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />}
                                        {item.status === 'failed' && <AlertCircle className="w-3.5 h-3.5 text-red-500" />}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {item.status === 'done' && item.downloadUrl && (
                                            <a 
                                                href={item.downloadUrl} 
                                                download={item.downloadName || `render-${item.id}.${item.format === 'png-sequence' ? 'zip' : item.format}`}
                                                className="text-ae-muted hover:text-white"
                                                title="Download Render"
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                            </a>
                                        )}
                                        {(item.status === 'done' || item.status === 'failed') && (
                                            <button
                                                onClick={() => {
                                                    if (item.downloadUrl) {
                                                        try { URL.revokeObjectURL(item.downloadUrl); } catch (_) {}
                                                    }
                                                    updateRenderQueueItem(item.id, { status: 'pending', downloadUrl: null, downloadName: null, progress: 0 });
                                                }}
                                                disabled={isExporting}
                                                className="text-ae-muted hover:text-white disabled:opacity-50 transition-colors"
                                                title="Render Again"
                                            >
                                                <RotateCcw className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                        <button 
                                            onClick={() => removeFromRenderQueue(item.id)}
                                            disabled={isExporting || isItemRendering}
                                            className="text-ae-muted hover:text-red-400 disabled:opacity-50"
                                            title="Remove Item"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </div>
                                </div>
                                
                                <div className="px-3 py-2 flex flex-wrap gap-4 text-xs">
                                    <div className="flex items-center gap-2">
                                        <span className="text-ae-muted font-semibold flex items-center gap-1">
                                            <Bookmark className="w-3 h-3 text-amber-400" />
                                            Preset:
                                        </span>
                                        <select 
                                            value={item.presetId || 'custom'}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                if (val === 'custom') {
                                                    updateRenderQueueItem(item.id, { presetId: 'custom' });
                                                } else {
                                                    const p = renderPresets.find(p => p.id === val);
                                                    if (p) {
                                                        updateRenderQueueItem(item.id, {
                                                            presetId: p.id,
                                                            format: p.format,
                                                            resScale: p.resScale,
                                                            bitrate: p.bitrate,
                                                            qualityPreset: p.qualityPreset,
                                                            exportAlpha: p.exportAlpha,
                                                            metadata: p.metadata ? { ...(item.metadata || {}), ...p.metadata } : item.metadata
                                                        });
                                                    }
                                                }
                                            }}
                                            disabled={isItemDisabled}
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 outline-none text-amber-400 font-medium cursor-pointer"
                                        >
                                            <option value="custom">Custom Settings</option>
                                            {renderPresets.map(p => (
                                                <option key={p.id} value={p.id}>{p.name}</option>
                                            ))}
                                        </select>

                                        {!isItemDisabled && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const name = prompt('Enter preset name:', `${comp?.name || 'Custom'} Preset`);
                                                    if (name && name.trim()) {
                                                        saveRenderPreset(name.trim(), item);
                                                    }
                                                }}
                                                className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40 hover:bg-amber-500/30 transition-colors text-[10px] font-medium flex items-center gap-1"
                                                title="Save current item settings as a reusable render preset"
                                            >
                                                <Save className="w-3 h-3" />
                                                Save as Preset...
                                            </button>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <span className="text-ae-muted">Format:</span>
                                        <select
                                            value={item.format}
                                            onChange={(e) => {
                                                const nextFormat = e.target.value
                                                const supportsAlpha = nextFormat === 'webm' || nextFormat === 'png-sequence'
                                                updateRenderQueueItem(item.id, {
                                                    format: nextFormat,
                                                    exportAlpha: supportsAlpha ? item.exportAlpha : false
                                                })
                                            }}
                                            disabled={isItemDisabled}
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 outline-none text-white"
                                        >
                                            <option value="mp4">MP4 Video</option>
                                            <option value="mov">MOV (QuickTime)</option>
                                            <option value="webm">WebM Video</option>
                                            <option value="png-sequence">PNG Sequence (Zip)</option>
                                        </select>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <span className="text-ae-muted">Resolution:</span>
                                        <select
                                            value={item.resScale || 1.0}
                                            onChange={(e) => updateRenderQueueItem(item.id, { resScale: parseFloat(e.target.value) || 1.0 })}
                                            disabled={isItemDisabled}
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 outline-none text-white"
                                        >
                                            <option value={1.0}>100% Full ({comp ? `${comp.width}x${comp.height}` : 'Full'})</option>
                                            <option value={0.75}>75% ({comp ? `${Math.round(comp.width * 0.75)}x${Math.round(comp.height * 0.75)}` : '75%'})</option>
                                            <option value={0.5}>50% Half ({comp ? `${Math.round(comp.width * 0.5)}x${Math.round(comp.height * 0.5)}` : '50%'})</option>
                                            <option value={0.25}>25% Quarter ({comp ? `${Math.round(comp.width * 0.25)}x${Math.round(comp.height * 0.25)}` : '25%'})</option>
                                        </select>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <span className="text-ae-muted">Quality:</span>
                                        <select
                                            value={item.qualityPreset || (item.highQuality ? 'high' : 'standard')}
                                            onChange={(e) => updateRenderQueueItem(item.id, { qualityPreset: e.target.value })}
                                            disabled={isItemDisabled}
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 outline-none text-white"
                                        >
                                            <option value="draft">Draft (4 Motion Blur Samples)</option>
                                            <option value="standard">Standard (12 Motion Blur Samples)</option>
                                            <option value="high">High (24 Motion Blur Samples + 2x SSAA)</option>
                                        </select>
                                    </div>
                                    
                                    {(item.format === 'webm' || item.format === 'png-sequence') && (
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input 
                                                type="checkbox"
                                                checked={item.exportAlpha}
                                                onChange={(e) => updateRenderQueueItem(item.id, { exportAlpha: e.target.checked })}
                                                disabled={isItemDisabled}
                                                className="accent-ae-accent cursor-pointer"
                                            />
                                            <span className="text-ae-text">Include Alpha</span>
                                        </label>
                                    )}

                                    <div className="flex items-center gap-2">
                                        <span className="text-ae-muted">FPS:</span>
                                        <input 
                                            type="number" 
                                            value={item.fps}
                                            onChange={(e) => updateRenderQueueItem(item.id, { fps: parseInt(e.target.value) || 30 })}
                                            disabled={isItemDisabled}
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 w-14 outline-none text-white text-center"
                                            min="1" max="120"
                                        />
                                    </div>

                                    {item.format !== 'png-sequence' && (
                                        <div className="flex items-center gap-2">
                                            <span className="text-ae-muted">Bitrate:</span>
                                            <select
                                                value={item.bitrate || 10000000}
                                                onChange={(e) => updateRenderQueueItem(item.id, { bitrate: parseInt(e.target.value) || 10000000 })}
                                                disabled={isItemDisabled}
                                                className="bg-black/40 border border-ae-border rounded px-2 py-0.5 outline-none text-white"
                                            >
                                                <option value={5000000}>5 Mbps</option>
                                                <option value={8000000}>8 Mbps</option>
                                                <option value={10000000}>10 Mbps (Default)</option>
                                                <option value={12000000}>12 Mbps</option>
                                                <option value={20000000}>20 Mbps (High)</option>
                                                <option value={50000000}>50 Mbps (Max)</option>
                                            </select>
                                        </div>
                                    )}

                                    <div className="flex items-center gap-1.5">
                                        <span className="text-ae-muted">Work Area:</span>
                                        <input 
                                            type="number" 
                                            step="0.1"
                                            min="0"
                                            value={item.workArea ? item.workArea[0] : 0}
                                            onChange={(e) => {
                                                const start = parseFloat(e.target.value) || 0;
                                                const end = item.workArea ? item.workArea[1] : (comp?.duration || 10);
                                                updateRenderQueueItem(item.id, { workArea: [start, Math.max(start + 0.1, end)] });
                                            }}
                                            disabled={isItemDisabled}
                                            className="bg-black/40 border border-ae-border rounded px-1.5 py-0.5 w-14 outline-none text-white text-center"
                                            title="Work Area Start (seconds)"
                                        />
                                        <span className="text-ae-muted">-</span>
                                        <input 
                                            type="number" 
                                            step="0.1"
                                            min="0.1"
                                            value={item.workArea ? item.workArea[1] : (comp?.duration || 10)}
                                            onChange={(e) => {
                                                const end = parseFloat(e.target.value) || 1;
                                                const start = item.workArea ? item.workArea[0] : 0;
                                                updateRenderQueueItem(item.id, { workArea: [Math.min(start, end - 0.1), end] });
                                            }}
                                            disabled={isItemDisabled}
                                            className="bg-black/40 border border-ae-border rounded px-1.5 py-0.5 w-14 outline-none text-white text-center"
                                            title="Work Area End (seconds)"
                                        />
                                        <span className="text-ae-muted">s</span>
                                    </div>
                                </div>

                                {item.format !== 'png-sequence' && (
                                    <RenderMetadataPanel
                                        item={item}
                                        disabled={isItemDisabled}
                                        onChange={(metadata) => updateRenderQueueItem(item.id, { metadata })}
                                    />
                                )}

                                {(isItemRendering || item.status === 'done') && (() => {
                                    const safeProgress = (item.progress !== undefined && item.progress !== null && !isNaN(item.progress) && isFinite(item.progress)) ? Math.min(100, Math.max(0, item.progress)) : 0;
                                    return (
                                        <div className="px-3 pb-2 pt-1 flex items-center gap-2">
                                            <div className="flex-1 h-1.5 bg-black/50 rounded-full overflow-hidden">
                                                <div 
                                                    className={`h-full transition-all duration-100 ${item.status === 'done' ? 'bg-green-500' : 'bg-ae-accent'}`}
                                                    style={{ width: `${safeProgress}%` }}
                                                />
                                            </div>
                                            <span className="text-[10px] font-mono text-ae-muted w-10 text-right">
                                                {item.status === 'zipping' ? 'ZIP' : `${Math.round(safeProgress)}%`}
                                            </span>
                                        </div>
                                    );
                                })()}
                            </div>
                        )
                    })
                )}
            </div>
        </div>
    )
}
