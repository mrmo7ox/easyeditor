/**
 * Generates a short, URL-safe unique ID.
 * @param {string} prefix - Optional prefix character (e.g. 'k', 'c', 't')
 */
export function generateId(prefix = '') {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/**
 * Safely revokes a blob: URL to free memory.
 * No-op if the URL is not a blob URL.
 */
export function revokeMediaUrl(url) {
    if (url && typeof url === 'string' && url.startsWith('blob:')) {
        try { URL.revokeObjectURL(url); } catch (_) {}
    }
}

export function getMediaMetadata(file, type) {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        if (type === 'video' || type === 'audio') {
            const media = document.createElement(type);
            media.src = url;
            media.onloadedmetadata = () => {
                resolve({
                    duration: media.duration || 10,
                    width: media.videoWidth || null,
                    height: media.videoHeight || null,
                    url: url, // Keep URL to load later in canvas
                    file: file
                });
            };
            media.onerror = () => {
                resolve({ duration: 10, width: null, height: null, url: url, file: file });
            };
        } else if (type === 'image') {
            const img = new Image();
            img.src = url;
            img.onload = () => {
                resolve({ width: img.width, height: img.height, duration: null, url: url, file: file });
            };
            img.onerror = () => {
                resolve({ width: null, height: null, duration: null, url: url, file: file });
            };
        } else {
            resolve({ width: null, height: null, duration: null, url: url, file: file });
        }
    });
}
