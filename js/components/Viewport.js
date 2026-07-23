import { state, getActiveComposition } from '../state.js';
import { openCompositionModal } from './CompositionModal.js';

let canvasContainer;
let viewportPlaceholder;
let newCompBtnViewport;
let viewportSettingsText;

export function renderViewport() {
    if (!canvasContainer) return;
    
    const activeComp = getActiveComposition();

    if (!activeComp) {
        canvasContainer.style.display = 'none';
        if (viewportPlaceholder) viewportPlaceholder.style.display = 'flex';
    } else {
        canvasContainer.style.display = 'block';
        if (viewportPlaceholder) viewportPlaceholder.style.display = 'none';

        // Update canvas size to match aspect ratio
        // In a real app we'd scale it properly based on available width/height
        const aspect = activeComp.width / activeComp.height;
        const h = 360;
        const w = h * aspect;
        
        canvasContainer.style.width = `${w}px`;
        canvasContainer.style.height = `${h}px`;
        canvasContainer.style.backgroundColor = activeComp.bgColor;
        
        // Clear placeholder grid if we wanted, but we keep it for now as part of "transparent" bg look.
    }
}

/**
 * Viewport Preview Component
 */
export function initViewport() {
    canvasContainer = document.getElementById('viewportCanvas');
    viewportPlaceholder = document.getElementById('viewportPlaceholder');
    newCompBtnViewport = document.getElementById('newCompBtnViewport');
    viewportSettingsText = document.getElementById('viewportSettingsText');

    if (!canvasContainer) return;

    // Viewport interactive overlay controls
    const playOverlayBtn = canvasContainer.querySelector('button:nth-child(1)');
    const pauseOverlayBtn = canvasContainer.querySelector('button:nth-child(2)');

    if (playOverlayBtn) {
        playOverlayBtn.addEventListener('click', () => {
            const playBtn = document.getElementById('playBtn');
            if (playBtn) playBtn.click();
        });
    }

    if (pauseOverlayBtn) {
        pauseOverlayBtn.addEventListener('click', () => {
            const playBtn = document.getElementById('playBtn');
            if (playBtn && state.isPlaying) playBtn.click();
        });
    }
}
