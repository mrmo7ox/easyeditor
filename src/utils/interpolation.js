import { UnitBezier } from './bezier'

// Linear interpolation between two numbers
const lerp = (v0, v1, t) => v0 * (1 - t) + v1 * t;

export function getInterpolatedValue(property, currentTime) {
    // Legacy support: if property is just a number or array
    if (typeof property === 'number' || Array.isArray(property)) {
        return property;
    }
    
    // If no keyframes or property missing, return static value
    if (!property || !property.keyframes || property.keyframes.length === 0) {
        return property?.value;
    }

    const { keyframes } = property;
    
    // Before first keyframe
    if (currentTime <= keyframes[0].time) {
        return keyframes[0].value;
    }

    // After last keyframe
    if (currentTime >= keyframes[keyframes.length - 1].time) {
        return keyframes[keyframes.length - 1].value;
    }

    // Find the two keyframes we are between
    let k1 = keyframes[0];
    let k2 = keyframes[1];
    for (let i = 0; i < keyframes.length - 1; i++) {
        if (currentTime >= keyframes[i].time && currentTime < keyframes[i+1].time) {
            k1 = keyframes[i];
            k2 = keyframes[i+1];
            break;
        }
    }

    // Interpolate value
    if (Array.isArray(k1.value)) {
        return k1.value.map((v, idx) => {
            let dimProgress = (currentTime - k1.time) / (k2.time - k1.time);
            if (k1.easing === 'hold') {
                dimProgress = 0;
            } else if (k1.easing === 'bezier') {
                const hOut = (Array.isArray(k1.handleOut) ? k1.handleOut[idx] : k1.handleOut) || { x: 0.33, y: 0 };
                const hIn = (Array.isArray(k2.handleIn) ? k2.handleIn[idx] : k2.handleIn) || { x: -0.33, y: 0 };
                const solver = new UnitBezier(hOut.x, hOut.y, 1 + hIn.x, 1 + hIn.y);
                dimProgress = solver.solve(dimProgress);
            } else if (k1.easing === 'ease-in') {
                dimProgress = dimProgress * dimProgress;
            } else if (k1.easing === 'ease-out') {
                dimProgress = dimProgress * (2 - dimProgress);
            } else if (k1.easing === 'ease-in-out') {
                dimProgress = dimProgress < .5 ? 2 * dimProgress * dimProgress : -1 + (4 - 2 * dimProgress) * dimProgress;
            }
            return lerp(v, k2.value[idx], dimProgress);
        });
    }

    let progress = (currentTime - k1.time) / (k2.time - k1.time);
    
    if (k1.easing === 'hold') {
        progress = 0;
    } else if (k1.easing === 'bezier') {
        const hOut = (Array.isArray(k1.handleOut) ? k1.handleOut[0] : k1.handleOut) || { x: 0.33, y: 0 };
        const hIn = (Array.isArray(k2.handleIn) ? k2.handleIn[0] : k2.handleIn) || { x: -0.33, y: 0 };
        const solver = new UnitBezier(hOut.x, hOut.y, 1 + hIn.x, 1 + hIn.y);
        progress = solver.solve(progress);
    } else if (k1.easing === 'ease-in') {
        progress = progress * progress;
    } else if (k1.easing === 'ease-out') {
        progress = progress * (2 - progress);
    } else if (k1.easing === 'ease-in-out') {
        progress = progress < .5 ? 2 * progress * progress : -1 + (4 - 2 * progress) * progress;
    }
    
    return lerp(k1.value, k2.value, progress);
}

export function getInterpolatedTransform(trackTransform, currentTime) {
    if (!trackTransform) return { position: [0,0], scale: [100, 100], rotation: 0, opacity: 100, volume: 100 };
    let scale = getInterpolatedValue(trackTransform.scale ?? [100, 100], currentTime);
    if (typeof scale === 'number') scale = [scale, scale];

    return {
        position: getInterpolatedValue(trackTransform.position ?? [0,0], currentTime),
        scale: scale,
        rotation: getInterpolatedValue(trackTransform.rotation ?? 0, currentTime),
        opacity: getInterpolatedValue(trackTransform.opacity ?? 100, currentTime),
        volume: trackTransform.volume ? getInterpolatedValue(trackTransform.volume, currentTime) : 100
    };
}
