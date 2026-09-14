import React, { useEffect, useRef } from 'react'
import useStore from '../store/useStore'
import RenderEngine from '../engine/RenderEngine'
import JSZip from 'jszip'
import { Output, Mp4OutputFormat, MovOutputFormat, WebMOutputFormat, BufferTarget, CanvasSource, AudioBufferSource } from 'mediabunny'
import { buildAudioEffectChain, updateAudioEffectChain } from '../utils/audioEffects'
import { getInterpolatedTransform, getInterpolatedValue } from '../utils/interpolation'

// ------------------------------------------------------------
// RenderQueueProcessor Component
// ------------------------------------------------------------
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
    const downsampleCanvasRef = useRef(null)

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

    /**
     * Downsamples a 2x SSAA super-sampled canvas to target 1x resolution with high-quality anti-aliased image smoothing
     */
    const getEncodingCanvas = (renderCanvas, comp, isHighQuality, resScale = 1.0) => {
        const targetW = Math.max(16, Math.round((comp.width || 1920) * resScale));
        const targetH = Math.max(16, Math.round((comp.height || 1080) * resScale));

        if (!isHighQuality && resScale === 1.0) return renderCanvas;

        if (!downsampleCanvasRef.current) {
            downsampleCanvasRef.current = document.createElement('canvas');
        }
        const dsCanvas = downsampleCanvasRef.current;

        if (dsCanvas.width !== targetW) dsCanvas.width = targetW;
        if (dsCanvas.height !== targetH) dsCanvas.height = targetH;

        const ctx = dsCanvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(renderCanvas, 0, 0, renderCanvas.width, renderCanvas.height, 0, 0, targetW, targetH);
        return dsCanvas;
    }

    /**
     * Deterministic Frame-by-Frame Media Synchronization:
     * Sets currentTime directly, forces all video/audio elements to seek to exact target time,
     * awaits seeked/canplay events, and triggers drawFrame on RenderEngine.
     */
    const syncFrameMedia = async (t, comp, engine) => {
        useStore.setState({ currentTime: t, isPlaying: false });

        // Initial draw pass to update RenderEngine state and internal mediaElements map
        engine.drawFrame();

        const mediaElements = window.__mediaElements || engine.mediaElements;
        const seekPromises = [];

        if (mediaElements && mediaElements.size > 0) {
            mediaElements.forEach((mediaEl) => {
                if (mediaEl && mediaEl.tagName === 'VIDEO') {
                    if (mediaEl.seeking || (mediaEl.readyState < 2 && mediaEl.src)) {
                        seekPromises.push(new Promise((resolve) => {
                            let finished = false;
                            const done = () => {
                                if (!finished) {
                                    finished = true;
                                    mediaEl.removeEventListener('seeked', done);
                                    mediaEl.removeEventListener('canplay', done);
                                    mediaEl.removeEventListener('error', done);
                                    resolve();
                                }
                            };
                            mediaEl.addEventListener('seeked', done);
                            mediaEl.addEventListener('canplay', done);
                            mediaEl.addEventListener('error', done);
                            setTimeout(done, 150);
                        }));
                    }
                }
            });
        }

        if (seekPromises.length > 0) {
            await Promise.all(seekPromises);
        }

        // Force exact frame render after media seek completes
        engine.forceRender();
    }

    /**
     * Offline Audio Mix:
     * Decodes source audio files for all audio/video clips in composition into AudioBuffers,
     * uses OfflineAudioContext to render the exact mixed audio track for the work area's duration,
     * respecting each clip's start time, duration, source offset, and volume keyframes.
     */
    const renderOfflineMixedAudioTrack = async (comp, workArea, assets, fpsValue, frameDuration) => {
        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return null;

            const workDuration = Math.max(0.1, workArea[1] - workArea[0]);
            const sampleRate = 48000;
            const totalSamples = Math.ceil(workDuration * sampleRate);

            const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
            let hasActiveAudio = false;

            const audioFetchCache = new Map();

            for (const track of comp.tracks || []) {
                if (track.audioEnabled === false) continue;
                for (const clip of track.clips || []) {
                    const clipStart = clip.start || 0;
                    const clipDuration = clip.duration || 10;
                    const clipEnd = clipStart + clipDuration;

                    if (clipStart >= workArea[1] || clipEnd <= workArea[0]) continue;

                    const asset = assets.find(a => a.id === clip.assetId);
                    if (!asset || (asset.type !== 'audio' && asset.type !== 'video') || !asset.url) continue;

                    // Speed/reverse time-remapping isn't applied to audio (see RenderEngine.js),
                    // so a time-altered clip's audio is skipped rather than mixed out of sync.
                    const speedProp = track.transform?.speed;
                    const speedAtClip = speedProp !== undefined
                        ? getInterpolatedValue(speedProp, clipStart, track.transform, 'speed')
                        : 100;
                    if (track.reverse === true || (speedAtClip !== undefined && Math.round(speedAtClip) !== 100)) continue;

                    try {
                        let audioBuffer = audioFetchCache.get(asset.url);
                        if (!audioBuffer) {
                            const res = await fetch(asset.url);
                            const arrayBuffer = await res.arrayBuffer();
                            audioBuffer = await offlineCtx.decodeAudioData(arrayBuffer);
                            audioFetchCache.set(asset.url, audioBuffer);
                        }

                        if (!audioBuffer || audioBuffer.numberOfChannels === 0) continue;

                        let playTimeInWorkArea = clipStart - workArea[0];
                        let sourceOffset = clip.sourceOffset || 0;
                        let durationToPlay = clip.duration || (audioBuffer.duration - sourceOffset);

                        if (playTimeInWorkArea < 0) {
                            const clipOverlapCut = Math.abs(playTimeInWorkArea);
                            sourceOffset += clipOverlapCut;
                            durationToPlay -= clipOverlapCut;
                            playTimeInWorkArea = 0;
                        }

                        durationToPlay = Math.min(durationToPlay, workDuration - playTimeInWorkArea);
                        if (durationToPlay <= 0) continue;

                        const sourceNode = offlineCtx.createBufferSource();
                        sourceNode.buffer = audioBuffer;

                        const gainNode = offlineCtx.createGain();
                        // Volume lives at track.transform.volume ({ value, keyframes }), the same
                        // property the live-preview RenderEngine and the Effect Controls Volume
                        // slider read/write — clip.volume/track.volume/clip.keyframes.volume never exist.
                        const volumeProp = track.transform?.volume;
                        const baseVol = Math.max(0, Math.min(100,
                            getInterpolatedValue(volumeProp, clipStart) ?? 100
                        )) / 100;

                        gainNode.gain.setValueAtTime(baseVol, 0);

                        // Respect volume keyframes if present — ramp gain across the clip's playback window
                        if (volumeProp?.keyframes?.length > 0) {
                            const numVolFrames = Math.ceil(durationToPlay / frameDuration);
                            for (let i = 0; i <= numVolFrames; i++) {
                                const localTimeOffset = playTimeInWorkArea + (i * frameDuration);
                                const compTimeOffset = workArea[0] + localTimeOffset;
                                const kfVol = Math.max(0, Math.min(100, getInterpolatedValue(volumeProp, compTimeOffset) ?? 100)) / 100;
                                gainNode.gain.linearRampToValueAtTime(kfVol, localTimeOffset);
                            }
                        }

                        sourceNode.connect(gainNode);

                        let lastNode = gainNode;
                        
                        // Handle Audio Effects
                        const audioEffects = track.effects?.filter(e => e.id.startsWith('audio-'));
                        if (audioEffects && audioEffects.length > 0) {
                            const chainNodes = buildAudioEffectChain(offlineCtx, audioEffects);
                            lastNode.connect(chainNodes.input);
                            lastNode = chainNodes.output;
                            
                            // Sample effects for every frame to support keyframed audio effects
                            const numFrames = Math.ceil(durationToPlay / frameDuration);
                            for (let i = 0; i <= numFrames; i++) {
                                const localTimeOffset = playTimeInWorkArea + (i * frameDuration);
                                const compTimeOffset = workArea[0] + localTimeOffset;
                                const transform = getInterpolatedTransform(track.transform, compTimeOffset);
                                updateAudioEffectChain(offlineCtx, chainNodes, audioEffects, transform, true, localTimeOffset);
                            }
                        }

                        lastNode.connect(offlineCtx.destination);

                        sourceNode.start(playTimeInWorkArea, sourceOffset, durationToPlay);
                        hasActiveAudio = true;
                    } catch (e) {
                        console.warn('[RenderQueueProcessor] Offline audio decode warning for clip:', clip.id, e);
                    }
                }
            }

            if (!hasActiveAudio) return null;

            console.log('[RenderQueueProcessor] 🔊 Rendering offline mixed audio track with OfflineAudioContext...');
            const renderedBuffer = await offlineCtx.startRendering();
            console.log(`[RenderQueueProcessor] 🎵 Offline audio mix complete: ${renderedBuffer.duration.toFixed(2)}s (${renderedBuffer.numberOfChannels} ch, ${renderedBuffer.sampleRate} Hz)`);
            return renderedBuffer;
        } catch (err) {
            console.warn('[RenderQueueProcessor] ⚠️ Offline audio rendering failed, skipping audio:', err);
            return null;
        }
    }

    const renderSequenceItem = async (item, comp) => {
        console.log(`[RenderQueueProcessor] 🖼️ Starting Offline PNG Sequence render for "${comp.name}" (${comp.width}x${comp.height}) | HighQuality 2x SSAA: ${!!item.highQuality}`);
        const zip = new JSZip()
        const fpsValue = item.fps || comp.fps || 30
        const workArea = item.workArea || [0, comp.duration]
        const duration = Math.max(0.1, workArea[1] - workArea[0])
        const totalFrames = Math.ceil(duration * fpsValue)
        const frameDuration = 1 / fpsValue

        setIsPlaying(false)

        const canvas = getCanvas()
        if (!canvas) throw new Error('Canvas element not found')

        const engine = new RenderEngine(canvas, () => useStore.getState());

        for (let currentFrame = 0; currentFrame < totalFrames; currentFrame++) {
            if (!isRenderingAllRef.current) {
                engine.stop();
                throw new Error('Render cancelled');
            }

            const t = workArea[0] + (currentFrame * frameDuration);
            await syncFrameMedia(t, comp, engine);

            const frameCanvas = getEncodingCanvas(canvas, comp, item.highQuality, item.resScale || 1.0);

            await new Promise((resolve, reject) => {
                frameCanvas.toBlob((blob) => {
                    if (!blob) return reject(new Error(`Failed blob on frame ${currentFrame}`));
                    const frameName = `frame_${String(currentFrame).padStart(5, '0')}.png`;
                    zip.file(frameName, blob);
                    resolve();
                }, 'image/png');
            });

            const rawProgress = totalFrames > 0 ? ((currentFrame + 1) / totalFrames) * 100 : 0;
            const safeProgress = isNaN(rawProgress) || !isFinite(rawProgress) ? 0 : Math.min(100, Math.max(0, rawProgress));
            updateRenderQueueItem(item.id, { progress: safeProgress });

            if (currentFrame % 5 === 0) {
                await new Promise(r => setTimeout(r, 0));
            }
        }

        engine.stop();
        if (!isRenderingAllRef.current) {
            console.log('[RenderQueueProcessor] 🛑 Render cancelled before zipping. Skipping download.');
            return;
        }

        updateRenderQueueItem(item.id, { progress: 100, status: 'zipping' });
        const zipBlob = await zip.generateAsync({ type: 'blob' });

        if (!isRenderingAllRef.current) {
            console.log('[RenderQueueProcessor] 🛑 Render cancelled after zipping. Skipping download.');
            return;
        }

        const url = URL.createObjectURL(zipBlob);
        const downloadName = `${comp.name.replace(/\s+/g, '_')}_Sequence.zip`;
        updateRenderQueueItem(item.id, { downloadUrl: url, downloadName });
        
        const a = document.createElement('a');
        a.href = url;
        a.download = downloadName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    /**
     * Mediabunny + WebCodecs Video Renderer:
     * Supports MP4, MOV, and WebM formats with automatic audio track encoding.
     * WebM route supports alpha transparency and VP9 codec.
     */
    const renderWithMediabunny = async (item, comp, engine, canvas, totalFrames, fpsValue, frameDuration, workArea, videoBitsPerSecond) => {
        const formatType = item.format || 'mp4';
        const isWebM = formatType === 'webm' || item.exportAlpha === true;
        const isMov = formatType === 'mov';

        let outputFormat;
        let codec = 'avc';
        let mimeType = 'video/mp4';
        let ext = 'mp4';

        if (isWebM) {
            outputFormat = new WebMOutputFormat();
            codec = 'vp9';
            mimeType = 'video/webm';
            ext = 'webm';
        } else if (isMov) {
            outputFormat = new MovOutputFormat();
            codec = 'avc';
            mimeType = 'video/quicktime';
            ext = 'mov';
        } else {
            outputFormat = new Mp4OutputFormat();
            codec = 'avc';
            mimeType = 'video/mp4';
            ext = 'mp4';
        }

        const resScale = item.resScale || 1.0;
        console.log(`[RenderQueueProcessor] 🐰 Using Mediabunny WebCodecs offline renderer (${ext.toUpperCase()}) | FPS: ${fpsValue} | Bitrate: ${(videoBitsPerSecond / 1000000).toFixed(1)}Mbps | Codec: ${codec} | Scale: ${resScale}x`);

        const encodeCanvas = getEncodingCanvas(canvas, comp, !!item.highQuality, resScale);

        const target = new BufferTarget();
        const output = new Output({
            format: outputFormat,
            target: target
        });

        const canvasSourceConfig = {
            codec: codec,
            bitrate: videoBitsPerSecond
        };
        if (isWebM || item.exportAlpha === true) {
            canvasSourceConfig.alpha = 'keep';
        }

        const canvasSource = new CanvasSource(encodeCanvas, canvasSourceConfig);

        output.addVideoTrack(canvasSource);

        // Render offline mixed AudioBuffer using OfflineAudioContext
        const assets = useStore.getState().assets;
        const offlineAudioBuffer = await renderOfflineMixedAudioTrack(comp, workArea, assets, fpsValue, frameDuration);
        let audioSource = null;

        if (offlineAudioBuffer) {
            audioSource = new AudioBufferSource({
                codec: isWebM ? 'opus' : 'aac',
                bitrate: 320000
            });
            output.addAudioTrack(audioSource);
        }

        await output.start();

        if (offlineAudioBuffer && audioSource) {
            await audioSource.add(offlineAudioBuffer);
        }

        for (let i = 0; i < totalFrames; i++) {
            if (!isRenderingAllRef.current) {
                output.cancel().catch(() => {});
                throw new Error('Render cancelled');
            }

            const timestampSec = i * frameDuration;
            const t = workArea[0] + timestampSec;

            await syncFrameMedia(t, comp, engine);

            if (item.highQuality) {
                getEncodingCanvas(canvas, comp, true, resScale);
            }

            await canvasSource.add(timestampSec, frameDuration);

            const rawProgress = totalFrames > 0 ? ((i + 1) / totalFrames) * 100 : 0;
            const safeProgress = isNaN(rawProgress) || !isFinite(rawProgress) ? 0 : Math.min(100, Math.max(0, rawProgress));
            updateRenderQueueItem(item.id, { progress: safeProgress });

            if (i % 5 === 0) {
                await new Promise(r => setTimeout(r, 0));
            }
        }

        await output.finalize();

        if (!isRenderingAllRef.current) {
            console.log(`[RenderQueueProcessor] 🛑 Render cancelled. Skipping Mediabunny ${ext.toUpperCase()} download.`);
            return;
        }

        const outBuffer = target.buffer;
        const blob = new Blob([outBuffer], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const downloadName = `${comp.name.replace(/\s+/g, '_')}_Render.${ext}`;

        updateRenderQueueItem(item.id, { downloadUrl: url, downloadName });

        const a = document.createElement('a');
        a.href = url;
        a.download = downloadName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    const renderWithMediaRecorderOffline = async (item, comp, engine, canvas, totalFrames, fpsValue, frameDuration, workArea, videoBitsPerSecond) => {
        const resScale = item.resScale || 1.0;
        console.log(`[RenderQueueProcessor] 🎥 Using MediaRecorder offline frame capture fallback | HighQuality 2x SSAA: ${!!item.highQuality} | Scale: ${resScale}x`);

        const streamCanvas = getEncodingCanvas(canvas, comp, !!item.highQuality, resScale);
        const needsEncodingCanvasRefresh = streamCanvas !== canvas;
        let finalStream = streamCanvas.captureStream(0);

        let mimeType = 'video/webm; codecs=vp9';
        if (!MediaRecorder.isTypeSupported(mimeType)) {
            mimeType = 'video/webm; codecs=vp8';
        }
        if (!MediaRecorder.isTypeSupported(mimeType)) {
            mimeType = 'video/webm';
        }

        const recorderOptions = {
            mimeType,
            videoBitsPerSecond: videoBitsPerSecond,
            audioBitsPerSecond: 320000
        };

        let recorder;
        try {
            recorder = new MediaRecorder(finalStream, recorderOptions);
        } catch (e) {
            recorder = new MediaRecorder(finalStream);
        }

        mediaRecorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) {
                chunksRef.current.push(e.data);
            }
        };

        // Best-effort audio: mix the composition's audio offline and pipe it into the
        // recorded stream, since captureStream() on a plain <canvas> carries no audio.
        let liveAudioCtx = null;
        try {
            const offlineAudioBuffer = await renderOfflineMixedAudioTrack(comp, workArea, useStore.getState().assets, fpsValue, frameDuration);
            if (offlineAudioBuffer) {
                const AudioContextClass = window.AudioContext || window.webkitAudioContext;
                liveAudioCtx = new AudioContextClass();
                const destination = liveAudioCtx.createMediaStreamDestination();
                const sourceNode = liveAudioCtx.createBufferSource();
                sourceNode.buffer = offlineAudioBuffer;
                sourceNode.connect(destination);
                destination.stream.getAudioTracks().forEach(track => finalStream.addTrack(track));
                sourceNode.start();
            }
        } catch (e) {
            console.warn('[RenderQueueProcessor] Failed to attach audio to MediaRecorder fallback stream:', e);
        }

        recorder.start(100);
        const videoTrack = finalStream.getVideoTracks()[0];

        for (let i = 0; i < totalFrames; i++) {
            if (!isRenderingAllRef.current) {
                if (recorder.state === 'recording') recorder.stop();
                throw new Error('Render cancelled');
            }

            const t = workArea[0] + (i * frameDuration);
            await syncFrameMedia(t, comp, engine);

            if (needsEncodingCanvasRefresh) {
                getEncodingCanvas(canvas, comp, !!item.highQuality, resScale);
            }

            if (videoTrack && typeof videoTrack.requestFrame === 'function') {
                videoTrack.requestFrame();
            }

            const rawProgress = totalFrames > 0 ? ((i + 1) / totalFrames) * 100 : 0;
            const safeProgress = isNaN(rawProgress) || !isFinite(rawProgress) ? 0 : Math.min(100, Math.max(0, rawProgress));
            updateRenderQueueItem(item.id, { progress: safeProgress });

            await new Promise(r => setTimeout(r, Math.max(10, 1000 / fpsValue)));
        }

        return new Promise((resolve) => {
            recorder.onstop = () => {
                if (liveAudioCtx) liveAudioCtx.close().catch(() => {});

                if (!isRenderingAllRef.current) {
                    console.log('[RenderQueueProcessor] 🛑 Render cancelled. Skipping MediaRecorder download.');
                    return resolve();
                }

                let ext = item.format || 'webm';
                if (item.format === 'mov') ext = 'mov';
                else if (item.format === 'mp4') ext = 'mp4';
                else ext = 'webm';

                const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' });
                const url = URL.createObjectURL(blob);
                const downloadName = `${comp.name.replace(/\s+/g, '_')}_Render.${ext}`;

                updateRenderQueueItem(item.id, { downloadUrl: url, downloadName });

                const a = document.createElement('a');
                a.href = url;
                a.download = downloadName;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                resolve();
            };

            try { recorder.requestData(); } catch (e) {}
            setTimeout(() => {
                if (recorder.state === 'recording') recorder.stop();
            }, 150);
        });
    }

    const renderVideoItem = async (item, comp) => {
        const fpsValue = item.fps || comp.fps || 30
        const workArea = item.workArea || [0, comp.duration || 10]
        
        // Scale bitrate proportionally to composition resolution (Base: 10 Mbps for 1080p)
        const pixels = (comp.width || 1920) * (comp.height || 1080);
        const basePixels = 1920 * 1080;
        const defaultBitrate = Math.round(10000000 * (pixels / basePixels));
        const videoBitsPerSecond = item.bitrate || defaultBitrate

        const duration = Math.max(0.1, workArea[1] - workArea[0])
        const totalFrames = Math.ceil(duration * fpsValue)
        const frameDuration = 1 / fpsValue

        console.log(`[RenderQueueProcessor] 🎬 Starting Offline Deterministic Video render for "${comp.name}" | Format: ${item.format} | FPS: ${fpsValue} | Bitrate: ${(videoBitsPerSecond / 1000000).toFixed(1)}Mbps | Range: ${workArea[0]}s - ${workArea[1]}s (${totalFrames} frames)`);

        setIsPlaying(false)

        const canvas = getCanvas()
        if (!canvas) throw new Error('Export canvas not found')

        const engine = new RenderEngine(canvas, () => useStore.getState());
        const hasWebCodecs = typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function';

        // Mediabunny WebCodecs Renderer supporting MP4, MOV, and WebM (with Alpha)
        if (hasWebCodecs) {
            try {
                return await renderWithMediabunny(item, comp, engine, canvas, totalFrames, fpsValue, frameDuration, workArea, videoBitsPerSecond);
            } catch (mbErr) {
                console.warn(`[RenderQueueProcessor] ⚠️ Mediabunny ${item.format} export failed, falling back to MediaRecorder offline render:`, mbErr);
            }
        }

        return await renderWithMediaRecorderOffline(item, comp, engine, canvas, totalFrames, fpsValue, frameDuration, workArea, videoBitsPerSecond);
    }

    const startRenderQueue = async () => {
        isRenderingAllRef.current = true
        useStore.setState({ isExporting: true, isPlaying: false })
        console.log('[RenderQueueProcessor] 🏁 startRenderQueue invoked. Setting isExporting: true');

        const originalCompId = useStore.getState().activeCompositionId
        const originalWorkArea = useStore.getState().workArea
        let currentQueue = useStore.getState().renderQueue;

        console.log(`[RenderQueueProcessor] 📋 Queue contains ${currentQueue.length} items.`);

        if (currentQueue.length > 0 && currentQueue.every(item => item.status === 'done')) {
            console.log('[RenderQueueProcessor] 🔄 All items in queue are done. Resetting all items to pending for re-render...');
            currentQueue.forEach(item => {
                if (item.downloadUrl) {
                    try { URL.revokeObjectURL(item.downloadUrl); } catch (_) {}
                }
                updateRenderQueueItem(item.id, { status: 'pending', downloadUrl: null, downloadName: null, progress: 0 });
            });
            currentQueue = useStore.getState().renderQueue;
        }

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

            const qualityPreset = item.qualityPreset || (item.highQuality ? 'high' : 'standard');
            let exportShutterSamples = 12;
            let exportSuperSample = false;

            if (qualityPreset === 'draft') {
                exportShutterSamples = 4;
                exportSuperSample = false;
            } else if (qualityPreset === 'standard') {
                exportShutterSamples = 12;
                exportSuperSample = false;
            } else if (qualityPreset === 'high') {
                exportShutterSamples = 24;
                exportSuperSample = true;
            }

            const resScale = item.resScale || 1.0;

            console.log(`[RenderQueueProcessor] 🎯 Setting activeComp: ${item.compId}, exportAlpha: ${item.exportAlpha}, workArea: [${itemWorkArea[0]}, ${itemWorkArea[1]}], Format: ${item.format}, Preset: ${qualityPreset}, Scale: ${resScale}x`);

            useStore.setState({ 
                activeCompositionId: item.compId,
                exportAlpha: item.exportAlpha,
                exportSuperSample: exportSuperSample,
                exportShutterSamples: exportShutterSamples,
                exportResScale: resScale,
                workArea: itemWorkArea,
                currentTime: itemWorkArea[0],
                isPlaying: false
            })
            
            if (headlessCanvasRef.current) {
                headlessCanvasRef.current.width = comp.width || 1920;
                headlessCanvasRef.current.height = comp.height || 1080;
            }

            await new Promise(r => setTimeout(r, 100))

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
                } else {
                    updateRenderQueueItem(item.id, { status: 'pending', progress: 0 })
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
