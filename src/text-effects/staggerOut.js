// Computes when a character's "exit" animation should begin, staggered by charIndex.
// For small stagger*charIndex (the common case) this matches the simple linear formula
// (preWindow - charIndex*stagger). Once the stagger would exceed the time available before
// the exit duration must complete, it compresses asymptotically toward 0 instead of clamping
// every overflowing character to the exact same start time (which made long captions with a
// high character count fade out for almost their entire visible duration).
export const computeStaggeredOutStart = (clipDuration, duration, charIndex, stagger) => {
    const preWindow = Math.max(0, clipDuration - duration);
    if (preWindow <= 0) return 0;
    const rawOffset = Math.max(0, charIndex * stagger);
    return preWindow * Math.exp(-rawOffset / preWindow);
};
