import React, { useEffect, useRef, useState } from 'react';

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

export default function AudioWaveform({ url, duration, sourceOffset, zoom, color = '#2D8CFF' }) {
    const canvasRef = useRef(null);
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

    // 2. Draw waveform on canvas
    useEffect(() => {
        if (!peaks || !canvasRef.current) return;

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        const width = duration * zoom;
        const height = canvas.clientHeight || 22; // Use clientHeight to avoid infinite scaling on re-renders
        
        // Match CSS display width exactly for high DPI
        canvas.width = width * (window.devicePixelRatio || 1);
        canvas.height = height * (window.devicePixelRatio || 1);
        ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1);

        ctx.clearRect(0, 0, width, height);
        
        // Draw center line
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.2;
        ctx.fillRect(0, height / 2, width, 1);
        
        ctx.globalAlpha = 0.6;
        ctx.beginPath();

        const { data, samplesPerSecond } = peaks;
        const startSampleIndex = Math.floor(sourceOffset * samplesPerSecond);
        
        const secondsPerPixel = 1 / zoom;
        const samplesPerPixel = secondsPerPixel * samplesPerSecond;

        // Draw at most 1 line per pixel to prevent performance issues
        for (let x = 0; x < width; x++) {
            const startIdx = Math.floor(startSampleIndex + x * samplesPerPixel);
            let endIdx = Math.floor(startSampleIndex + (x + 1) * samplesPerPixel);
            if (endIdx === startIdx) endIdx = startIdx + 1; // Always check at least one sample

            let peak = 0;
            for (let j = startIdx; j < endIdx; j++) {
                if (j >= 0 && j < data.length && data[j] > peak) {
                    peak = data[j];
                }
            }

            if (peak > 0) {
                const y = Math.max(1, (peak * height) / 2);
                const px = Math.floor(x) + 0.5; // Snap to pixel grid for sharper lines
                ctx.moveTo(px, height / 2 - y);
                ctx.lineTo(px, height / 2 + y);
            }
        }
        
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();

    }, [peaks, duration, sourceOffset, zoom, color]);

    return (
        <canvas 
            ref={canvasRef} 
            className="absolute top-0 left-0 w-full h-full pointer-events-none opacity-80 mix-blend-screen"
            style={{ width: duration * zoom + 'px', height: '100%' }}
        />
    );
}
