import React, { useState, useRef, useEffect } from 'react'
import useStore from '../store/useStore'
import { Play, Layers, Trash2, CheckCircle2, AlertCircle, StopCircle, X, Film } from 'lucide-react'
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

    const renderSequenceItem = (item, comp) => {
        return new Promise((resolve, reject) => {
            const zip = new JSZip()
            const fpsValue = item.fps || comp.fps || 30
            const workArea = item.workArea || [0, comp.duration]
            const duration = Math.max(0.1, workArea[1] - workArea[0])
            const totalFrames = Math.ceil(duration * fpsValue)
            const frameDuration = 1 / fpsValue
            
            let currentFrame = 0
            
            useStore.setState({ currentTime: workArea[0] })
            
            const renderNextFrame = () => {
                if (!isRenderingAllRef.current) {
                    return reject(new Error('Render cancelled'))
                }
                
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        const canvas = document.getElementById('viewport-canvas')
                        if (!canvas) return reject(new Error('Canvas not found'))
                        
                        canvas.toBlob((blob) => {
                            if (!blob) return reject(new Error('Failed to generate image blob'))
                            const frameName = `frame_${String(currentFrame).padStart(5, '0')}.png`
                            zip.file(frameName, blob)
                            
                            currentFrame++
                            const progress = (currentFrame / totalFrames) * 100
                            updateRenderQueueItem(item.id, { progress: Math.min(100, Math.max(0, progress)) })
                            
                            if (currentFrame <= totalFrames) {
                                const newTime = workArea[0] + (currentFrame * frameDuration)
                                useStore.setState({ currentTime: Math.min(newTime, workArea[1]) })
                                setTimeout(renderNextFrame, 10)
                            } else {
                                updateRenderQueueItem(item.id, { progress: 100, status: 'zipping' })
                                zip.generateAsync({ type: 'blob' }).then((zipBlob) => {
                                    const url = URL.createObjectURL(zipBlob)
                                    const a = document.createElement('a')
                                    a.href = url
                                    a.download = `${comp.name.replace(/\s+/g, '_')}_Sequence.zip`
                                    a.click()
                                    URL.revokeObjectURL(url)
                                    resolve()
                                }).catch(reject)
                            }
                        }, 'image/png')
                    })
                })
            }
            
            setTimeout(renderNextFrame, 300)
        })
    }

    const renderVideoItem = (item, comp) => {
        return new Promise((resolve, reject) => {
            const fpsValue = item.fps || comp.fps || 30
            const workArea = item.workArea || [0, comp.duration]
            useStore.setState({ currentTime: workArea[0] })
            setIsPlaying(true)

            const canvas = document.getElementById('viewport-canvas')
            if (!canvas) return reject(new Error('Canvas not found'))

            let finalStream = canvas.captureStream(fpsValue)

            // Audio Mixing
            let audioCtx = null
            const mediaEls = window.__mediaElements
            if (mediaEls && mediaEls.size > 0) {
                try {
                    const AudioContext = window.AudioContext || window.webkitAudioContext
                    if (AudioContext) {
                        audioCtx = new AudioContext()
                        const dest = audioCtx.createMediaStreamDestination()
                        let addedAudio = false
                        mediaEls.forEach((mediaEl) => {
                            if (mediaEl && (mediaEl.tagName === 'VIDEO' || mediaEl.tagName === 'AUDIO')) {
                                const capture = mediaEl.captureStream || mediaEl.mozCaptureStream
                                if (capture) {
                                    const elStream = capture.call(mediaEl)
                                    if (elStream && elStream.getAudioTracks().length > 0) {
                                        const source = audioCtx.createMediaStreamSource(elStream)
                                        source.connect(dest)
                                        addedAudio = true
                                    }
                                }
                            }
                        })
                        if (addedAudio) {
                            finalStream = new MediaStream([
                                ...finalStream.getVideoTracks(),
                                ...dest.stream.getAudioTracks()
                            ])
                        }
                    }
                } catch (e) {
                    console.warn('Audio mixing fallback:', e)
                }
            }

            let mimeType = 'video/webm; codecs=vp9'
            if (item.format === 'mp4' && MediaRecorder.isTypeSupported('video/mp4')) {
                mimeType = 'video/mp4'
            } else if (!MediaRecorder.isTypeSupported(mimeType)) {
                mimeType = 'video/webm'
            }

            let recorder
            try {
                recorder = new MediaRecorder(finalStream, { mimeType })
            } catch (e) {
                recorder = new MediaRecorder(finalStream)
            }

            mediaRecorderRef.current = recorder
            chunksRef.current = []

            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
            }

            recorder.onstop = () => {
                const ext = item.format === 'mp4' && recorder.mimeType?.includes('mp4') ? 'mp4' : 'webm'
                const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = `${comp.name.replace(/\s+/g, '_')}_Render.${ext}`
                document.body.appendChild(a)
                a.click()
                document.body.removeChild(a)
                URL.revokeObjectURL(url)

                if (audioCtx) audioCtx.close().catch(console.error)
                resolve()
            }

            recorder.start()
            
            // Progress tracker
            const interval = setInterval(() => {
                if (!isRenderingAllRef.current) {
                    clearInterval(interval)
                    setIsPlaying(false)
                    if (mediaRecorderRef.current?.state === 'recording') {
                        mediaRecorderRef.current.stop()
                    }
                    return reject(new Error('Render cancelled'))
                }

                const current = useStore.getState().currentTime
                const duration = Math.max(0.1, workArea[1] - workArea[0])
                const progress = ((current - workArea[0]) / duration) * 100

                updateRenderQueueItem(item.id, { progress: Math.min(100, Math.max(0, progress)) })

                if (current >= workArea[1]) {
                    clearInterval(interval)
                    setIsPlaying(false)
                    if (mediaRecorderRef.current?.state === 'recording') {
                        mediaRecorderRef.current.stop()
                    }
                }
            }, 50)
        })
    }

    const startRenderQueue = async () => {
        setIsRenderingAll(true)
        useStore.setState({ isExporting: true }) // Global flag for engines
        
        // Save current active comp to restore later
        const originalCompId = useStore.getState().activeCompositionId

        for (let i = 0; i < queue.length; i++) {
            const item = queue[i]
            if (item.status === 'done') continue;
            if (!isRenderingAllRef.current) break;
            
            setCurrentRenderingId(item.id)
            updateRenderQueueItem(item.id, { status: 'rendering', progress: 0 })
            
            const comp = assets.find(a => a.id === item.compId)
            if (!comp) {
                updateRenderQueueItem(item.id, { status: 'failed', progress: 0 })
                continue
            }

            // Setup store for this specific render item
            useStore.setState({ 
                activeCompositionId: item.compId,
                exportAlpha: item.exportAlpha 
            })
            
            // Wait for React to switch the viewport comp
            await new Promise(r => setTimeout(r, 500))

            try {
                if (item.format === 'png-sequence') {
                    await renderSequenceItem(item, comp)
                } else {
                    await renderVideoItem(item, comp)
                }
                updateRenderQueueItem(item.id, { status: 'done', progress: 100 })
                addToast(`Finished rendering ${comp.name}`, 'success')
            } catch (err) {
                console.error('Render failed:', err)
                if (err.message !== 'Render cancelled') {
                    updateRenderQueueItem(item.id, { status: 'failed', progress: 0 })
                    addToast(`Render failed: ${err.message}`, 'error')
                }
            }
        }
        
        setIsRenderingAll(false)
        setCurrentRenderingId(null)
        useStore.setState({ isExporting: false, activeCompositionId: originalCompId })
        addToast('Render Queue Processing Complete', 'success')
    }

    const stopRenderQueue = () => {
        setIsRenderingAll(false)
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
                                    <button 
                                        onClick={() => removeFromRenderQueue(item.id)}
                                        disabled={isRendering}
                                        className="text-ae-muted hover:text-red-400 p-1 disabled:opacity-50"
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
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
                                            <option value="webm">WebM Video</option>
                                            <option value="mp4">MP4 Video</option>
                                            <option value="png-sequence">PNG Sequence</option>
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
                                            className="bg-black/40 border border-ae-border rounded px-2 py-0.5 w-16 outline-none text-white"
                                            min="1" max="120"
                                        />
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
