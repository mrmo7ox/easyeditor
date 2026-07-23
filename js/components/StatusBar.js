import { formatTime } from '../utils.js';

let statusTextEl;
let currentTimeEl;
let timeDisplayEl;
let zoomLevelEl;

export function updateStatus(text) {
    if (!statusTextEl) statusTextEl = document.getElementById('statusText');
    if (statusTextEl) statusTextEl.textContent = text;
}

export function updateTimeDisplay(seconds) {
    if (!currentTimeEl) currentTimeEl = document.getElementById('currentTime');
    if (!timeDisplayEl) timeDisplayEl = document.getElementById('timeDisplay');
    const formatted = formatTime(seconds);
    if (currentTimeEl) currentTimeEl.textContent = formatted;
    if (timeDisplayEl) timeDisplayEl.textContent = formatted;
}

export function updateZoomDisplay(zoomRatio) {
    if (!zoomLevelEl) zoomLevelEl = document.getElementById('zoomLevel');
    if (zoomLevelEl) zoomLevelEl.textContent = Math.round(zoomRatio * 100) + '%';
}

export function initStatusBar() {
    statusTextEl = document.getElementById('statusText');
    currentTimeEl = document.getElementById('currentTime');
    timeDisplayEl = document.getElementById('timeDisplay');
    zoomLevelEl = document.getElementById('zoomLevel');
}
