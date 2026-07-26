export default {
    id: "fade-in-char",
    name: "Fade In (Char by Char)",
    category: "Text Effects > Text [In]",
    controls: [
        { id: "duration", label: "Fade Duration (s)", type: "number", min: 0.1, max: 5, default: 0.5 },
        { id: "stagger", label: "Stagger Delay (s)", type: "number", min: 0, max: 0.5, default: 0.05 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        const charStart = charIndex * (controls.stagger ?? 0.05);
        const duration = Math.max(0.1, controls.duration ?? 0.5);
        const progress = Math.max(0, Math.min(1, (time - charStart) / duration));
        return {
            opacity: progress * 100
        };
    }
};
