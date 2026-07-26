import React, { useEffect, useState, useRef } from 'react'
import useStore from '../store/useStore'
import { Download, Film, CheckCircle2, AlertCircle, X } from 'lucide-react'

export default function RenderModal() {
    const isExporting = useStore(state => state.isExporting)
    const setIsExporting = useStore(state => state.setIsExporting)
    const exportProgress = useStore(state => state.exportProgress)
    const setExportProgress = useStore(state => state.setExportProgress)
    const workArea = useStore(state => state.workArea)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const activeComp = useStore(state => state.assets.find(a => a.id === activeCompositionId))
    const setIsPlaying = useStore(state => state.setIsPlaying)
    const addToast = useStore(state => state.addToast)

    const exportAlpha = useStore(state => state.exportAlpha)
    const setExportAlpha = useStore(state => state.setExportAlpha)

    const [format, setFormat] = useState('webm') // 'webm', 'mp4', 'png', 'json'
    const [fps, setFps] = useState(30)
    const [isRendering, setIsRendering] = useState(false)
    const [status, setStatus] = useState('Ready to export')
    const mediaRecorderRef = useRef(null)
    const chunksRef = useRef([])

    useEffect(() => {
        if (!isExporting || !activeComp) return
        setIsRendering(false)
        setStatus('Ready to render composition')
    }, [isExporting, activeComp])

    const startExportProcess = () => {
        if (!activeComp) return
        setIsRendering(true)
        setStatus('Starting render...')
        setExportProgress(0)

        // Reset playhead to start of work area
        useStore.setState({ currentTime: workArea[0] })
        setIsPlaying(true)

        // Single Image Frame Export
        if (format === 'png') {
            setTimeout(() => {
                const canvas = document.getElementById('viewport-canvas')
                if (canvas) {
                    const dataUrl = canvas.toDataURL('image/png')
                    const a = document.createElement('a')
                    a.href = dataUrl
                    a.download = `${activeComp.name.replace(/\s+/g, '_')}_Frame.png`
                    a.click()
                    addToast('Exported current frame as PNG', 'success', 'Export Complete')
                }
                setIsPlaying(false)
                setIsRendering(false)
                setIsExporting(false)
            }, 300)
            return
        }

        // JSON Project Export
        if (format === 'json') {
            const state = useStore.getState()
            const exportData = {
                id: state.projectId,
                name: state.projectName,
                data: {
                    assets: state.assets.map(a => { const { file, url, ...rest } = a; return rest }),
                    openCompositions: state.openCompositions,
                    activeCompositionId: state.activeCompositionId,
                    workArea: state.workArea,
                    zoom: state.zoom
                }
            }
            const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `${state.projectName.replace(/\s+/g, '_')}_Project.json`
            a.click()
            URL.revokeObjectURL(url)
            addToast('Project backup exported as JSON', 'success', 'Export Complete')
            setIsPlaying(false)
            setIsRendering(false)
            setIsExporting(false)
            return
        }

        // Video Stream Capturing (WebM / MP4)
        let renderStarted = false
        const startRenderTimeout = setTimeout(() => {
            const canvas = document.getElementById('viewport-canvas')
            if (!canvas) {
                setStatus('Error: Canvas element not found.')
                setIsRendering(false)
                return
            }

            try {
                const canvasStream = canvas.captureStream(fps || activeComp.fps || 30)
                let finalStream = canvasStream

                // Mix Audio elements if present
                let audioCtx = null
                let dest = null
                const mediaEls = window.__mediaElements
                if (mediaEls && mediaEls.size > 0) {
                    try {
                        const AudioContext = window.AudioContext || window.webkitAudioContext
                        if (AudioContext) {
                            audioCtx = new AudioContext()
                            dest = audioCtx.createMediaStreamDestination()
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
                                    ...canvasStream.getVideoTracks(),
                                    ...dest.stream.getAudioTracks()
                                ])
                            }
                        }
                    } catch (e) {
                        console.warn('Audio mixing fallback:', e)
                    }
                }

                // Choose mimeType based on user format selection and browser support
                let mimeType = 'video/webm; codecs=vp9'
                if (format === 'mp4' && MediaRecorder.isTypeSupported('video/mp4')) {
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
                    if (e.data && e.data.size > 0) {
                        chunksRef.current.push(e.data)
                    }
                }

                recorder.onstop = () => {
                    const ext = format === 'mp4' && recorder.mimeType?.includes('mp4') ? 'mp4' : 'webm'
                    const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = `${activeComp.name.replace(/\s+/g, '_')}_Render.${ext}`
                    document.body.appendChild(a)
                    a.click()
                    document.body.removeChild(a)
                    URL.revokeObjectURL(url)

                    if (audioCtx) {
                        audioCtx.close().catch(console.error)
                    }

                    setStatus('Export Complete!')
                    addToast(`Video render finished (${ext.toUpperCase()})`, 'success', 'Export Complete')
                    setTimeout(() => {
                        setIsRendering(false)
                        setIsExporting(false)
                    }, 1200)
                }

                recorder.start()
                renderStarted = true
                setStatus('Rendering frames...')
            } catch (err) {
                console.error('Render error:', err)
                setStatus('Error initializing video recorder.')
                setIsRendering(false)
            }
        }, 300)

        const interval = setInterval(() => {
            if (!renderStarted) return

            const current = useStore.getState().currentTime
            const duration = Math.max(0.1, workArea[1] - workArea[0])
            const progress = ((current - workArea[0]) / duration) * 100

            setExportProgress(Math.min(100, Math.max(0, progress)))

            // Stop condition
            if (current >= workArea[1]) {
                clearInterval(interval)
                setIsPlaying(false)
                if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                    mediaRecorderRef.current.stop()
                    setStatus('Finalizing video file...')
                }
            }
        }, 50)
    }

    if (!isExporting) return null

    return (
        <div className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-ae-panel border border-ae-border rounded-lg shadow-2xl w-full max-w-md flex flex-col overflow-hidden text-ae-text select-none animate-in zoom-in-95 duration-150">
                {/* MODAL HEADER */}
                <div className="h-10 px-4 bg-ae-surface border-b border-ae-border flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2 font-semibold text-xs text-ae-text">
                        <Film className="w-4 h-4 text-ae-accent" />
                        <span>Export Composition Render</span>
                    </div>
                    {!isRendering && (
                        <button
                            onClick={() => setIsExporting(false)}
                            className="text-ae-muted hover:text-ae-text p-1 rounded hover:bg-ae-hover transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>

                {/* MODAL BODY */}
                <div className="p-5 space-y-4 text-xs">
                    {!isRendering ? (
                        <>
                            {/* Format Selection */}
                            <div className="space-y-1">
                                <label className="text-ae-muted text-[10px] font-medium block uppercase tracking-wider">Export Format</label>
                                <div className="grid grid-cols-2 gap-2">
                                    {[
                                        { id: 'webm', label: 'WebM Video', desc: 'VP9 / Alpha Channel' },
                                        { id: 'mp4', label: 'MP4 Video', desc: 'H.264 / High Compatibility' },
                                        { id: 'png', label: 'PNG Image Frame', desc: 'Single Frame Snapshot' },
                                        { id: 'json', label: 'JSON Backup', desc: 'Full Project Data' },
                                    ].map(item => (
                                        <button
                                            key={item.id}
                                            onClick={() => setFormat(item.id)}
                                            className={`p-2.5 rounded border text-left transition-colors flex flex-col justify-between ${
                                                format === item.id
                                                    ? 'bg-ae-accent/20 border-ae-accent text-white font-semibold'
                                                    : 'bg-black/30 border-ae-border/60 hover:bg-ae-hover text-ae-muted hover:text-ae-text'
                                            }`}
                                        >
                                            <span className="text-2xs font-semibold">{item.label}</span>
                                            <span className="text-[9px] opacity-70 mt-0.5">{item.desc}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* FPS Settings */}
                            {(format === 'webm' || format === 'mp4') && (
                                <div className="space-y-1">
                                    <label className="text-ae-muted text-[10px] font-medium block uppercase tracking-wider">Frame Rate (FPS)</label>
                                    <div className="flex items-center gap-2">
                                        {[24, 30, 60].map(val => (
                                            <button
                                                key={val}
                                                onClick={() => setFps(val)}
                                                className={`flex-1 py-1 rounded text-2xs font-mono font-medium border transition-colors ${
                                                    fps === val
                                                        ? 'bg-ae-accent text-white border-ae-accent font-semibold'
                                                        : 'bg-black/30 text-ae-muted border-ae-border/60 hover:text-ae-text'
                                                }`}
                                            >
                                                {val} FPS
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Alpha Channel Option */}
                            {(format === 'webm' || format === 'png') && (
                                <div className="pt-1">
                                    <label className="flex items-center gap-2 cursor-pointer text-xs text-ae-text select-none bg-black/20 p-2 rounded border border-ae-border/40 hover:bg-black/30 transition-colors">
                                        <input
                                            type="checkbox"
                                            checked={exportAlpha}
                                            onChange={(e) => setExportAlpha(e.target.checked)}
                                            className="w-4 h-4 accent-ae-accent cursor-pointer rounded"
                                        />
                                        <div className="flex flex-col">
                                            <span className="font-semibold text-2xs">Transparent Background (+ Alpha Video)</span>
                                            <span className="text-[9px] text-ae-muted">Exports true RGBA transparent background when no background solid is present</span>
                                        </div>
                                    </label>
                                </div>
                            )}

                            {/* Render Range Summary */}
                            <div className="bg-black/40 border border-ae-border/60 rounded p-2.5 text-2xs space-y-1 text-ae-muted font-mono">
                                <div className="flex justify-between">
                                    <span>Composition:</span>
                                    <span className="text-ae-text">{activeComp?.name}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span>Resolution:</span>
                                    <span className="text-ae-text">{activeComp?.width} x {activeComp?.height}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span>Work Area:</span>
                                    <span className="text-ae-text">{workArea[0].toFixed(1)}s - {workArea[1].toFixed(1)}s ({(workArea[1] - workArea[0]).toFixed(1)}s)</span>
                                </div>
                            </div>
                        </>
                    ) : (
                        <div className="space-y-3 py-2 text-center">
                            <div className="w-full bg-black/50 border border-ae-border rounded-full h-3.5 overflow-hidden">
                                <div
                                    className="bg-ae-accent h-full transition-all duration-100 rounded-full"
                                    style={{ width: `${exportProgress}%` }}
                                />
                            </div>
                            <div className="flex items-center justify-between text-2xs font-mono text-ae-muted">
                                <span>{status}</span>
                                <span className="font-bold text-ae-accent">{Math.round(exportProgress)}%</span>
                            </div>
                        </div>
                    )}
                </div>

                {/* MODAL FOOTER */}
                <div className="h-12 px-4 bg-ae-surface border-t border-ae-border flex items-center justify-between shrink-0 text-2xs">
                    <button
                        onClick={() => {
                            setIsPlaying(false)
                            setIsRendering(false)
                            setIsExporting(false)
                        }}
                        className="px-3 py-1.5 rounded border border-ae-border hover:bg-ae-hover text-ae-muted hover:text-ae-text transition-colors"
                    >
                        {isRendering ? 'Cancel Render' : 'Close'}
                    </button>

                    {!isRendering && (
                        <button
                            onClick={startExportProcess}
                            className="px-4 py-1.5 rounded bg-ae-accent hover:bg-ae-accent/80 text-white font-semibold transition-colors flex items-center gap-1.5 shadow-sm"
                        >
                            <Download className="w-3.5 h-3.5" />
                            <span>Start Export</span>
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}
