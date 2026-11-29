/**
 * Generates a short, URL-safe unique ID.
 * @param {string} prefix - Optional prefix character (e.g. 'k', 'c', 't')
 */
export function formatTimecode(t, fps) {
    const h = Math.floor(t / 3600).toString().padStart(2, '0')
    const m = Math.floor((t % 3600) / 60).toString().padStart(2, '0')
    const s = Math.floor(t % 60).toString().padStart(2, '0')
    const f = Math.min(fps - 1, Math.floor((t % 1) * fps + 1e-6)).toString().padStart(2, '0')
    return `${h}:${m}:${s}:${f}`
}

export function generateId(prefix = '') {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/**
 * Safely revokes a blob: URL to free memory.
 * No-op if the URL is not a blob URL.
 */
export function revokeMediaUrl(url) {
    if (url && typeof url === 'string' && url.startsWith('blob:')) {
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    }
}

export function getMediaMetadata(file, type) {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        if (type === 'video') {
            const media = document.createElement('video');
            media.preload = 'auto';
            media.muted = true;
            media.playsInline = true;
            media.src = url;
            let resolved = false;

            const captureThumbnail = () => {
                if (resolved) return;
                resolved = true;
                let thumbnailUrl = null;
                try {
                    const canvas = document.createElement('canvas');
                    const w = media.videoWidth || 160;
                    const h = media.videoHeight || 90;
                    canvas.width = Math.min(160, w);
                    canvas.height = Math.round((canvas.width / w) * h) || 90;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.drawImage(media, 0, 0, canvas.width, canvas.height);
                        thumbnailUrl = canvas.toDataURL('image/jpeg', 0.7);
                    }
                } catch {
                    thumbnailUrl = null;
                }
                resolve({
                    duration: media.duration || 10,
                    width: media.videoWidth || null,
                    height: media.videoHeight || null,
                    url: url,
                    thumbnailUrl: thumbnailUrl,
                    file: file
                });
            };

            media.onloadeddata = () => {
                if (media.duration > 0.1) {
                    media.currentTime = Math.min(0.5, media.duration / 4);
                } else {
                    captureThumbnail();
                }
            };
            media.onseeked = () => {
                captureThumbnail();
            };
            media.onerror = () => {
                if (resolved) return;
                resolved = true;
                resolve({ duration: 10, width: null, height: null, url: url, thumbnailUrl: null, file: file });
            };
            setTimeout(() => {
                if (!resolved) captureThumbnail();
            }, 1000);
        } else if (type === 'audio') {
            const media = document.createElement('audio');
            media.src = url;
            media.onloadedmetadata = () => {
                resolve({
                    duration: media.duration || 10,
                    width: null,
                    height: null,
                    url: url,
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
                resolve({ width: img.width, height: img.height, duration: null, url: url, thumbnailUrl: url, file: file });
            };
            img.onerror = () => {
                resolve({ width: null, height: null, duration: null, url: url, thumbnailUrl: null, file: file });
            };
        } else {
            resolve({ width: null, height: null, duration: null, url: url, file: file });
        }
    });
}
