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
