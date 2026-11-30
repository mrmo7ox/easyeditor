import { computeStaggeredOutStart } from './staggerOut.js';

export default {
    id: "shrink-out",
    name: "Shrink Out",
    category: "Text Effects > Text [Out]",
    controls: [
        { id: "duration", label: "Duration (s)", type: "number", min: 0.1, max: 5, default: 0.5 },
        { id: "stagger", label: "Stagger (s)", type: "number", min: 0, max: 0.5, default: 0.05 }
    ],
    applyEffect: ({ charIndex, time, clipDuration, controls }) => {
        const duration = Math.max(0.1, controls.duration ?? 0.5);
        const outStartTime = computeStaggeredOutStart(clipDuration, duration, charIndex, controls.stagger ?? 0.05);
        if (time < outStartTime) return { opacity: 100, scale: 1 };
        const elapsed = time - outStartTime;
        const progress = Math.max(0, Math.min(1, elapsed / duration));
        return {
            opacity: (1 - progress) * 100,
            scale: Math.max(0, 1 - progress)
        };
    }
};
