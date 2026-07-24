import React, { useEffect, useState, useRef } from 'react'
import useStore from '../store/useStore'

export default function RenderModal() {
    const isExporting = useStore(state => state.isExporting)
    const setIsExporting = useStore(state => state.setIsExporting)
    const exportProgress = useStore(state => state.exportProgress)
    const setExportProgress = useStore(state => state.setExportProgress)
    const workArea = useStore(state => state.workArea)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const activeComp = useStore(state => state.assets.find(a => a.id === activeCompositionId))
    const setIsPlaying = useStore(state => state.setIsPlaying)

    const [status, setStatus] = useState('Initializing...')
    const mediaRecorderRef = useRef(null)
    const chunksRef = useRef([])

    useEffect(() => {
        if (!isExporting || !activeComp) return

        let renderStarted = false
        setStatus('Starting render...')
        setExportProgress(0)

        // Reset playhead to start of work area
        useStore.setState({ currentTime: workArea[0] })
        setIsPlaying(true)

        // Give React a moment to render the canvas before capturing
        const startRender = setTimeout(() => {
            const canvas = document.getElementById('viewport-canvas')
            if (!canvas) {
                setStatus('Error: Canvas not found.')
                return
            }

            try {
                // Get the canvas video stream
                const canvasStream = canvas.captureStream(activeComp.fps || 30)
                let finalStream = canvasStream;
                
                // Initialize audio mixer if media elements exist
                let audioCtx = null;
                let dest = null;
                const mediaEls = window.__mediaElements;
                if (mediaEls && mediaEls.size > 0) {
                    try {
                        const AudioContext = window.AudioContext || window.webkitAudioContext;
                        if (AudioContext) {
                            audioCtx = new AudioContext();
                            dest = audioCtx.createMediaStreamDestination();
                            let addedAudio = false;

                            mediaEls.forEach((mediaEl) => {
                                if (mediaEl && (mediaEl.tagName === 'VIDEO' || mediaEl.tagName === 'AUDIO')) {
                                    // Make sure it is playing and has audio
                                    const capture = mediaEl.captureStream || mediaEl.mozCaptureStream;
                                    if (capture) {
                                        const elStream = capture.call(mediaEl);
                                        if (elStream && elStream.getAudioTracks().length > 0) {
                                            const source = audioCtx.createMediaStreamSource(elStream);
                                            source.connect(dest);
                                            addedAudio = true;
                                        }
                                    }
                                }
                            });
                            
                            if (addedAudio) {
                                finalStream = new MediaStream([
                                    ...canvasStream.getVideoTracks(),
                                    ...dest.stream.getAudioTracks()
                                ]);
                            }
                        }
                    } catch (e) {
                        console.warn("Could not mix audio:", e);
                    }
                }

                const options = { mimeType: 'video/webm; codecs=vp9' }
                let recorder = null;
                
                try {
                    recorder = new MediaRecorder(finalStream, options)
                } catch (e) {
                    // Fallback to basic webm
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
                    const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
                    const url = URL.createObjectURL(blob)
                    const a = document.createElement('a')
                    a.href = url
                    a.download = `${activeComp.name.replace(/\s+/g, '_')}_Render.webm`
                    document.body.appendChild(a)
                    a.click()
                    document.body.removeChild(a)
                    URL.revokeObjectURL(url)

                    if (audioCtx) {
                        audioCtx.close().catch(console.error);
                    }

                    setStatus('Render complete!')
                    setTimeout(() => setIsExporting(false), 2000)
                }

                recorder.start()
                renderStarted = true
                setStatus('Rendering...')
            } catch (err) {
                console.error("Render error:", err)
                setStatus('Error initializing MediaRecorder.')
            }
        }, 500)

        const interval = setInterval(() => {
            if (!renderStarted) return
            
            const current = useStore.getState().currentTime
            const duration = workArea[1] - workArea[0]
            const progress = ((current - workArea[0]) / duration) * 100
            
            setExportProgress(Math.min(100, progress))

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

        return () => {
            clearTimeout(startRender)
            clearInterval(interval)
            if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                mediaRecorderRef.current.stop()
            }
        }
    }, [isExporting, activeComp, workArea])

    if (!isExporting) return null

    return (
        <div className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center pointer-events-auto">
            <div className="bg-ae-bg p-6 rounded shadow-2xl w-[400px] border border-ae-border text-center">
                <h2 className="text-xl font-semibold mb-4 text-white">Exporting Video</h2>
                
                <div className="w-full bg-ae-trackAlt rounded-full h-3 mb-4 overflow-hidden">
                    <div 
                        className="bg-ae-accent h-3 transition-all duration-100" 
                        style={{ width: `${exportProgress}%` }}
                    />
                </div>
                
                <p className="text-ae-muted text-sm">{status}</p>
                <p className="text-ae-muted text-xs mt-2">{Math.round(exportProgress)}%</p>

                <button 
                    className="mt-6 px-4 py-2 bg-red-500/20 text-red-500 hover:bg-red-500/40 rounded transition-colors text-sm"
                    onClick={() => {
                        setIsPlaying(false)
                        setIsExporting(false)
                    }}
                >
                    Cancel Render
                </button>
            </div>
        </div>
    )
}
