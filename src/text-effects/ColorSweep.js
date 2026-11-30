function parseHex(hex) {
    const value = typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? hex : null;
    if (!value) return null;
    return [1, 3, 5].map(offset => parseInt(value.slice(offset, offset + 2), 16));
}

export default {
    id: "color-sweep",
    name: "Color Sweep",
    category: "Text Effects > Text [In]",
    controls: [
        { id: "fromColor", label: "Start Color", type: "color", default: "#ff5a1f" },
        { id: "start", label: "Start (s)", type: "number", min: 0, max: 60, default: 0 },
        { id: "duration", label: "Per-Char Duration (s)", type: "number", min: 0.01, max: 5, default: 0.25 },
        { id: "stagger", label: "Stagger (s)", type: "number", min: 0, max: 1, default: 0.05 }
    ],
    applyEffect: ({ charIndex, time, controls, fillColor }) => {
        const from = parseHex(controls.fromColor);
        const to = parseHex(fillColor);
        if (!from || !to) return {};
        const begin = (controls.start ?? 0) + (controls.stagger ?? 0.05) * charIndex;
        const progress = Math.max(0, Math.min(1, (time - begin) / Math.max(0.01, controls.duration ?? 0.25)));
        if (progress >= 1) return {};
        const mixed = from.map((channel, i) => Math.round(channel + (to[i] - channel) * progress));
        return { fillColor: `rgb(${mixed[0]}, ${mixed[1]}, ${mixed[2]})` };
    }
};
