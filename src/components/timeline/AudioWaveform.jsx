import { createElement, useEffect, useRef, useState } from 'react';

const MAX_TILE_BACKING_WIDTH = 8192;
const MAX_TOTAL_BACKING_WIDTH = 262144;

// Cache decoded audio buffers to prevent fetching and decoding the same file repeatedly
export const audioBufferCache = new Map();

// Reuse a single AudioContext to prevent exceeding the browser's hardware limit (typically 6)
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

export default function AudioWaveform({ url, duration, sourceOffset, zoom, color = '#2D8CFF' }) {
    const [peaks, setPeaks] = useState(null);

    // 1. Fetch and decode audio
    useEffect(() => {
        let isMounted = true;
        
        const loadAudio = async () => {
            if (audioBufferCache.has(url)) {
                setPeaks(audioBufferCache.get(url));
                return;
            }

            try {
                const response = await fetch(url);
                const arrayBuffer = await response.arrayBuffer();
                const audioContext = getAudioContext();
                const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
                
                // Calculate peaks (e.g., 100 peaks per second)
                const samplesPerSecond = 100;
                const channelData = audioBuffer.getChannelData(0); // Use first channel
                const totalSamples = channelData.length;
                const sampleRate = audioBuffer.sampleRate;
                const totalDuration = totalSamples / sampleRate;
                const numPeaks = Math.ceil(totalDuration * samplesPerSecond);
                
                const step = Math.floor(totalSamples / numPeaks);
                const computedPeaks = new Float32Array(numPeaks);
                
                for (let i = 0; i < numPeaks; i++) {
                    let peak = 0;
                    for (let j = 0; j < step; j++) {
                        const idx = (i * step) + j;
                        if (idx >= totalSamples) break;
                        const datum = Math.abs(channelData[idx]); 
                        if (datum > peak) peak = datum;
                    }
                    // Store the absolute maximum for this chunk
                    computedPeaks[i] = peak;
                }

                audioBufferCache.set(url, { data: computedPeaks, samplesPerSecond, duration: totalDuration });
                if (isMounted) {
                    setPeaks(audioBufferCache.get(url));
                }
            } catch (err) {
                console.error("Failed to generate audio waveform:", err);
            }
        };

        loadAudio();
        return () => { isMounted = false; };
    }, [url]);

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
