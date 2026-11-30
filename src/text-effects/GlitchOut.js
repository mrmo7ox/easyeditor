import { computeStaggeredOutStart } from './staggerOut.js';

export default {
    id: "glitch-out",
    name: "Glitch Disappear",
    category: "Text Effects > Text [Out]",
    controls: [
        { id: "duration", label: "Duration (s)", type: "number", min: 0.1, max: 5, default: 0.8 },
        { id: "intensity", label: "Glitch Jitter", type: "number", min: 1, max: 100, default: 20 },
        { id: "stagger", label: "Stagger (s)", type: "number", min: 0, max: 0.5, default: 0.04 }
    ],
    applyEffect: ({ charIndex, time, clipDuration, controls }) => {
        const duration = Math.max(0.1, controls.duration ?? 0.8);
        const outStartTime = computeStaggeredOutStart(clipDuration, duration, charIndex, controls.stagger ?? 0.04);
        if (time < outStartTime) return { opacity: 100 };
        const elapsed = time - outStartTime;
        const progress = Math.max(0, Math.min(1, elapsed / duration));
        
        const seed = Math.sin(charIndex * 12.9898 + Math.floor(time * 30) * 78.233) * 43758.5453;
        const randX = ((seed % 1) - 0.5) * (controls.intensity ?? 20) * progress;
        const randY = (((seed * 1.5) % 1) - 0.5) * (controls.intensity ?? 20) * progress;
        const flickerOpacity = ((seed * 2.3) % 1) > (progress * 0.8) ? 100 : 0;

        return {
            opacity: flickerOpacity,
            xOffset: randX,
            yOffset: randY
        };
    }
};
