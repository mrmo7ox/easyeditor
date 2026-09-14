export default {
    id: "whole-text-bounce",
    name: "Whole Text 0-100 Bounce",
    category: "Text Effects > Whole Text",
    controls: [
        { id: "overshoot", label: "Overshoot Bounce", type: "number", min: 0.1, max: 2.0, default: 0.4 },
        { id: "duration", label: "Pop Duration (s)", type: "number", min: 0.1, max: 2.0, default: 0.35 },
        { id: "frequency", label: "Spring Oscillation", type: "number", min: 2, max: 30, default: 14 },
        { id: "decay", label: "Spring Decay", type: "number", min: 1, max: 8, default: 4.5 }
    ],
    applyEffect: ({ time, controls }) => {
        const duration = Math.max(0.1, controls.duration ?? 0.35)
        const overshoot = controls.overshoot ?? 0.4
        const freq = controls.frequency ?? 14
        const decay = controls.decay ?? 4.5

        if (time <= 0) {
            return { opacity: 0, scale: 0 }
        }

        const t = time / duration
        let scaleVal = 1
        let opacityVal = Math.min(100, (time / 0.08) * 100)

        if (t < 1) {
            const spring = Math.sin(t * Math.PI * (freq / 4)) * overshoot * Math.exp(-t * decay)
            scaleVal = Math.max(0, t + spring)
        } else {
            const extraTime = time - duration
            const settling = Math.sin(extraTime * freq) * (overshoot * 0.3) * Math.exp(-extraTime * decay * 1.5)
            scaleVal = Math.max(0, 1 + settling)
        }

        return {
            opacity: opacityVal,
            scale: scaleVal
        }
    }
}
