import React, { useState, useRef, useEffect } from 'react'
import useStore from '../store/useStore'
import { Play, Layers, Trash2, CheckCircle2, AlertCircle, StopCircle, X, Film, Download } from 'lucide-react'
import JSZip from 'jszip'

export default function RenderQueue() {
    const queue = useStore(state => state.renderQueue)
    const removeFromRenderQueue = useStore(state => state.removeFromRenderQueue)
    const updateRenderQueueItem = useStore(state => state.updateRenderQueueItem)
    const clearRenderQueue = useStore(state => state.clearRenderQueue)
    const assets = useStore(state => state.assets)
    const setIsPlaying = useStore(state => state.setIsPlaying)
    const addToast = useStore(state => state.addToast)

    const [isRenderingAll, setIsRenderingAll] = useState(false)
    const [currentRenderingId, setCurrentRenderingId] = useState(null)
    const mediaRecorderRef = useRef(null)
    const chunksRef = useRef([])
    const isRenderingAllRef = useRef(false)

    useEffect(() => {
        isRenderingAllRef.current = isRenderingAll;
    }, [isRenderingAll])

    const startRenderQueue = async () => {
        useStore.getState().setStartRenderCommand(true)
    }

    const stopRenderQueue = () => {
        useStore.getState().setStopRenderCommand(true)
    }

    return (
        <div className="w-full h-full bg-ae-panel flex flex-col text-ae-text select-none">
            {/* Header */}
            <div className="h-9 shrink-0 flex items-center justify-between px-3 border-b border-ae-border bg-ae-surface">
                <div className="flex items-center gap-2 font-semibold text-xs text-ae-muted">
                    <Layers className="w-4 h-4" />
                    <span>Render Queue</span>
                </div>
                <div className="flex items-center gap-2">
                    <button 
                        onClick={clearRenderQueue}
                        disabled={isRenderingAll || queue.length === 0}
                        className="p-1 rounded hover:bg-ae-hover text-ae-muted hover:text-white disabled:opacity-50"
                        title="Clear Queue"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    {!isRenderingAll ? (
                        <button
                            onClick={startRenderQueue}
                            disabled={queue.length === 0 || queue.every(i => i.status === 'done')}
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

            {/* Queue List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-2">
                {queue.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-ae-muted text-xs opacity-50">
                        <Film className="w-8 h-8 mb-2" />
                        <span>Add compositions to the render queue to batch export.</span>
                    </div>
                ) : (
                    queue.map((item, idx) => {
                        const comp = assets.find(a => a.id === item.compId)
                        const isRendering = item.id === currentRenderingId
                        return (
                            <div key={item.id} className={`bg-ae-surface border rounded overflow-hidden transition-colors ${isRendering ? 'border-ae-accent' : 'border-ae-border'}`}>
                                {/* Item Header */}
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
                                            >
                                                <Download className="w-3.5 h-3.5" />
                                            </a>
                                        )}
                                        <button 
                                            onClick={() => removeFromRenderQueue(item.id)}
                                            disabled={isRendering}
                                            className="text-ae-muted hover:text-red-400 disabled:opacity-50"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </div>
                                </div>
                                
                                {/* Item Settings */}
                                <div className="px-3 py-2 flex flex-wrap gap-4 text-xs">
                                    <div className="flex items-center gap-2">
                                        <span className="text-ae-muted">Format:</span>
                                        <select 
                                            value={item.format}
                                            onChange={(e) => updateRenderQueueItem(item.id, { format: e.target.value })}
                                            disabled={isRendering || item.status === 'done'}
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 outline-none text-white"
                                        >
                                            <option value="mp4">MP4 Video</option>
                                            <option value="mov">MOV (QuickTime)</option>
                                            <option value="webm">WebM Video</option>
                                            <option value="png-sequence">PNG Sequence (Zip)</option>
                                        </select>
                                    </div>
                                    
                                    {(item.format === 'webm' || item.format === 'png-sequence') && (
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input 
                                                type="checkbox"
                                                checked={item.exportAlpha}
                                                onChange={(e) => updateRenderQueueItem(item.id, { exportAlpha: e.target.checked })}
                                                disabled={isRendering || item.status === 'done'}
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
                                            disabled={isRendering || item.status === 'done'}
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 w-14 outline-none text-white text-center"
                                            min="1" max="120"
                                        />
                                    </div>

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
                                            disabled={isRendering || item.status === 'done'}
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
                                            disabled={isRendering || item.status === 'done'}
                                            className="bg-black/40 border border-ae-border rounded px-1.5 py-0.5 w-14 outline-none text-white text-center"
                                            title="Work Area End (seconds)"
                                        />
                                        <span className="text-ae-muted">s</span>
                                    </div>
                                </div>

                                {/* Progress Bar */}
                                {(isRendering || item.status === 'done' || item.status === 'zipping') && (
                                    <div className="px-3 pb-2 pt-1 flex items-center gap-2">
                                        <div className="flex-1 h-1.5 bg-black/50 rounded-full overflow-hidden">
                                            <div 
                                                className={`h-full transition-all duration-100 ${item.status === 'done' ? 'bg-green-500' : 'bg-ae-accent'}`}
                                                style={{ width: `${item.progress}%` }}
                                            />
                                        </div>
                                        <span className="text-[10px] font-mono text-ae-muted w-10 text-right">
                                            {item.status === 'zipping' ? 'ZIP' : `${Math.round(item.progress)}%`}
                                        </span>
                                    </div>
                                )}
                            </div>
                        )
                    })
                )}
            </div>
        </div>
    )
}
