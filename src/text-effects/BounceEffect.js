export default {
    id: "bounce-effect",
    name: "Physics Bounce & Spring",
    category: "Text Effects > Physics",
    controls: [
        { id: "bounces", label: "Bounce Count", type: "number", min: 1, max: 10, default: 4 },
        { id: "decay", label: "Friction / Damping", type: "number", min: 0.1, max: 2, default: 0.8 },
        { id: "height", label: "Bounce Height (px)", type: "number", min: 0, max: 500, default: 80 },
        { id: "frequency", label: "Bounce Frequency", type: "number", min: 0.5, max: 20, default: 6 },
        { id: "stagger", label: "Char Stagger (s)", type: "number", min: 0, max: 0.5, default: 0.05 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        const stagger = controls.stagger ?? 0.05;
        const charStart = charIndex * stagger;
        const elapsed = Math.max(0, time - charStart);

        const freq = controls.frequency ?? 6;
        const height = controls.height ?? 80;
        const decay = controls.decay ?? 0.8;

        // Physical damped bounce oscillation curve
        const bounceVal = Math.abs(Math.cos(elapsed * freq)) * height * Math.exp(-elapsed * decay * 2);

        return {
            yOffset: -bounceVal,
            scale: 1 + (bounceVal / Math.max(1, height)) * 0.15
        };
    }
};
