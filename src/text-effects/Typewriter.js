export default {
    id: "typewriter",
    name: "Typewriter",
    category: "Text Effects [In]",
    controls: [
        { id: "speed", label: "Characters per second", type: "number", min: 1, max: 100, default: 10 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        // The time required to reveal up to charIndex
        const revealTime = charIndex * (1 / controls.speed);
        return {
            opacity: time >= revealTime ? 100 : 0
        };
    }
};
