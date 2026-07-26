export default {
    id: "wavy-text",
    name: "Wavy Oscillating Text",
    category: "Text Effects > Text [Out]",
    controls: [
        { id: "speed", label: "Wave Speed", type: "number", min: 0.1, max: 20, default: 5 },
        { id: "height", label: "Wave Amplitude", type: "number", min: 0, max: 200, default: 20 },
        { id: "frequency", label: "Wave Frequency", type: "number", min: 0.1, max: 2, default: 0.5 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        const speed = controls.speed ?? 5;
        const height = controls.height ?? 20;
        const freq = controls.frequency ?? 0.5;
        return {
            yOffset: Math.sin(time * speed + charIndex * freq) * height
        };
    }
};
