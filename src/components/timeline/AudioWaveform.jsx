import React, { useEffect, useRef, useState } from 'react';

// Cache decoded audio buffers to prevent fetching and decoding the same file repeatedly
const audioBufferCache = new Map();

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
                const audioContext = new (window.AudioContext || window.webkitAudioContext)();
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
                    let min = 1.0;
                    let max = -1.0;
                    for (let j = 0; j < step; j++) {
                        const datum = channelData[(i * step) + j]; 
                        if (datum < min) min = datum;
                        if (datum > max) max = datum;
                    }
                    // Store the absolute maximum for this chunk
                    computedPeaks[i] = Math.max(Math.abs(min), Math.abs(max));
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
        const height = canvas.height;
        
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
        const endSampleIndex = Math.floor((sourceOffset + duration) * samplesPerSecond);
        
        const numSamplesToDraw = endSampleIndex - startSampleIndex;
        if (numSamplesToDraw <= 0) return;

        // How many pixels wide is each sample?
        const pixelsPerSample = width / numSamplesToDraw;

        ctx.moveTo(0, height / 2);
        
        for (let i = 0; i < numSamplesToDraw; i++) {
            const sampleIndex = startSampleIndex + i;
            if (sampleIndex < 0 || sampleIndex >= data.length) continue;
            
            const amplitude = data[sampleIndex];
            const x = i * pixelsPerSample;
            const y = (amplitude * height) / 2;
            
            // Draw a vertical line for the peak (mirrored up and down)
            ctx.moveTo(x, height / 2 - y);
            ctx.lineTo(x, height / 2 + y);
        }
        
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, pixelsPerSample * 0.8);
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
