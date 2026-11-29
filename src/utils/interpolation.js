import { UnitBezier } from './bezier'

// Linear interpolation between two numbers
const lerp = (v0, v1, t) => v0 * (1 - t) + v1 * t;
const isNumeric = (v) => (typeof v === 'number' && Number.isFinite(v))
    || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));

const easeKeyframeBounce = (p, params = {}) => {
    params = params || {};
    const rawAmp = params.amplitude ?? params.height;
    const amplitude = (rawAmp !== undefined && !isNaN(Number(rawAmp))) ? Number(rawAmp) : 1.0;
    const rawGrav = params.gravity;
    const gravity = (rawGrav !== undefined && !isNaN(Number(rawGrav))) ? Number(rawGrav) : 1.0;
    const rawFreq = params.frequency;
    const frequency = (rawFreq !== undefined && !isNaN(Number(rawFreq))) ? Number(rawFreq) : 8.0;
    const rawBounces = params.maxBounces;
    const maxBounces = (rawBounces !== undefined && !isNaN(Number(rawBounces))) ? Number(rawBounces) : 4.0;
    const inOutMode = (params.inOutMode && typeof params.inOutMode === 'string') ? params.inOutMode : 'out';

    const calcBounce = (t) => {
        const freq = frequency * Math.PI;
        const decayFactor = Math.exp(-t * gravity * 4);
        const cycleLimit = freq > 0 ? (maxBounces * Math.PI) / freq : Infinity;
        const activeTime = Math.min(t, cycleLimit);
        
        const oscillation = Math.abs(Math.cos(activeTime * freq)) * (1 - t) * decayFactor;
        const bounceCurve = 1 - oscillation;
        
        return t * (1 - amplitude) + bounceCurve * amplitude;
    };

    if (inOutMode === 'in') {
        return 1 - calcBounce(1 - p);
    } else if (inOutMode === 'in-out') {
        if (p < 0.5) {
            return (1 - calcBounce(1 - (p * 2))) * 0.5;
        } else {
            return calcBounce((p - 0.5) * 2) * 0.5 + 0.5;
        }
    } else {
        return calcBounce(p);
    }
};

const easeElasticOut = (p, params = {}) => {
    params = params || {};
    const heightMult = params.amplitude ?? (params.height ?? 1.0);
    const c4 = (2 * Math.PI) / 3;
    const base = p === 0 ? 0 : p === 1 ? 1 : Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * c4) + 1;
    return p * (1 - heightMult) + base * heightMult;
};

const extractBounceParamsFromTransform = (trackTransform, currentTime, propertyName = null) => {
    if (!trackTransform) return null;
    
    // Find all bounce effects (keys ending with _amplitude)
    const ampKeys = Object.keys(trackTransform).filter(k => k.endsWith('_amplitude'));
    if (ampKeys.length === 0) return null;

    let bestPrefix = null;

    if (propertyName) {
        // Try to find one that exactly targets this property
        for (const ampKey of ampKeys) {
            const prefix = ampKey.substring(0, ampKey.lastIndexOf('_amplitude'));
            const targetPropVal = getInterpolatedValue(trackTransform[`${prefix}_targetProperty`], currentTime);
            if (targetPropVal === propertyName) {
                bestPrefix = prefix;
                break;
            }
        }
    }
    
    // Fallback to "All" or undefined
    if (!bestPrefix) {
        for (const ampKey of ampKeys) {
            const prefix = ampKey.substring(0, ampKey.lastIndexOf('_amplitude'));
            const targetPropVal = getInterpolatedValue(trackTransform[`${prefix}_targetProperty`], currentTime);
            if (!targetPropVal || targetPropVal === 'All') {
                bestPrefix = prefix;
                break;
            }
        }
    }

    if (!bestPrefix) {
        // Just grab the first one if no targeting matches
        bestPrefix = ampKeys[0].substring(0, ampKeys[0].lastIndexOf('_amplitude'));
    }

    const amplitude = getInterpolatedValue(trackTransform[`${bestPrefix}_amplitude`], currentTime);
    const gravity = getInterpolatedValue(trackTransform[`${bestPrefix}_gravity`], currentTime);
    const frequency = getInterpolatedValue(trackTransform[`${bestPrefix}_frequency`], currentTime);
    const maxBounces = getInterpolatedValue(trackTransform[`${bestPrefix}_maxBounces`], currentTime);
    const inOutMode = getInterpolatedValue(trackTransform[`${bestPrefix}_inOutMode`], currentTime);

    return {
        amplitude: (amplitude !== undefined && !isNaN(Number(amplitude))) ? Number(amplitude) : 1.0,
        gravity: (gravity !== undefined && !isNaN(Number(gravity))) ? Number(gravity) : 1.0,
        frequency: (frequency !== undefined && !isNaN(Number(frequency))) ? Number(frequency) : 8.0,
        maxBounces: (maxBounces !== undefined && !isNaN(Number(maxBounces))) ? Number(maxBounces) : 4.0,
        inOutMode: typeof inOutMode === 'string' ? inOutMode : 'out'
    };
};

const KEYFRAME_TIME_TOLERANCE = 0.01;

export function findKeyframeIndexAtTime(keyframes, time) {
    if (!Array.isArray(keyframes)) return -1;
    return keyframes.findIndex(k => Math.abs(k.time - time) < KEYFRAME_TIME_TOLERANCE);
}

export function getInterpolatedValue(property, currentTime, parentTransform = null, propertyName = null) {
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

    const dynamicBounceParams = (k2.easing === 'bounce' || k1.easing === 'bounce' || k2.easing === 'elastic' || k1.easing === 'elastic')
        ? (extractBounceParamsFromTransform(parentTransform, currentTime, propertyName) || k2.bounceParams || k1.bounceParams)
        : null;

    if (Array.isArray(k1.value) !== Array.isArray(k2.value)) {
        return k1.value;
    }

    // Interpolate value
    if (Array.isArray(k1.value)) {
        return k1.value.map((v, idx) => {
            if (!isNumeric(v) || !isNumeric(k2.value[idx])) return v;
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
            } else if (k1.easing === 'bounce' || k2.easing === 'bounce') {
                dimProgress = easeKeyframeBounce(dimProgress, dynamicBounceParams);
            } else if (k1.easing === 'elastic' || k2.easing === 'elastic') {
                dimProgress = easeElasticOut(dimProgress, dynamicBounceParams);
            }
            return lerp(v, k2.value[idx], dimProgress);
        });
    }

    if (!isNumeric(k1.value) || !isNumeric(k2.value)) {
        return k1.value;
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
    } else if (k1.easing === 'bounce' || k2.easing === 'bounce') {
        progress = easeKeyframeBounce(progress, dynamicBounceParams);
    } else if (k1.easing === 'elastic' || k2.easing === 'elastic') {
        progress = easeElasticOut(progress, dynamicBounceParams);
    }
    
    return lerp(k1.value, k2.value, progress);
}

export function getInterpolatedTransform(trackTransform, currentTime) {
    if (!trackTransform) return { position: [960, 540], scale: [100, 100], rotation: 0, opacity: 100, volume: 100, speed: 100 };
    let scale = getInterpolatedValue(trackTransform.scale ?? [100, 100], currentTime, trackTransform, 'scale');
    if (typeof scale === 'number') scale = [scale, scale];

    const result = {
        position: getInterpolatedValue(trackTransform.position ?? [960, 540], currentTime, trackTransform, 'position'),
        scale: scale,
        rotation: getInterpolatedValue(trackTransform.rotation ?? 0, currentTime, trackTransform, 'rotation'),
        opacity: getInterpolatedValue(trackTransform.opacity ?? 100, currentTime, trackTransform, 'opacity'),
        volume: trackTransform.volume ? getInterpolatedValue(trackTransform.volume, currentTime, trackTransform, 'volume') : 100,
        speed: trackTransform.speed ? getInterpolatedValue(trackTransform.speed, currentTime, trackTransform, 'speed') : 100
    };

    // Interpolate all custom properties (effect controls, text parameters, custom animators)
    Object.keys(trackTransform).forEach(key => {
        if (!['position', 'scale', 'rotation', 'opacity', 'volume', 'speed'].includes(key)) {
            result[key] = getInterpolatedValue(trackTransform[key], currentTime, trackTransform, key);
        }
    });

    return result;
}
