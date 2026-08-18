/**
 * fontLoader.js
 * Utility to load and ensure web fonts are ready before canvas measurement and rendering.
 */

export function ensureFontLoaded(fontFamily) {
    if (typeof document === 'undefined' || !document.fonts) return Promise.resolve(true);
    return document.fonts.load(`16px "${fontFamily}"`).then(() => {
        return true;
    }).catch(err => {
        console.warn(`Font load warning for "${fontFamily}":`, err);
        return false;
    });
}

export function isFontAvailable(fontFamily) {
    if (typeof document === 'undefined' || !document.fonts) return true;
    try {
        return document.fonts.check(`16px "${fontFamily}"`);
    } catch (e) {
        return true;
    }
}
