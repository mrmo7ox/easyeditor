import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { renderOfflineAudioMix } from '../../engine/offlineAudioMix';
import { getCompositionAudioSignature } from '../../utils/timelineAudio';

const MAX_TILE_BACKING_WIDTH = 8192;
const MAX_TOTAL_BACKING_WIDTH = 262144;
const MAX_CACHED_WAVEFORMS = 60;
const COMPOSITION_WAVEFORM_SAMPLE_RATE = 8000;
const COMPOSITION_WAVEFORM_DEBOUNCE_MS = 400;

const audioBufferCache = new Map();

let sharedAudioContext = null;
const getAudioContext = () => {
    if (!sharedAudioContext) {
        sharedAudioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    return sharedAudioContext;
};

function WaveformTile({ peaks, sourceOffset, zoom, color, left, width, renderScale }) {
    const canvasRef = useRef(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || width <= 0) return;
        const ctx = canvas.getContext('2d');
        const height = canvas.clientHeight || 22;

        canvas.width = Math.max(1, Math.round(width * renderScale));
        canvas.height = Math.max(1, Math.round(height * renderScale));
        ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        ctx.clearRect(0, 0, width, height);

        ctx.fillStyle = color;
        ctx.globalAlpha = 0.2;
        ctx.fillRect(0, height / 2, width, 1);

        ctx.globalAlpha = 0.6;
        ctx.beginPath();

        const { data, samplesPerSecond } = peaks;
        const startSampleIndex = Math.floor(sourceOffset * samplesPerSecond);
        const samplesPerPixel = samplesPerSecond / zoom;

        for (let x = 0; x < width; x++) {
            const globalX = left + x;
            const startIdx = Math.floor(startSampleIndex + globalX * samplesPerPixel);
            const endIdx = Math.max(startIdx + 1, Math.floor(startSampleIndex + (globalX + 1) * samplesPerPixel));

            let peak = 0;
            for (let j = Math.max(0, startIdx); j < endIdx && j < data.length; j++) {
                if (data[j] > peak) peak = data[j];
            }

            if (peak > 0) {
                const y = Math.max(1, (peak * height) / 2);
                const px = x + 0.5;
                ctx.moveTo(px, height / 2 - y);
                ctx.lineTo(px, height / 2 + y);
            }
        }

        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
    }, [peaks, sourceOffset, zoom, color, left, width, renderScale]);

    return (
        <canvas
            ref={canvasRef}
            className="absolute top-0 h-full"
            style={{ left: left + 'px', width: width + 'px' }}
        />
    );
}

function computePeaks(audioBuffer) {
    const samplesPerSecond = 100;
    const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, c) => audioBuffer.getChannelData(c));
    const totalSamples = audioBuffer.length;
    const totalDuration = totalSamples / audioBuffer.sampleRate;
    const numPeaks = Math.max(1, Math.ceil(totalDuration * samplesPerSecond));
    const step = Math.max(1, Math.floor(totalSamples / numPeaks));
    const data = new Float32Array(numPeaks);

    for (let i = 0; i < numPeaks; i++) {
        let peak = 0;
        const end = Math.min(totalSamples, (i + 1) * step);
        for (const channelData of channels) {
            for (let idx = i * step; idx < end; idx++) {
                const datum = Math.abs(channelData[idx]);
                if (datum > peak) peak = datum;
            }
        }
        data[i] = Math.min(1, peak);
    }
    return { data, samplesPerSecond, duration: totalDuration };
}

const loadUrlPeaks = async (url) => {
    const response = await fetch(url);
    const arrayBuffer = await response.arrayBuffer();
    return computePeaks(await getAudioContext().decodeAudioData(arrayBuffer));
};

const loadCompositionPeaks = async (assets, compositionId) => {
    const comp = assets.find(a => a.id === compositionId);
    const mix = await renderOfflineAudioMix({
        assets,
        rootCompId: compositionId,
        workArea: [0, comp?.duration || 0],
        fps: 30,
        sampleRate: COMPOSITION_WAVEFORM_SAMPLE_RATE,
    });
    return mix ? computePeaks(mix) : null;
};

const rememberPeaks = (key, peaks) => {
    audioBufferCache.set(key, peaks);
    if (audioBufferCache.size > MAX_CACHED_WAVEFORMS) audioBufferCache.delete(audioBufferCache.keys().next().value);
};

export default function AudioWaveform({ url, composition = null, duration, sourceOffset, zoom, color = '#2D8CFF' }) {
    const [peaks, setPeaks] = useState(null);
    const compositionId = composition?.id;
    const compositionAssets = composition?.assets;
    const compositionKey = useMemo(
        () => (compositionId ? `comp:${compositionId}:${getCompositionAudioSignature(compositionAssets, compositionId)}` : null),
        [compositionId, compositionAssets]
    );
    const cacheKey = compositionKey ?? url;
    const compositionRef = useRef(composition);
    compositionRef.current = composition;

    useEffect(() => {
        let isMounted = true;
        if (!cacheKey) return undefined;
        if (audioBufferCache.has(cacheKey)) {
            setPeaks(audioBufferCache.get(cacheKey));
            return undefined;
        }

        const loadAudio = async () => {
            try {
                const current = compositionRef.current;
                const loaded = current ? await loadCompositionPeaks(current.assets, current.id) : await loadUrlPeaks(url);
                rememberPeaks(cacheKey, loaded);
                if (isMounted) setPeaks(loaded);
            } catch (err) {
                console.error("Failed to generate audio waveform:", err);
            }
        };

        const timer = setTimeout(loadAudio, compositionKey ? COMPOSITION_WAVEFORM_DEBOUNCE_MS : 0);
        return () => {
            isMounted = false;
            clearTimeout(timer);
        };
    }, [cacheKey, compositionKey, url]);

    const totalWidth = Math.max(0, duration * zoom);
    const pixelRatio = window.devicePixelRatio || 1;
    const renderScale = totalWidth > 0 ? Math.min(pixelRatio, MAX_TOTAL_BACKING_WIDTH / totalWidth) : pixelRatio;
    const tileWidth = Math.max(1, Math.floor(MAX_TILE_BACKING_WIDTH / renderScale));
    const tiles = [];
    for (let left = 0; left < totalWidth; left += tileWidth) {
        tiles.push({ left, width: Math.min(tileWidth, totalWidth - left) });
    }

    return (
        <div
            className="absolute top-0 left-0 h-full pointer-events-none opacity-80 mix-blend-screen"
            style={{ width: totalWidth + 'px' }}
        >
            {peaks && tiles.map(tile => createElement(WaveformTile, {
                key: tile.left,
                peaks,
                sourceOffset,
                zoom,
                color,
                left: tile.left,
                width: tile.width,
                renderScale,
            }))}
        </div>
    );
}
