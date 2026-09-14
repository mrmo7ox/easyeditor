/**
 * transcribeAudio.js
 * In-browser speech-to-text transcription using @xenova/transformers (Whisper model).
 * Decodes audio via OfflineAudioContext into 16kHz float32 PCM and transcribes offline.
 */
import { pipeline, env } from '@xenova/transformers';

// Configure transformers for browser execution
env.allowLocalModels = false;
env.useBrowserCache = true;

const transcriberInstances = new Map();
let isTranscribing = false;

class TranscriptionCancelledError extends Error {
    constructor() {
        super('Transcription cancelled');
        this.name = 'TranscriptionCancelledError';
    }
}

/**
 * Decodes source audio URL or Blob into 16kHz float32 mono PCM data for Whisper,
 * optionally slicing a specific time range (startOffsetSec and durationSec).
 */
export async function loadAudioAs16kHzFloat32(audioUrl, startOffsetSec = 0, durationSec = null) {
    console.log('[CaptionGenerator] 🎧 Fetching audio data from:', audioUrl);
    const response = await fetch(audioUrl);
    const arrayBuffer = await response.arrayBuffer();
    console.log(`[CaptionGenerator] 📦 Fetched Audio ArrayBuffer (${(arrayBuffer.byteLength / 1024 / 1024).toFixed(2)} MB)`);

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
        throw new Error('AudioContext is not supported in this browser environment.');
    }

    console.log('[CaptionGenerator] 🔊 Decoding Audio Context channel data...');
    const audioCtx = new AudioContextClass();
    const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    console.log(`[CaptionGenerator] 🎵 Decoded full source audio: ${decodedBuffer.duration.toFixed(2)}s, ${decodedBuffer.numberOfChannels} ch @ ${decodedBuffer.sampleRate} Hz`);

    const sliceStart = Math.max(0, startOffsetSec);
    const sliceDuration = durationSec !== null && durationSec > 0 
        ? Math.min(decodedBuffer.duration - sliceStart, durationSec) 
        : decodedBuffer.duration - sliceStart;

    console.log(`[CaptionGenerator] ✂️ Slicing audio Work Area range: ${sliceStart.toFixed(2)}s ➔ ${(sliceStart + sliceDuration).toFixed(2)}s (Duration: ${sliceDuration.toFixed(2)}s)`);

    // Resample to 16000 Hz mono PCM as required by Whisper
    const targetSampleRate = 16000;
    const offlineCtx = new OfflineAudioContext(
        1,
        Math.max(1600, Math.ceil(sliceDuration * targetSampleRate)),
        targetSampleRate
    );

    const sourceNode = offlineCtx.createBufferSource();
    sourceNode.buffer = decodedBuffer;
    sourceNode.connect(offlineCtx.destination);
    sourceNode.start(0, sliceStart, sliceDuration);

    console.log('[CaptionGenerator] ⚡ Resampling sliced audio to 16kHz Float32 mono PCM...');
    const renderedBuffer = await offlineCtx.startRendering();
    const pcmData = renderedBuffer.getChannelData(0);
    console.log(`[CaptionGenerator] ✅ Resampling complete: ${pcmData.length} 16kHz audio samples ready for Whisper AI.`);
    return pcmData; // Float32Array at 16kHz
}

/**
 * Groups raw word/chunk timestamps from Whisper into phrase-length caption segments based on maxWordsPerSegment.
 * If Whisper returns text without word timestamps (empty chunks), fallback segments are generated proportionally
 * across the actual audio slice duration.
 */
export function groupIntoPhraseSegments(result, maxWordsPerSegment = 4, audioDurationSec = null) {
    if (!result) return [];

    const maxWords = Math.max(1, Math.min(20, parseInt(maxWordsPerSegment) || 4));
    const chunks = result.chunks || [];

    // Proportional fallback when Whisper returns text without word-level timestamp chunks
    if (chunks.length === 0 && result.text && result.text.trim()) {
        const fullText = result.text.trim();
        const words = fullText.split(/\s+/).filter(Boolean);
        const totalDuration = audioDurationSec && audioDurationSec > 0 ? audioDurationSec : 5;

        console.log(`[CaptionGenerator] ℹ️ No word-level timestamp chunks received. Generating proportional fallback captions across ${totalDuration.toFixed(2)}s audio slice.`);

        if (words.length <= maxWords) {
            return [{ text: fullText, start: 0, end: totalDuration }];
        }

        const segments = [];
        const secPerWord = totalDuration / words.length;

        for (let i = 0; i < words.length; i += maxWords) {
            const groupWords = words.slice(i, i + maxWords);
            const wordStart = i * secPerWord;
            const wordEnd = Math.min(totalDuration, (i + groupWords.length) * secPerWord);
            segments.push({
                text: groupWords.join(' '),
                start: wordStart,
                end: Math.max(wordStart + 0.3, wordEnd)
            });
        }
        return segments;
    }

    const segments = [];
    let currentWords = [];
    let segmentStart = null;
    let lastEnd = 0;

    for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const wordText = (chunk.text || '').trim();
        if (!wordText) continue;

        const ts = chunk.timestamp || [lastEnd, lastEnd + 0.4];
        const wordStart = ts[0] !== null && ts[0] !== undefined ? ts[0] : lastEnd;
        const wordEnd = ts[1] !== null && ts[1] !== undefined ? ts[1] : wordStart + 0.4;
        lastEnd = wordEnd;

        if (segmentStart === null) {
            segmentStart = wordStart;
        }

        currentWords.push(wordText);

        const duration = wordEnd - segmentStart;
        const hasPunctuation = /[.!?]$/.test(wordText);
        const shouldSplit = currentWords.length >= maxWords || 
            (maxWords > 2 && duration >= 3.5) || 
            (hasPunctuation && currentWords.length >= Math.max(1, Math.floor(maxWords / 2)));

        if (shouldSplit || i === chunks.length - 1) {
            const phraseText = currentWords.join(' ');
            if (phraseText.trim()) {
                segments.push({
                    text: phraseText.trim(),
                    start: segmentStart,
                    end: Math.max(segmentStart + 0.3, wordEnd)
                });
            }
            currentWords = [];
            segmentStart = null;
        }
    }

    return segments;
}

export async function transcribeAudio(audioUrl, onProgress = () => {}, startOffsetSec = 0, durationSec = null, maxWordsPerSegment = 4, modelId = 'Xenova/whisper-tiny.en', cancelToken = null) {
    if (isTranscribing) {
        throw new Error('A transcription is already in progress. Please wait for it to finish.')
    }
    isTranscribing = true

    const checkCancelled = () => {
        if (cancelToken?.cancelled) throw new TranscriptionCancelledError()
    }

    try {
        const progressCallback = typeof onProgress === 'function' ? onProgress : () => {}
        const targetModel = typeof modelId === 'string' ? modelId : 'Xenova/whisper-tiny.en'

        const cleanMaxWords = Math.max(1, Math.round(Number(maxWordsPerSegment) || 4))

        console.log('[CaptionGenerator] Initializing Transcription Pipeline for:', audioUrl, 'using model:', targetModel)
        console.log('[CaptionGenerator] Max words per caption layer setting:', cleanMaxWords)
        progressCallback({ status: 'loading', progress: 5, message: `Initializing Whisper AI model (${targetModel})...` })

        checkCancelled()

        if (!transcriberInstances.has(targetModel)) {
            console.log(`[CaptionGenerator] Loading AI Speech-to-Text Model: ${targetModel}...`)
            const instance = await pipeline('automatic-speech-recognition', targetModel, {
                progress_callback: (p) => {
                    if (p.status === 'progress' || p.status === 'downloading') {
                        const loadedPct = Math.round(p.progress || 0)
                        console.log(`[CaptionGenerator] Model download (${targetModel}): ${loadedPct}% (${p.file || 'weights'})`)
                        progressCallback({
                            status: 'loading',
                            progress: Math.min(40, Math.max(5, loadedPct * 0.4)),
                            message: `Downloading Whisper model (${loadedPct}%)...`
                        })
                    }
                }
            })
            transcriberInstances.set(targetModel, instance)
            console.log(`[CaptionGenerator] Whisper AI model (${targetModel}) loaded successfully!`)
        } else {
            console.log(`[CaptionGenerator] Using cached Whisper AI model instance for ${targetModel}.`)
        }

        checkCancelled()

        const transcriber = transcriberInstances.get(targetModel)

        progressCallback({ status: 'decoding', progress: 45, message: 'Decoding audio channel data...' })
        const audioData = await loadAudioAs16kHzFloat32(audioUrl, startOffsetSec, durationSec)
        const actualAudioDurationSec = audioData ? (audioData.length / 16000) : (durationSec || null)

        checkCancelled()

        console.log('[CaptionGenerator] Running Whisper speech recognition on 16kHz PCM audio...')
        progressCallback({ status: 'transcribing', progress: 65, message: 'Transcribing speech audio...' })

        const startTime = performance.now()
        const result = await transcriber(audioData, {
            return_timestamps: 'word',
            chunk_length_s: 30,
            stride_length_s: 5,
        })
        const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(2)
        console.log(`[CaptionGenerator] Whisper transcription completed in ${elapsedSec}s:`, result)

        checkCancelled()

        progressCallback({ status: 'formatting', progress: 90, message: 'Structuring caption segments...' })
        console.log(`[CaptionGenerator] Grouping raw word timestamps into phrase-length captions (Max ${cleanMaxWords} words per layer)...`)
        const segments = groupIntoPhraseSegments(result, cleanMaxWords, actualAudioDurationSec)

        console.log(`[CaptionGenerator] 🎉 Successfully generated ${segments.length} phrase caption segments:`);
        segments.forEach((seg, idx) => {
            console.log(`  [Segment ${idx + 1}] (${seg.start.toFixed(2)}s ➔ ${seg.end.toFixed(2)}s): "${seg.text}"`);
        });

        progressCallback({ status: 'done', progress: 100, message: 'Transcription complete!' });
        return segments;
    } finally {
        isTranscribing = false
    }
}
