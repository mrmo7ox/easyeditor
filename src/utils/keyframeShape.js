const EASED_SLOPE_THRESHOLD = 0.9;
const BOUNCY_EASINGS = ['bounce', 'elastic'];

const firstHandle = (handle) => (Array.isArray(handle) ? handle[0] : handle);

const isHandleEased = (handle) => {
    const h = firstHandle(handle);
    if (!h || !Number.isFinite(h.x) || !Number.isFinite(h.y) || Math.abs(h.x) < 1e-6) return false;
    return Math.abs(h.y / h.x) < EASED_SLOPE_THRESHOLD;
};

const outgoingSide = (keyframe) => {
    const easing = keyframe.easing || 'linear';
    if (easing === 'hold') return 'hold';
    if (BOUNCY_EASINGS.includes(easing)) return 'auto';
    if (easing === 'ease-in' || easing === 'ease-in-out') return 'ease';
    if (easing === 'bezier') return isHandleEased(keyframe.handleOut ?? { x: 0.33, y: 0 }) ? 'ease' : 'linear';
    return 'linear';
};

const incomingSide = (previousKeyframe, keyframe) => {
    if (!previousKeyframe) return 'linear';
    const easing = previousKeyframe.easing || 'linear';
    if (easing === 'hold') return 'hold';
    if (BOUNCY_EASINGS.includes(easing) || BOUNCY_EASINGS.includes(keyframe.easing)) return 'auto';
    if (easing === 'ease-out' || easing === 'ease-in-out') return 'ease';
    if (easing === 'bezier') return isHandleEased(keyframe.handleIn ?? { x: -0.33, y: 0 }) ? 'ease' : 'linear';
    return 'linear';
};

export function getKeyframeSides(sortedKeyframes, index) {
    const keyframe = sortedKeyframes[index];
    return {
        incoming: incomingSide(sortedKeyframes[index - 1], keyframe),
        outgoing: outgoingSide(keyframe)
    };
}

const HALF_PATHS = {
    linear: 'M6 0 L1 6 L6 12 Z',
    ease: 'M6 0 L1.5 0 L4.5 6 L1.5 12 L6 12 Z',
    hold: 'M6 0 L1.5 0 L1.5 12 L6 12 Z',
    auto: 'M6 0 A6 6 0 0 0 6 12 Z'
};

export function getKeyframeHalfPath(sideType) {
    return HALF_PATHS[sideType] || HALF_PATHS.linear;
}
