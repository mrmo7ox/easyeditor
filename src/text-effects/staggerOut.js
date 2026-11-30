export const computeStaggeredOutStart = (clipDuration, duration, charIndex, stagger) => {
    const preWindow = Math.max(0, clipDuration - duration);
    if (preWindow <= 0) return 0;
    const rawOffset = Math.max(0, charIndex * stagger);
    return preWindow * Math.exp(-rawOffset / preWindow);
};
