export default {
    id: "typewriter",
    name: "Typewriter In",
    category: "Text Effects > Text [In]",
    controls: [
        { id: "speed", label: "Chars / Sec", type: "number", min: 1, max: 100, default: 12 },
        { id: "stagger", label: "Char Delay (s)", type: "number", min: 0, max: 1, default: 0.08 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        const charStartTime = charIndex * (controls.stagger || (1 / (controls.speed || 10)));
        return {
            opacity: time >= charStartTime ? 100 : 0
        };
    }
};
