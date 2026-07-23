import { state, getActiveComposition } from '../state.js';
import { getAssetIcon, getClipClass, formatTime } from '../utils.js';
import { updateStatus, updateTimeDisplay, updateZoomDisplay } from './StatusBar.js';
import { updateMotionTools } from './MotionTools.js';

let trackHeaders;
let trackArea;
let playhead;
let playheadTrack;
let playBtn;
let zoomInBtn;
let zoomOutBtn;
let zoomBar;
let isScrubbing = false;

function renderRuler() {
    const timeRuler = document.getElementById('timeRuler');
    const rulerTicks = document.getElementById('rulerTicks');
    if (!timeRuler || !rulerTicks) return;

    const activeComp = getActiveComposition();

    if (!activeComp) {
        timeRuler.innerHTML = '';
        rulerTicks.innerHTML = '';
        return;
    }

    const duration = activeComp.duration;
    
    let interval = 5;
    if (duration > 120) interval = 10;
    if (state.zoom > 2) interval = 1;
    if (state.zoom > 4) interval = 0.5;

    let timeHtml = '';
    let tickHtml = '';

    for (let t = 0; t <= duration; t += interval) {
        const leftPct = (t / duration) * 100 * state.zoom;
        timeHtml += `<span class="absolute" style="left: ${leftPct}%">${formatTime(t).slice(0, 8)}</span>`;
        tickHtml += `<div class="absolute bottom-0 w-px bg-ae-muted" style="left: ${leftPct}%; height: ${t % (interval * 2) === 0 ? '8px' : '4px'}"></div>`;
    }

    timeRuler.innerHTML = timeHtml;
    rulerTicks.innerHTML = tickHtml;
}

export function renderTimeline() {
    if (!trackHeaders || !trackArea) return;
    
    const activeComp = getActiveComposition();

    if (!activeComp) {
        trackHeaders.innerHTML = '<div class="p-2 text-2xs text-ae-muted text-center mt-8">No Composition</div>';
        trackArea.innerHTML = '';
        renderRuler();
        if (playhead) playhead.style.display = 'none';
        return;
    }

    if (playhead) playhead.style.display = 'block';

    trackHeaders.innerHTML = '';
    // We add a drop zone overlay for the whole track area so you can drop below existing tracks.
    trackArea.innerHTML = `
        <div class="absolute inset-0 z-0 drop-zone-bg"></div>
        <div class="playhead z-10" id="playheadTrack" style="left: 0%;"></div>
    `;
    playheadTrack = document.getElementById('playheadTrack');
    const dropZoneBg = trackArea.querySelector('.drop-zone-bg');
    
    // Global drop zone for new layers
    dropZoneBg.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        dropZoneBg.style.background = 'rgba(9, 71, 113, 0.1)';
    });
    dropZoneBg.addEventListener('dragleave', () => {
        dropZoneBg.style.background = '';
    });
    dropZoneBg.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZoneBg.style.background = '';
        const data = JSON.parse(e.dataTransfer.getData('application/json') || '{}');
        if (data.type === 'asset') {
            const asset = state.assets.find(a => a.id === data.assetId);
            if (asset && asset.id !== activeComp.id) { // Prevent dropping composition into itself
                const rect = trackArea.getBoundingClientRect();
                const x = e.clientX - rect.left + trackArea.scrollLeft;
                const startTime = (x / (rect.width * state.zoom)) * activeComp.duration;
                const duration = asset.duration || 5;

                const newTrack = {
                    id: 't' + Date.now(),
                    name: asset.name,
                    type: asset.type,
                    visible: true,
                    locked: false,
                    expanded: false,
                    transform: { position: [0, 0], scale: 100, rotation: 0, opacity: 100 },
                    clips: [{
                        id: 'c' + Date.now(),
                        assetId: asset.id,
                        start: Math.max(0, startTime),
                        duration: Math.min(duration, activeComp.duration - startTime),
                    }]
                };
                newTrack.clips[0].trackId = newTrack.id; // circular ref but useful
                
                activeComp.tracks = activeComp.tracks || [];
                activeComp.tracks.push(newTrack);
                renderTimeline();
                updateStatus(`Added new layer: ${asset.name}`);
            }
        }
    });

    renderRuler();

    // Update playhead positions
    const pct = (state.currentTime / activeComp.duration) * 100 * state.zoom;
    if (playhead) playhead.style.left = pct + '%';
    if (playheadTrack) playheadTrack.style.left = pct + '%';

    const tracks = activeComp.tracks || [];
    tracks.forEach((track, idx) => {
        // --- Header Row ---
        const header = document.createElement('div');
        header.className = `track-row h-8 border-b border-ae-border flex items-center px-2 gap-1 relative z-10 ${idx % 2 === 1 ? 'bg-ae-trackAlt' : ''}`;
        
        const isExpanded = track.expanded;
        
        header.innerHTML = `
            <button class="twirl-btn text-ae-muted hover:text-ae-text text-2xs w-4 flex items-center justify-center transition-transform ${isExpanded ? 'rotate-90' : ''}">▶</button>
            <button class="vis-btn text-ae-muted hover:text-ae-text text-xs w-4" title="Toggle visibility">${track.visible ? '👁' : '🚫'}</button>
            <button class="lock-btn text-ae-muted hover:text-ae-text text-xs w-4" title="Toggle lock">${track.locked ? '🔒' : '🔓'}</button>
            <span class="text-2xs text-ae-text truncate flex-1 ml-1 cursor-default">${track.name}</span>
            <div class="toggle-switch ${track.visible ? 'on' : ''}" data-track="${track.id}"></div>
        `;

        header.querySelector('.twirl-btn').addEventListener('click', () => {
            track.expanded = !track.expanded;
            renderTimeline();
        });

        header.querySelector('.toggle-switch').addEventListener('click', () => {
            track.visible = !track.visible;
            renderTimeline();
        });

        header.querySelector('.vis-btn').addEventListener('click', () => {
            track.visible = !track.visible;
            renderTimeline();
        });

        trackHeaders.appendChild(header);

        // --- Properties Sub-rows (if expanded) ---
        if (isExpanded) {
            const props = track.transform || { position: [0, 0], scale: 100, rotation: 0, opacity: 100 };
            const propNames = ['Position', 'Scale', 'Rotation', 'Opacity'];
            
            propNames.forEach((prop, pIdx) => {
                const propRow = document.createElement('div');
                propRow.className = `h-6 flex items-center pl-10 pr-2 border-b border-white/5 ${idx % 2 === 1 ? 'bg-ae-trackAlt/50' : 'bg-ae-surface/30'}`;
                
                let valStr = '';
                if (prop === 'Position') valStr = `${props.position[0]}, ${props.position[1]}`;
                else if (prop === 'Scale') valStr = `${props.scale}%`;
                else if (prop === 'Rotation') valStr = `${props.rotation}°`;
                else if (prop === 'Opacity') valStr = `${props.opacity}%`;

                propRow.innerHTML = `
                    <span class="text-2xs text-ae-muted flex-1">${prop}</span>
                    <span class="text-2xs text-ae-accent font-mono cursor-ew-resize hover:text-ae-blue">${valStr}</span>
                `;
                
                trackHeaders.appendChild(propRow);
            });
        }

        // --- Track Clips Row ---
        const trackRow = document.createElement('div');
        trackRow.className = `h-8 border-b border-ae-border relative z-10 ${idx % 2 === 1 ? 'bg-ae-trackAlt' : ''}`;
        trackRow.dataset.trackId = track.id;
        trackRow.style.width = `${state.zoom * 100}%`;

        // We can still drop onto an existing track to add another clip
        trackRow.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            trackRow.style.background = '#09477133';
        });

        trackRow.addEventListener('dragleave', () => {
            trackRow.style.background = '';
        });

        trackRow.addEventListener('drop', (e) => {
            e.preventDefault();
            trackRow.style.background = '';
            const data = JSON.parse(e.dataTransfer.getData('application/json') || '{}');
            if (data.type === 'asset') {
                const asset = state.assets.find(a => a.id === data.assetId);
                if (asset && asset.id !== activeComp.id) {
                    const rect = trackRow.getBoundingClientRect();
                    const x = e.clientX - rect.left;
                    const startTime = (x / rect.width) * activeComp.duration;
                    const duration = asset.duration || 5;

                    const newClip = {
                        id: 'c' + Date.now(),
                        assetId: asset.id,
                        start: Math.max(0, startTime),
                        duration: Math.min(duration, activeComp.duration - startTime),
                        trackId: track.id
                    };
                    track.clips.push(newClip);
                    renderTimeline();
                    updateStatus(`Added ${asset.name} to ${track.name}`);
                }
            }
        });

        // Render clips
        track.clips.forEach(clip => {
            const asset = state.assets.find(a => a.id === clip.assetId);
            if (!asset) return;

            const clipEl = document.createElement('div');
            const leftPct = (clip.start / activeComp.duration) * 100;
            const widthPct = (clip.duration / activeComp.duration) * 100;

            clipEl.className = `clip ${getClipClass(asset.type)}`;
            clipEl.style.left = leftPct + '%';
            clipEl.style.width = widthPct + '%';
            clipEl.draggable = true;
            clipEl.dataset.clipId = clip.id;

            clipEl.innerHTML = `
                <span class="mr-1">${getAssetIcon(asset.type)}</span>
                <span class="truncate">${asset.name}</span>
            `;

            clipEl.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('application/json', JSON.stringify({ type: 'clip', clipId: clip.id, trackId: track.id }));
                e.dataTransfer.effectAllowed = 'move';
            });

            clipEl.addEventListener('click', (e) => {
                e.stopPropagation();
                state.selectedClip = clip.id;
                updateStatus(`Selected clip: ${asset.name}`);
                updateMotionTools(clip);
            });

            trackRow.appendChild(clipEl);
        });

        trackArea.appendChild(trackRow);

        // --- Properties Spacer Rows in Track Area ---
        if (isExpanded) {
            for (let i = 0; i < 4; i++) {
                const spacer = document.createElement('div');
                spacer.className = `h-6 border-b border-white/5 w-full pointer-events-none relative z-0 ${idx % 2 === 1 ? 'bg-ae-trackAlt/50' : 'bg-ae-surface/30'}`;
                trackArea.appendChild(spacer);
            }
        }
    });

    // Deselect clip on background click
    trackArea.addEventListener('click', (e) => {
        if (e.target === trackArea || e.target.classList.contains('drop-zone-bg')) {
            state.selectedClip = null;
            updateStatus('Ready');
        }
    });
}

function updatePlayheadPosition(e) {
    const activeComp = getActiveComposition();
    if (!activeComp) return;
    const ruler = document.getElementById('rulerContainer');
    if (!ruler) return;
    const rect = ruler.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left + trackArea.scrollLeft, rect.width * state.zoom));
    const rawPct = (x / (rect.width * state.zoom)) * 100;
    
    state.currentTime = (x / (rect.width * state.zoom)) * activeComp.duration;

    const visiblePct = rawPct * state.zoom;
    if (playhead) playhead.style.left = visiblePct + '%';
    if (playheadTrack) playheadTrack.style.left = rawPct + '%';

    updateTimeDisplay(state.currentTime);
}

function setupPlayheadScrub() {
    const ruler = document.getElementById('rulerContainer');
    if (!ruler) return;

    ruler.addEventListener('mousedown', (e) => {
        isScrubbing = true;
        updatePlayheadPosition(e);
    });

    document.addEventListener('mousemove', (e) => {
        if (isScrubbing) updatePlayheadPosition(e);
    });

    document.addEventListener('mouseup', () => {
        isScrubbing = false;
    });
}

export function togglePlayback() {
    const activeComp = getActiveComposition();
    if (!activeComp) return;
    state.isPlaying = !state.isPlaying;
    if (playBtn) playBtn.textContent = state.isPlaying ? '⏸' : '▶';
    updateStatus(state.isPlaying ? 'Playing...' : 'Paused');

    if (state.isPlaying) {
        playLoop();
    }
}

function playLoop() {
    const activeComp = getActiveComposition();
    if (!state.isPlaying || !activeComp) return;
    state.currentTime += 1 / activeComp.fps;
    if (state.currentTime >= activeComp.duration) {
        state.currentTime = 0;
    }
    const rawPct = (state.currentTime / activeComp.duration) * 100;
    const visiblePct = rawPct * state.zoom;
    
    if (playhead) playhead.style.left = visiblePct + '%';
    if (playheadTrack) playheadTrack.style.left = rawPct + '%';
    
    updateTimeDisplay(state.currentTime);
    requestAnimationFrame(playLoop);
}

export function initTimeline() {
    trackHeaders = document.getElementById('trackHeaders');
    trackArea = document.getElementById('trackArea');
    playhead = document.getElementById('playhead');
    playheadTrack = document.getElementById('playheadTrack');
    playBtn = document.getElementById('playBtn');
    zoomInBtn = document.getElementById('zoomIn');
    zoomOutBtn = document.getElementById('zoomOut');
    zoomBar = document.getElementById('zoomBar');

    if (playBtn) {
        playBtn.addEventListener('click', togglePlayback);
    }

    if (zoomInBtn) {
        zoomInBtn.addEventListener('click', () => {
            state.zoom = Math.min(state.zoom * 1.2, 5);
            if (zoomBar) zoomBar.style.width = (state.zoom / 5 * 100) + '%';
            updateZoomDisplay(state.zoom);
            renderTimeline();
        });
    }

    if (zoomOutBtn) {
        zoomOutBtn.addEventListener('click', () => {
            state.zoom = Math.max(state.zoom / 1.2, 0.2);
            if (zoomBar) zoomBar.style.width = (state.zoom / 5 * 100) + '%';
            updateZoomDisplay(state.zoom);
            renderTimeline();
        });
    }

    setupPlayheadScrub();
}
