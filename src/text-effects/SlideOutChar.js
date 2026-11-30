import { computeStaggeredOutStart } from './staggerOut.js';

export default {
    id: "slide-out-char",
    name: "Slide Out (Char by Char)",
    category: "Text Effects > Text [Out]",
    controls: [
        { id: "duration", label: "Duration (s)", type: "number", min: 0.1, max: 5, default: 0.6 },
        { id: "offsetY", label: "Y Offset (px)", type: "number", min: -500, max: 500, default: -60 },
        { id: "offsetX", label: "X Offset (px)", type: "number", min: -500, max: 500, default: 0 },
        { id: "stagger", label: "Stagger (s)", type: "number", min: 0, max: 0.5, default: 0.04 }
    ],
    applyEffect: ({ charIndex, time, clipDuration, controls }) => {
        const duration = Math.max(0.1, controls.duration ?? 0.6);
        const outStartTime = computeStaggeredOutStart(clipDuration, duration, charIndex, controls.stagger ?? 0.04);
        if (time < outStartTime) return { opacity: 100, xOffset: 0, yOffset: 0 };
        const elapsed = time - outStartTime;
        const progress = Math.max(0, Math.min(1, elapsed / duration));
        const ease = progress * progress;
        return {
            opacity: (1 - progress) * 100,
            xOffset: (controls.offsetX ?? 0) * ease,
            yOffset: (controls.offsetY ?? -60) * ease
        };
    }
};
