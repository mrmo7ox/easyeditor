import { useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import RenderEngine from '../engine/RenderEngine'
import { renderOfflineAudioMix } from '../engine/offlineAudioMix'
import { buildMetadataTags, cameraStyleFileName, normalizeExportMetadata, resolveDate } from '../engine/exportMetadata'
import { setIsobmffCreationTime } from '../engine/isobmffTimestamps'
import JSZip from 'jszip'
import { Output, Mp4OutputFormat, MovOutputFormat, WebMOutputFormat, BufferTarget, CanvasSource, AudioBufferSource, getFirstEncodableAudioCodec } from 'mediabunny'

const CANCELLED_MESSAGE = 'Render cancelled'
const AUDIO_BITRATE = 320000

const QUALITY_PRESETS = {
    draft: { shutterSamples: 4, superSample: false },
    standard: { shutterSamples: 12, superSample: false },
    high: { shutterSamples: 24, superSample: true },
}

function getQualitySettings(item) {
    const preset = item.qualityPreset || (item.highQuality ? 'high' : 'standard')
    return { preset, ...(QUALITY_PRESETS[preset] || QUALITY_PRESETS.standard) }
}

function getTotalFrames(duration, fps) {
    return Math.max(1, Math.ceil(duration * fps - 1e-6))
}

function isCancelError(err) {
    return err?.message === CANCELLED_MESSAGE
}

function triggerDownload(url, downloadName) {
    const a = document.createElement('a')
    a.href = url
    a.download = downloadName
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
}

function toSafeProgress(done, total) {
    const raw = total > 0 ? (done / total) * 100 : 0
    return Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0
}

function revokeUrl(url) {
    try {
        URL.revokeObjectURL(url)
    } catch (e) {
        console.warn('[RenderQueueProcessor] Could not revoke object URL', e)
    }
}

export default function RenderQueueProcessor() {
    const updateRenderQueueItem = useStore(state => state.updateRenderQueueItem)
    const setIsPlaying = useStore(state => state.setIsPlaying)
    const addToast = useStore(state => state.addToast)
    const startRenderCommand = useStore(state => state.startRenderCommand)
    const stopRenderCommand = useStore(state => state.stopRenderCommand)

    const isRenderingAllRef = useRef(false)
    const headlessCanvasRef = useRef(null)
    const downsampleCanvasRef = useRef(null)

    const assertNotCancelled = () => {
        if (!isRenderingAllRef.current) throw new Error(CANCELLED_MESSAGE)
    }

    const getEncodingCanvas = (renderCanvas, comp, resScale) => {
        const targetW = Math.max(16, Math.round((comp.width || 1920) * resScale))
        const targetH = Math.max(16, Math.round((comp.height || 1080) * resScale))
        if (renderCanvas.width === targetW && renderCanvas.height === targetH) return renderCanvas

        if (!downsampleCanvasRef.current) downsampleCanvasRef.current = document.createElement('canvas')
        const dsCanvas = downsampleCanvasRef.current
        if (dsCanvas.width !== targetW) dsCanvas.width = targetW
        if (dsCanvas.height !== targetH) dsCanvas.height = targetH

        const ctx = dsCanvas.getContext('2d')
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.clearRect(0, 0, targetW, targetH)
        ctx.drawImage(renderCanvas, 0, 0, renderCanvas.width, renderCanvas.height, 0, 0, targetW, targetH)
        return dsCanvas
    }

    const createExportSession = async (item, comp) => {
        const canvas = headlessCanvasRef.current
        if (!canvas) throw new Error('Export canvas not found')
        const fps = item.fps || comp.fps || 30
        const workArea = item.workArea || [0, comp.duration || 10]
        const duration = Math.max(0.1, workArea[1] - workArea[0])
        const session = {
            canvas,
            fps,
            workArea,
            frameDuration: 1 / fps,
            totalFrames: getTotalFrames(duration, fps),
            resScale: item.resScale || 1.0,
            engine: new RenderEngine(canvas, () => useStore.getState(), { headless: true }),
        }
        try {
            await session.engine.loadFonts(comp.id)
            await session.engine.preloadMedia(comp.id)
            assertNotCancelled()
            await session.engine.renderFrameForExport(workArea[0], fps)
        } catch (err) {
            session.engine.dispose()
            throw err
        }
        return session
    }

    const renderSessionFrame = async (session, comp, frameIndex) => {
        assertNotCancelled()
        const t = session.workArea[0] + frameIndex * session.frameDuration
        await session.engine.renderFrameForExport(t, session.fps)
        return getEncodingCanvas(session.canvas, comp, session.resScale)
    }

    const renderAudioMix = (comp, session) => renderOfflineAudioMix({
        assets: useStore.getState().assets,
        rootCompId: comp.id,
        workArea: session.workArea,
        fps: session.fps,
    }).catch((err) => {
        console.warn('[RenderQueueProcessor] Offline audio rendering failed, exporting without audio:', err)
        return null
    })

    const renderSequenceItem = async (item, comp) => {
        setIsPlaying(false)
        const session = await createExportSession(item, comp)
        try {
            console.log(`[RenderQueueProcessor] Starting PNG sequence render for "${comp.name}" (${session.totalFrames} frames)`)
            const zip = new JSZip()
            for (let i = 0; i < session.totalFrames; i++) {
                const frameCanvas = await renderSessionFrame(session, comp, i)
                const blob = await new Promise((resolve) => frameCanvas.toBlob(resolve, 'image/png'))
                if (!blob) throw new Error(`Failed to encode frame ${i}`)
                zip.file(`frame_${String(i).padStart(5, '0')}.png`, blob)
                updateRenderQueueItem(item.id, { progress: toSafeProgress(i + 1, session.totalFrames) })
                if (i % 5 === 0) await new Promise(r => setTimeout(r, 0))
            }

            updateRenderQueueItem(item.id, { progress: 100, status: 'zipping' })
            const zipBlob = await zip.generateAsync({ type: 'blob' })
            assertNotCancelled()

            const url = URL.createObjectURL(zipBlob)
            const downloadName = `${comp.name.replace(/\s+/g, '_')}_Sequence.zip`
            updateRenderQueueItem(item.id, { downloadUrl: url, downloadName })
            triggerDownload(url, downloadName)
        } finally {
            session.engine.dispose()
        }
    }

    const getContainer = (item) => {
        if (item.format === 'webm' || item.exportAlpha === true) return 'webm'
        return item.format === 'mov' ? 'mov' : 'mp4'
    }

    const getMediabunnyFormat = (container, metadataFormat) => {
        const isobmffOptions = metadataFormat ? { metadataFormat } : undefined
        if (container === 'webm') {
            return { outputFormat: new WebMOutputFormat(), codec: 'vp9', audioCodec: 'opus', mimeType: 'video/webm', ext: 'webm' }
        }
        if (container === 'mov') {
            return { outputFormat: new MovOutputFormat(isobmffOptions), codec: 'avc', audioCodec: 'aac', mimeType: 'video/quicktime', ext: 'mov' }
        }
        return { outputFormat: new Mp4OutputFormat(isobmffOptions), codec: 'avc', audioCodec: 'aac', mimeType: 'video/mp4', ext: 'mp4' }
    }

    const getRenderFileName = (comp, ext, metadata) => metadata?.cameraFileName
        ? cameraStyleFileName(ext)
        : `${comp.name.replace(/\s+/g, '_')}_Render.${ext}`

    const renderWithMediabunny = async (item, comp, session, videoBitsPerSecond) => {
        const container = getContainer(item)
        const metadata = normalizeExportMetadata(item.metadata)
        const renderStartedAt = new Date()
        const metadataTags = buildMetadataTags(metadata, container, renderStartedAt)
        const { outputFormat, codec, audioCodec, mimeType, ext } = getMediabunnyFormat(container, metadataTags?.metadataFormat)
        console.log(`[RenderQueueProcessor] Using Mediabunny WebCodecs renderer (${ext.toUpperCase()}) | FPS: ${session.fps} | Codec: ${codec} | Scale: ${session.resScale}x`)

        const encodeCanvas = getEncodingCanvas(session.canvas, comp, session.resScale)
        const target = new BufferTarget()
        const output = new Output({ format: outputFormat, target })
        if (metadataTags) output.setMetadataTags(metadataTags.tags)
        let finalized = false

        try {
            const canvasSourceConfig = { codec, bitrate: videoBitsPerSecond }
            if (ext === 'webm') canvasSourceConfig.alpha = 'keep'
            const canvasSource = new CanvasSource(encodeCanvas, canvasSourceConfig)
            output.addVideoTrack(canvasSource)

            const audioBuffer = await renderAudioMix(comp, session)
            let audioSource = null
            if (audioBuffer) {
                const candidateCodecs = [audioCodec, ...outputFormat.getSupportedAudioCodecs().filter(codec => codec !== audioCodec)]
                const encodableCodec = await getFirstEncodableAudioCodec(candidateCodecs, {
                    numberOfChannels: audioBuffer.numberOfChannels,
                    sampleRate: audioBuffer.sampleRate,
                    bitrate: AUDIO_BITRATE
                })
                if (!encodableCodec) throw new Error(`No audio encoder available for ${ext.toUpperCase()} export`)
                if (encodableCodec !== audioCodec) console.warn(`[RenderQueueProcessor] ${audioCodec} audio encoding is not supported here, using ${encodableCodec}`)
                audioSource = new AudioBufferSource({ codec: encodableCodec, bitrate: AUDIO_BITRATE })
                output.addAudioTrack(audioSource)
            }

            await output.start()
            if (audioBuffer && audioSource) await audioSource.add(audioBuffer)

            for (let i = 0; i < session.totalFrames; i++) {
                const frameCanvas = await renderSessionFrame(session, comp, i)
                if (frameCanvas !== encodeCanvas) throw new Error('Export canvas size changed during render')
                await canvasSource.add(i * session.frameDuration, session.frameDuration)
                updateRenderQueueItem(item.id, { progress: toSafeProgress(i + 1, session.totalFrames) })
                if (i % 5 === 0) await new Promise(r => setTimeout(r, 0))
            }

            await output.finalize()
            finalized = true
        } finally {
            if (!finalized) await output.cancel().catch(() => {})
        }

        assertNotCancelled()
        if (metadata && container !== 'webm') setIsobmffCreationTime(target.buffer, resolveDate(metadata, renderStartedAt))
        const blob = new Blob([target.buffer], { type: mimeType })
        const url = URL.createObjectURL(blob)
        const downloadName = getRenderFileName(comp, ext, metadata)
        updateRenderQueueItem(item.id, { downloadUrl: url, downloadName })
        triggerDownload(url, downloadName)
    }

    const renderWithMediaRecorderOffline = async (item, comp, session, videoBitsPerSecond) => {
        console.log(`[RenderQueueProcessor] Using MediaRecorder fallback | Scale: ${session.resScale}x`)
        if (item.metadata) console.warn('[RenderQueueProcessor] The MediaRecorder fallback cannot write file metadata; it is skipped for this render')

        const streamCanvas = getEncodingCanvas(session.canvas, comp, session.resScale)
        const stream = streamCanvas.captureStream(0)
        const mimeType = ['video/webm; codecs=vp9', 'video/webm; codecs=vp8', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type))

        let recorder
        try {
            recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond, audioBitsPerSecond: AUDIO_BITRATE })
        } catch (err) {
            console.warn('[RenderQueueProcessor] MediaRecorder options rejected, using defaults:', err)
            recorder = new MediaRecorder(stream)
        }

        const chunks = []
        recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) chunks.push(e.data)
        }

        let liveAudioCtx = null
        try {
            const audioBuffer = await renderAudioMix(comp, session)
            if (audioBuffer) {
                const AudioContextClass = window.AudioContext || window.webkitAudioContext
                liveAudioCtx = new AudioContextClass()
                const destination = liveAudioCtx.createMediaStreamDestination()
                const sourceNode = liveAudioCtx.createBufferSource()
                sourceNode.buffer = audioBuffer
                sourceNode.connect(destination)
                destination.stream.getAudioTracks().forEach(track => stream.addTrack(track))
                sourceNode.start()
            }

            recorder.start(100)
            const videoTrack = stream.getVideoTracks()[0]

            for (let i = 0; i < session.totalFrames; i++) {
                await renderSessionFrame(session, comp, i)
                if (videoTrack && typeof videoTrack.requestFrame === 'function') videoTrack.requestFrame()
                updateRenderQueueItem(item.id, { progress: toSafeProgress(i + 1, session.totalFrames) })
                await new Promise(r => setTimeout(r, Math.max(10, 1000 / session.fps)))
            }

            await new Promise((resolve) => {
                recorder.onstop = resolve
                recorder.requestData()
                setTimeout(() => {
                    if (recorder.state === 'recording') recorder.stop()
                }, 150)
            })
        } finally {
            if (recorder.state === 'recording') recorder.stop()
            stream.getTracks().forEach(track => track.stop())
            if (liveAudioCtx) await liveAudioCtx.close().catch(() => {})
        }

        assertNotCancelled()
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' })
        const url = URL.createObjectURL(blob)
        const downloadName = `${comp.name.replace(/\s+/g, '_')}_Render.webm`
        updateRenderQueueItem(item.id, { downloadUrl: url, downloadName })
        triggerDownload(url, downloadName)
    }

    const renderVideoItem = async (item, comp) => {
        const pixels = (comp.width || 1920) * (comp.height || 1080)
        const videoBitsPerSecond = item.bitrate || Math.round(10000000 * (pixels / (1920 * 1080)))

        setIsPlaying(false)
        const session = await createExportSession(item, comp)
        console.log(`[RenderQueueProcessor] Starting video render for "${comp.name}" | Format: ${item.format} | Range: ${session.workArea[0]}s - ${session.workArea[1]}s (${session.totalFrames} frames)`)

        try {
            const hasWebCodecs = typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function'
            if (hasWebCodecs) {
                try {
                    return await renderWithMediabunny(item, comp, session, videoBitsPerSecond)
                } catch (err) {
                    if (isCancelError(err) || !isRenderingAllRef.current) throw err
                    console.warn(`[RenderQueueProcessor] Mediabunny ${item.format} export failed, falling back to MediaRecorder:`, err)
                }
            }
            return await renderWithMediaRecorderOffline(item, comp, session, videoBitsPerSecond)
        } finally {
            session.engine.dispose()
        }
    }

    const startRenderQueue = async () => {
        isRenderingAllRef.current = true
        const initialState = useStore.getState()
        const originalCompId = initialState.activeCompositionId
        const originalWorkArea = initialState.workArea
        const originalTime = initialState.currentTime
        useStore.setState({ isExporting: true, isPlaying: false })

        let currentQueue = useStore.getState().renderQueue
        if (currentQueue.length > 0 && currentQueue.every(item => item.status === 'done')) {
            currentQueue.forEach(item => {
                if (item.downloadUrl) revokeUrl(item.downloadUrl)
                updateRenderQueueItem(item.id, { status: 'pending', downloadUrl: null, downloadName: null, progress: 0 })
            })
            currentQueue = useStore.getState().renderQueue
        }

        for (const item of currentQueue) {
            if (item.status === 'done') continue
            if (!isRenderingAllRef.current) break

            updateRenderQueueItem(item.id, { status: 'rendering', progress: 0 })
            const comp = useStore.getState().assets.find(a => a.id === item.compId)
            if (!comp) {
                console.error(`[RenderQueueProcessor] Composition with ID ${item.compId} not found`)
                updateRenderQueueItem(item.id, { status: 'failed', progress: 0 })
                continue
            }

            const itemWorkArea = item.workArea || [0, comp.duration || 10]
            const quality = getQualitySettings(item)
            useStore.setState({
                activeCompositionId: item.compId,
                exportAlpha: item.exportAlpha,
                exportSuperSample: quality.superSample,
                exportShutterSamples: quality.shutterSamples,
                exportResScale: item.resScale || 1.0,
                workArea: itemWorkArea,
                currentTime: itemWorkArea[0],
                isPlaying: false
            })

            try {
                if (item.format === 'png-sequence') await renderSequenceItem(item, comp)
                else await renderVideoItem(item, comp)
                updateRenderQueueItem(item.id, { status: 'done', progress: 100 })
                addToast(`Finished rendering ${comp.name}`, 'success')
            } catch (err) {
                if (isCancelError(err)) {
                    updateRenderQueueItem(item.id, { status: 'pending', progress: 0 })
                } else {
                    console.error('[RenderQueueProcessor] Render error:', err)
                    updateRenderQueueItem(item.id, { status: 'failed', progress: 0 })
                    addToast(`Render failed: ${err.message}`, 'error')
                }
            }
        }

        isRenderingAllRef.current = false
        useStore.setState({
            isExporting: false,
            exportSuperSample: false,
            exportResScale: 1.0,
            activeCompositionId: originalCompId,
            workArea: originalWorkArea,
            currentTime: originalTime,
            startRenderCommand: false
        })
        addToast('Render Queue Processing Complete', 'success')
    }

    const startRenderQueueRef = useRef(startRenderQueue)
    startRenderQueueRef.current = startRenderQueue

    useEffect(() => {
        if (startRenderCommand && !isRenderingAllRef.current) {
            startRenderQueueRef.current()
        }
    }, [startRenderCommand])

    useEffect(() => {
        if (stopRenderCommand) {
            isRenderingAllRef.current = false
            useStore.setState({ stopRenderCommand: false, startRenderCommand: false })
        }
    }, [stopRenderCommand])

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
