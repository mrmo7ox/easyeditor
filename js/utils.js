/**
 * Formats seconds into HH:MM:SS:FF timecode string at 30fps.
 */
export function formatTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const f = Math.floor((seconds % 1) * 30);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
}

/**
 * Returns icon symbol for a given asset type.
 */
export function getAssetIcon(type) {
    const icons = { video: '▶', audio: '♪', text: 'T', image: '🖼', effect: '✨', composition: '🎬' };
    return icons[type] || '📄';
}

/**
 * Returns color classes for an asset item badge based on type.
 */
export function getAssetColorClass(type) {
    const colors = {
        video: 'bg-ae-blue/20 text-ae-blue',
        audio: 'bg-ae-green/20 text-ae-green',
        text: 'bg-ae-purple/20 text-ae-purple',
        image: 'bg-yellow-900/30 text-yellow-400',
        effect: 'bg-ae-purple/20 text-ae-purple',
        composition: 'bg-red-900/30 text-red-400'
    };
    return colors[type] || 'bg-ae-muted/20 text-ae-muted';
}

/**
 * Returns timeline clip class for styling based on type.
 */
export function getClipClass(type) {
    const classes = { video: 'video', audio: 'audio', text: 'text', image: 'video', effect: 'effect', composition: 'text' };
    return classes[type] || 'video';
}
