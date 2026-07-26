export default {
    id: "slide-in-char",
    name: "Slide In (Char by Char)",
    category: "Text Effects > Text [In]",
    controls: [
        { id: "duration", label: "Duration (s)", type: "number", min: 0.1, max: 5, default: 0.6 },
        { id: "offsetY", label: "Y Offset (px)", type: "number", min: -500, max: 500, default: 60 },
        { id: "offsetX", label: "X Offset (px)", type: "number", min: -500, max: 500, default: 0 },
        { id: "stagger", label: "Stagger (s)", type: "number", min: 0, max: 0.5, default: 0.04 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        const charStart = charIndex * (controls.stagger ?? 0.04);
        const duration = Math.max(0.1, controls.duration ?? 0.6);
        const progress = Math.max(0, Math.min(1, (time - charStart) / duration));
        const ease = progress * (2 - progress);
        const invEase = 1 - ease;
        return {
            opacity: progress * 100,
            xOffset: (controls.offsetX ?? 0) * invEase,
            yOffset: (controls.offsetY ?? 60) * invEase
        };
    }
};
