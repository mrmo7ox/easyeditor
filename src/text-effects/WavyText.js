export default {
    id: "wavy-text",
    name: "Wavy Text",
    category: "Text Effects [Out]",
    controls: [
        { id: "speed", label: "Speed", type: "number", min: 1, max: 20, default: 5 },
        { id: "height", label: "Height", type: "number", min: 0, max: 200, default: 20 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        return {
            yOffset: Math.sin(time * controls.speed + charIndex) * controls.height
        };
    }
};
