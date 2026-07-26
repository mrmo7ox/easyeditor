export default {
    id: "scale-pop-in",
    name: "Scale Pop In",
    category: "Text Effects > Text [In]",
    controls: [
        { id: "duration", label: "Duration (s)", type: "number", min: 0.1, max: 5, default: 0.5 },
        { id: "startScale", label: "Start Scale", type: "number", min: 0, max: 5, default: 0 },
        { id: "stagger", label: "Stagger (s)", type: "number", min: 0, max: 0.5, default: 0.05 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        const charStart = charIndex * (controls.stagger ?? 0.05);
        const duration = Math.max(0.1, controls.duration ?? 0.5);
        const progress = Math.max(0, Math.min(1, (time - charStart) / duration));
        let scaleVal = controls.startScale + (1 - controls.startScale) * progress;
        if (progress > 0 && progress < 1) {
            scaleVal += Math.sin(progress * Math.PI) * 0.3;
        }
        return {
            opacity: progress * 100,
            scale: Math.max(0, scaleVal)
        };
    }
};
