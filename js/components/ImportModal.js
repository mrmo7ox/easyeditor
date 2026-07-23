import { state } from '../state.js';
import { renderAssets } from './AssetsPanel.js';
import { updateStatus } from './StatusBar.js';

let importOverlay;
let importBtn;
let closeImport;
let browseBtn;
let fileInput;
let dropZoneBig;
let assetList;

export function openImportModal() {
    if (importOverlay) importOverlay.classList.add('show');
}

export function closeImportModal() {
    if (importOverlay) importOverlay.classList.remove('show');
}

function getMediaMetadata(file, type) {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(file);
        if (type === 'video' || type === 'audio') {
            const media = document.createElement(type);
            media.src = url;
            media.onloadedmetadata = () => {
                URL.revokeObjectURL(url);
                resolve({
                    duration: media.duration || 10,
                    width: media.videoWidth || null,
                    height: media.videoHeight || null
                });
            };
            media.onerror = () => {
                URL.revokeObjectURL(url);
                resolve({ duration: 10, width: null, height: null });
            };
        } else if (type === 'image') {
            const img = new Image();
            img.src = url;
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve({ width: img.width, height: img.height, duration: null });
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve({ width: null, height: null, duration: null });
            };
        } else {
            resolve({ width: null, height: null, duration: null });
        }
    });
}

async function handleFiles(files) {
    if (!files || !files.length) return;

    for (const file of Array.from(files)) {
        const type = file.type.startsWith('video/') ? 'video'
            : file.type.startsWith('audio/') ? 'audio'
                : file.type.startsWith('image/') ? 'image'
                    : 'unknown';

        if (type === 'unknown') continue;

        const metadata = await getMediaMetadata(file, type);

        const newAsset = {
            id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6),
            name: file.name,
            type: type,
            size: (file.size / 1024 / 1024).toFixed(2) + ' MB',
            color: type === 'video' ? 'ae-blue' : type === 'audio' ? 'ae-green' : 'yellow-400',
            duration: metadata.duration,
            width: metadata.width,
            height: metadata.height,
            format: type === 'image' ? (file.name.split('.').pop() || '').toUpperCase() : null,
        };

        state.assets.push(newAsset);
    }

    renderAssets();
    closeImportModal();
    updateStatus(`Imported ${files.length} file(s)`);
}

export function initImportModal() {
    importOverlay = document.getElementById('importOverlay');
    importBtn = document.getElementById('importBtn');
    closeImport = document.getElementById('closeImport');
    browseBtn = document.getElementById('browseBtn');
    fileInput = document.getElementById('fileInput');
    dropZoneBig = document.getElementById('dropZoneBig');
    assetList = document.getElementById('assetList');

    if (importBtn) {
        importBtn.addEventListener('click', openImportModal);
    }

    if (closeImport) {
        closeImport.addEventListener('click', closeImportModal);
    }

    if (browseBtn && fileInput) {
        browseBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => handleFiles(e.target.files));
    }

    // Global dragover prevent default to allow dropping
    document.addEventListener('dragover', (e) => e.preventDefault());
    document.addEventListener('drop', (e) => e.preventDefault());

    // Modal Drop zone
    if (dropZoneBig) {
        dropZoneBig.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZoneBig.classList.add('drag-over');
        });

        dropZoneBig.addEventListener('dragleave', () => {
            dropZoneBig.classList.remove('drag-over');
        });

        dropZoneBig.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZoneBig.classList.remove('drag-over');
            if (e.dataTransfer.files && e.dataTransfer.files.length) {
                handleFiles(e.dataTransfer.files);
            }
        });
    }

    // Asset list drop zone
    if (assetList) {
        assetList.addEventListener('dragover', (e) => {
            e.preventDefault();
            assetList.classList.add('drag-over');
        });

        assetList.addEventListener('dragleave', () => {
            assetList.classList.remove('drag-over');
        });

        assetList.addEventListener('drop', (e) => {
            e.preventDefault();
            assetList.classList.remove('drag-over');
            if (e.dataTransfer.files && e.dataTransfer.files.length) {
                handleFiles(e.dataTransfer.files);
            }
        });
    }
}
