export default {
    id: "scale-bounce",
    name: "Elastic Size Bounce",
    category: "Text Effects > Scale",
    controls: [
        { id: "amplitude", label: "Scale Amplitude", type: "number", min: 0.1, max: 3, default: 0.8 },
        { id: "frequency", label: "Bounce Frequency", type: "number", min: 1, max: 25, default: 12 },
        { id: "decay", label: "Damping Decay", type: "number", min: 0.5, max: 5, default: 2.2 },
        { id: "stagger", label: "Char Stagger (s)", type: "number", min: 0, max: 0.3, default: 0.04 }
    ],
    applyEffect: ({ charIndex, time, controls }) => {
        const stagger = controls.stagger ?? 0.04
        const charStart = charIndex * stagger
        const elapsed = Math.max(0, time - charStart)

        if (time < charStart) {
            return { opacity: 0, scale: 0 }
        }

        const amp = controls.amplitude ?? 0.8
        const freq = controls.frequency ?? 12
        const decay = controls.decay ?? 2.2

        const osc = Math.sin(elapsed * freq) * amp * Math.exp(-elapsed * decay)
        const scaleVal = Math.max(0, 1 + osc)
        const opacityVal = Math.min(100, (elapsed / 0.1) * 100)

        return {
            opacity: opacityVal,
            scale: scaleVal
        }
    }
}
