import { state } from '../state.js';
import { updateStatus } from './StatusBar.js';
import { renderViewport } from './Viewport.js';
import { renderTimeline } from './Timeline.js';
import { renderAssets } from './AssetsPanel.js';

let compOverlay;
let closeCompBtn;
let createCompBtn;
let newCompBtnViewport;

// Form elements
let compName;
let compWidth;
let compHeight;
let compFps;
let compDuration;
let compBgColor;

export function openCompositionModal() {
    if (compOverlay) compOverlay.classList.add('show');
}

export function closeCompositionModal() {
    if (compOverlay) compOverlay.classList.remove('show');
}

export function createComposition() {
    const name = compName.value.trim() || 'Comp 1';
    const width = parseInt(compWidth.value, 10) || 1920;
    const height = parseInt(compHeight.value, 10) || 1080;
    const fps = parseInt(compFps.value, 10) || 30;
    const duration = parseInt(compDuration.value, 10) || 60;
    const bgColor = compBgColor.value || '#000000';

    const newCompAsset = {
        id: 'comp' + Date.now() + Math.random().toString(36).slice(2, 6),
        name,
        type: 'composition',
        width,
        height,
        fps,
        duration,
        bgColor,
        tracks: []
    };
    
    state.assets.push(newCompAsset);
    state.activeCompositionId = newCompAsset.id;
    state.currentTime = 0;

    updateStatus(`Composition created: ${name}`);
    closeCompositionModal();

    // Re-render UI components
    renderAssets();
    renderViewport();
    renderTimeline();
}

export function initCompositionModal() {
    compOverlay = document.getElementById('compOverlay');
    closeCompBtn = document.getElementById('closeComp');
    createCompBtn = document.getElementById('createCompBtn');
    newCompBtnViewport = document.getElementById('newCompBtnViewport');
    
    compName = document.getElementById('compName');
    compWidth = document.getElementById('compWidth');
    compHeight = document.getElementById('compHeight');
    compFps = document.getElementById('compFps');
    compDuration = document.getElementById('compDuration');
    compBgColor = document.getElementById('compBgColor');

    if (closeCompBtn) closeCompBtn.addEventListener('click', closeCompositionModal);
    if (createCompBtn) createCompBtn.addEventListener('click', createComposition);
    if (newCompBtnViewport) newCompBtnViewport.addEventListener('click', openCompositionModal);
}
