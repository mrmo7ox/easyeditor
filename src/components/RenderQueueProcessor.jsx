import React, { useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import RenderEngine from '../engine/RenderEngine'
import JSZip from 'jszip'

export default function RenderQueueProcessor() {
    const queue = useStore(state => state.renderQueue)
    const updateRenderQueueItem = useStore(state => state.updateRenderQueueItem)
    const assets = useStore(state => state.assets)
    const setIsPlaying = useStore(state => state.setIsPlaying)
    const addToast = useStore(state => state.addToast)
    
    const startRenderCommand = useStore(state => state.startRenderCommand)
    const stopRenderCommand = useStore(state => state.stopRenderCommand)
    
    const mediaRecorderRef = useRef(null)
    const chunksRef = useRef([])
    const isRenderingAllRef = useRef(false)
    const headlessCanvasRef = useRef(null)

    useEffect(() => {
        if (startRenderCommand && !isRenderingAllRef.current) {
            console.log('[RenderQueueProcessor] 🚀 Received startRenderCommand signal. Initializing queue render...');
            startRenderQueue()
        }
    }, [startRenderCommand])

    useEffect(() => {
        if (stopRenderCommand) {
            console.log('[RenderQueueProcessor] 🛑 Received stopRenderCommand signal. Cancelling renders...');
            isRenderingAllRef.current = false
            useStore.setState({ stopRenderCommand: false, startRenderCommand: false })
        }
    }, [stopRenderCommand])

    const getCanvas = () => {
        if (headlessCanvasRef.current) return headlessCanvasRef.current;
        return document.getElementById('viewport-canvas');
    }

    const renderSequenceItem = (item, comp) => {
        return new Promise((resolve, reject) => {
            console.log(`[RenderQueueProcessor] 🖼️ Starting PNG Sequence render for "${comp.name}" (${comp.width}x${comp.height})`);
            const zip = new JSZip()
            const fpsValue = item.fps || comp.fps || 30
            const workArea = item.workArea || [0, comp.duration]
            const duration = Math.max(0.1, workArea[1] - workArea[0])
            const totalFrames = Math.ceil(duration * fpsValue)
            const frameDuration = 1 / fpsValue
            
            let currentFrame = 0
            useStore.setState({ currentTime: workArea[0] })

            const canvas = getCanvas()
            if (!canvas) {
                console.error('[RenderQueueProcessor] ❌ Canvas element not found!');
                return reject(new Error('Canvas element not found'))
            }

            canvas.width = comp.width || 1920;
            canvas.height = comp.height || 1080;

            const engine = new RenderEngine(canvas, () => useStore.getState());
            engine.start();
            
            const renderNextFrame = () => {
                if (!isRenderingAllRef.current) {
                    engine.stop();
                    console.log('[RenderQueueProcessor] ⚠️ Render sequence cancelled by user.');
                    return reject(new Error('Render cancelled'))
                }
                
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        canvas.toBlob((blob) => {
                            if (!blob) {
                                engine.stop();
                                console.error('[RenderQueueProcessor] ❌ Failed to generate blob for frame', currentFrame);
                                return reject(new Error('Failed to generate image blob'))
                            }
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
                                engine.stop();
                                console.log('[RenderQueueProcessor] 📦 PNG frames complete. Generating ZIP archive...');
                                updateRenderQueueItem(item.id, { progress: 100, status: 'zipping' })
                                zip.generateAsync({ type: 'blob' }).then((zipBlob) => {
                                    console.log(`[RenderQueueProcessor] 💾 ZIP generated (${(zipBlob.size / 1024 / 1024).toFixed(2)} MB). Triggering download...`);
                                    const url = URL.createObjectURL(zipBlob)
                                    const downloadName = `${comp.name.replace(/\s+/g, '_')}_Sequence.zip`;
                                    updateRenderQueueItem(item.id, { downloadUrl: url, downloadName })
                                    
                                    const a = document.createElement('a')
                                    a.href = url
                                    a.download = downloadName
                                    document.body.appendChild(a)
                                    a.click()
                                    document.body.removeChild(a)
                                    resolve()
                                }).catch(err => {
                                    engine.stop();
                                    console.error('[RenderQueueProcessor] ❌ ZIP generation failed:', err);
                                    reject(err)
                                })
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
            console.log(`[RenderQueueProcessor] 🎬 Starting Video render for "${comp.name}" | Format: ${item.format} | Target FPS: ${fpsValue} | WorkArea: ${workArea[0]}s - ${workArea[1]}s`);
            
            useStore.setState({ currentTime: workArea[0] })
            setIsPlaying(true)

            const canvas = getCanvas()
            if (!canvas) {
                console.error('[RenderQueueProcessor] ❌ Export canvas not found!');
                return reject(new Error('Export canvas not found'))
            }

            canvas.width = comp.width || 1920;
            canvas.height = comp.height || 1080;

            // Instantiate dedicated RenderEngine for this export canvas
            const engine = new RenderEngine(canvas, () => useStore.getState());
            engine.start();

            console.log('[RenderQueueProcessor] 🎨 Dedicated RenderEngine initialized & started on export canvas');

            let finalStream = canvas.captureStream(fpsValue)
            console.log(`[RenderQueueProcessor] 📡 Captured stream from canvas (${finalStream.getVideoTracks().length} video tracks)`);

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
                            console.log('[RenderQueueProcessor] 🔊 Audio tracks successfully mixed into output stream');
                        }
                    }
                } catch (e) {
                    console.warn('[RenderQueueProcessor] ⚠️ Audio mixing fallback:', e)
                }
            }

            let mimeType = 'video/webm; codecs=vp9'
            if (!MediaRecorder.isTypeSupported(mimeType)) {
                mimeType = 'video/webm; codecs=vp8'
            }
            if (!MediaRecorder.isTypeSupported(mimeType)) {
                mimeType = 'video/webm'
            }

            console.log(`[RenderQueueProcessor] 🎥 MediaRecorder chosen mimeType: "${mimeType}" for requested format: "${item.format}"`);

            let recorder
            const recorderOptions = { 
                mimeType,
                videoBitsPerSecond: 50000000, // 50 Mbps for high quality / pixel perfect
                audioBitsPerSecond: 320000    // 320 kbps for high quality audio
            };
            
            try {
                recorder = new MediaRecorder(finalStream, recorderOptions)
            } catch (e) {
                console.warn('[RenderQueueProcessor] ⚠️ Primary MediaRecorder init failed, falling back to default:', e);
                recorder = new MediaRecorder(finalStream, { videoBitsPerSecond: 50000000 })
            }

            mediaRecorderRef.current = recorder
            chunksRef.current = []

            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) {
                    chunksRef.current.push(e.data)
                    console.log(`[RenderQueueProcessor] 📦 Received chunk: ${e.data.size} bytes (Total chunks: ${chunksRef.current.length})`);
                }
            }

            recorder.onstop = () => {
                engine.stop();
                let ext = item.format || 'webm'
                if (item.format === 'mov') ext = 'mov'
                else if (item.format === 'mp4') ext = 'mp4'
                else if (recorder.mimeType?.includes('mp4')) ext = 'mp4'
                else ext = 'webm'
                
                const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
                const sizeMB = (blob.size / 1024 / 1024).toFixed(2);
                console.log(`[RenderQueueProcessor] 💾 Recording stopped. Final blob size: ${sizeMB} MB (${blob.size} bytes) | Format: .${ext}`);

                const url = URL.createObjectURL(blob)
                const downloadName = `${comp.name.replace(/\s+/g, '_')}_Render.${ext}`;

                // Store url in render queue item for manual download if needed
                updateRenderQueueItem(item.id, { downloadUrl: url, downloadName })
                
                console.log(`[RenderQueueProcessor] ⬇️ Triggering auto-download: "${downloadName}"`);
                const a = document.createElement('a')
                a.href = url
                a.download = downloadName
                document.body.appendChild(a)
                a.click()
                document.body.removeChild(a)

                if (audioCtx) audioCtx.close().catch(console.error)
                resolve()
            }

            const recorderStartTime = performance.now()
            recorder.start(100) // Collect chunks every 100ms
            console.log('[RenderQueueProcessor] ▶️ MediaRecorder started');
            
            // Progress tracker
            const interval = setInterval(() => {
                if (!isRenderingAllRef.current) {
                    clearInterval(interval)
                    engine.stop();
                    setIsPlaying(false)
                    if (mediaRecorderRef.current?.state === 'recording') {
                        mediaRecorderRef.current.stop()
                    }
                    console.log('[RenderQueueProcessor] ⚠️ Render loop cancelled by user');
                    return reject(new Error('Render cancelled'))
                }

                const current = useStore.getState().currentTime
                const duration = Math.max(0.1, workArea[1] - workArea[0])
                const progress = ((current - workArea[0]) / duration) * 100

                updateRenderQueueItem(item.id, { progress: Math.min(100, Math.max(0, progress)) })
                console.log(`[RenderQueueProcessor] ⏳ Progress: ${Math.round(progress)}% (${current.toFixed(2)}s / ${workArea[1]}s)`);

                if (current >= workArea[1]) {
                    clearInterval(interval)
                    setIsPlaying(false)

                    const elapsed = performance.now() - recorderStartTime;
                    const minDuration = 1500; // Minimum 1.5s real time for MediaRecorder encoder init
                    const waitTime = Math.max(150, minDuration - elapsed);

                    console.log(`[RenderQueueProcessor] 🏁 Reached end of work area (Elapsed: ${Math.round(elapsed)}ms). Flushing & stopping MediaRecorder in ${Math.round(waitTime)}ms...`);
                    
                    try { mediaRecorderRef.current?.requestData() } catch (e) {}
                    setTimeout(() => {
                        if (mediaRecorderRef.current?.state === 'recording') {
                            mediaRecorderRef.current.stop()
                        }
                    }, waitTime)
                }
            }, 100)
        })
    }

    const startRenderQueue = async () => {
        isRenderingAllRef.current = true
        useStore.setState({ isExporting: true })
        console.log('[RenderQueueProcessor] 🏁 startRenderQueue invoked. Setting isExporting: true');

        const originalCompId = useStore.getState().activeCompositionId
        const originalWorkArea = useStore.getState().workArea
        const currentQueue = useStore.getState().renderQueue;

        console.log(`[RenderQueueProcessor] 📋 Queue contains ${currentQueue.length} items.`);

        for (let i = 0; i < currentQueue.length; i++) {
            const item = currentQueue[i]
            if (item.status === 'done') {
                console.log(`[RenderQueueProcessor] ⏩ Item ${i + 1} (${item.id}) is already done. Skipping.`);
                continue;
            }
            if (!isRenderingAllRef.current) break;
            
            console.log(`[RenderQueueProcessor] 🔄 Processing item ${i + 1}/${currentQueue.length} (ID: ${item.id}, CompID: ${item.compId})`);
            updateRenderQueueItem(item.id, { status: 'rendering', progress: 0 })
            
            const currentAssets = useStore.getState().assets;
            const comp = currentAssets.find(a => a.id === item.compId)
            if (!comp) {
                console.error(`[RenderQueueProcessor] ❌ Composition with ID ${item.compId} not found in assets!`);
                updateRenderQueueItem(item.id, { status: 'failed', progress: 0 })
                continue
            }

            const itemWorkArea = item.workArea || [0, comp.duration || 10];
            console.log(`[RenderQueueProcessor] 🎯 Setting activeComp: ${item.compId}, exportAlpha: ${item.exportAlpha}, workArea: [${itemWorkArea[0]}, ${itemWorkArea[1]}]`);

            useStore.setState({ 
                activeCompositionId: item.compId,
                exportAlpha: item.exportAlpha,
                workArea: itemWorkArea
            })
            
            await new Promise(r => setTimeout(r, 300))

            try {
                if (item.format === 'png-sequence') {
                    await renderSequenceItem(item, comp)
                } else {
                    await renderVideoItem(item, comp)
                }
                updateRenderQueueItem(item.id, { status: 'done', progress: 100 })
                addToast(`Finished rendering ${comp.name}`, 'success')
                console.log(`[RenderQueueProcessor] ✅ Successfully rendered ${comp.name}`);
            } catch (err) {
                console.error('[RenderQueueProcessor] ❌ Render error:', err)
                if (err.message !== 'Render cancelled') {
                    updateRenderQueueItem(item.id, { status: 'failed', progress: 0 })
                    addToast(`Render failed: ${err.message}`, 'error')
                }
            }
        }
        
        isRenderingAllRef.current = false
        useStore.setState({ 
            isExporting: false, 
            activeCompositionId: originalCompId, 
            workArea: originalWorkArea,
            startRenderCommand: false 
        })
        console.log('[RenderQueueProcessor] 🎉 All items in Render Queue finished processing.');
        addToast('Render Queue Processing Complete', 'success')
    }

    return (
        <canvas
            ref={headlessCanvasRef}
            id="render-queue-headless-canvas"
            width={1920}
            height={1080}
            style={{
                position: 'fixed',
                left: -9999,
                top: -9999,
                width: 1,
                height: 1,
                opacity: 0,
                pointerEvents: 'none'
            }}
        />
    )
}
