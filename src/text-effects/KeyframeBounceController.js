export default {
    id: "keyframe-bounce-controller",
    name: "Keyframe Physics Bounce",
    category: "Motion & Physics > Keyframe Controls",
    controls: [
        { id: "targetProperty", label: "Target Property", type: "select", options: ["All", "position", "scale", "rotation", "opacity"], default: "All" },
        { id: "amplitude", label: "Elasticity / Amplitude", type: "number", min: 0.1, max: 3.0, default: 1.0 },
        { id: "gravity", label: "Gravity", type: "number", min: 0.1, max: 5.0, default: 1.0 },
        { id: "frequency", label: "Frequency / Speed", type: "number", min: 1, max: 20, default: 8 },
        { id: "maxBounces", label: "Max Bounces / Jumps", type: "number", min: 1, max: 10, default: 4 },
        { id: "inOutMode", label: "In-Out Mode", type: "select", options: ["out", "in", "in-out"], default: "out" }
    ],
    applyEffect: () => null
};
