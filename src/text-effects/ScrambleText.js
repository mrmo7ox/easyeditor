const CHARSETS = {
    letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    alphanumeric: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
    symbols: '#%&@$*+=?!<>/\\|_-'
};

function pseudoRandom(a, b) {
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return x - Math.floor(x);
}

export default {
    id: "scramble-text",
    name: "Scramble Decode",
    category: "Text Effects > Text [In]",
    controls: [
        { id: "start", label: "Start (s)", type: "number", min: 0, max: 60, default: 0 },
        { id: "duration", label: "Scramble Time (s)", type: "number", min: 0, max: 10, default: 0.5 },
        { id: "stagger", label: "Stagger (s)", type: "number", min: 0, max: 0.5, default: 0.03 },
        { id: "rate", label: "Changes per Second", type: "number", min: 1, max: 60, default: 24 },
        { id: "charset", label: "Characters", type: "select", options: ["letters", "alphanumeric", "symbols"], default: "letters" }
    ],
    applyEffect: ({ charIndex, char, time, controls }) => {
        if (!char || /\s/.test(char)) return {};
        const start = controls.start ?? 0;
        const settleAt = start + (controls.duration ?? 0.5) + (controls.stagger ?? 0.03) * charIndex;
        if (time < start || time >= settleAt) return {};
        const pool = CHARSETS[controls.charset] || CHARSETS.letters;
        const tick = Math.floor(time * Math.max(1, controls.rate ?? 24));
        return { char: pool[Math.floor(pseudoRandom(charIndex, tick) * pool.length)] };
    }
};
