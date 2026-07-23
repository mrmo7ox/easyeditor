import { state } from '../state.js';
import { formatTime, getAssetIcon, getAssetColorClass } from '../utils.js';
import { updateStatus } from './StatusBar.js';
import { renderTimeline } from './Timeline.js';
import { renderViewport } from './Viewport.js';

let assetList;
let assetSearch;

export function renderAssets(filter = 'all', search = '') {
    if (!assetList) return;
    assetList.innerHTML = '';

    const filtered = state.assets.filter(a => {
        if (filter !== 'all' && a.type !== filter) return false;
        if (search && !a.name.toLowerCase().includes(search.toLowerCase())) return false;
        return true;
    });

    filtered.forEach(asset => {
        const el = document.createElement('div');
        el.className = `asset-item group flex items-center gap-2 px-2 py-1.5 rounded relative ${state.selectedAsset === asset.id ? 'selected' : ''}`;
        el.dataset.id = asset.id;
        el.draggable = true;

        const meta = asset.type === 'video' || asset.type === 'audio' || asset.type === 'composition'
            ? `${asset.width ? asset.width + '×' + asset.height + ' · ' : ''}${formatTime(asset.duration).slice(0, 8)}`
            : `${asset.width ? asset.width + '×' + asset.height + ' · ' : ''}${asset.format || asset.type.toUpperCase()}`;

        el.innerHTML = `
            <div class="w-8 h-6 ${getAssetColorClass(asset.type)} rounded flex items-center justify-center text-xs shrink-0">${getAssetIcon(asset.type)}</div>
            <div class="flex-1 min-w-0">
                <div class="text-2xs text-ae-text truncate">${asset.name}</div>
                <div class="text-2xs text-ae-muted">${meta}</div>
            </div>
            <button class="delete-btn opacity-0 group-hover:opacity-100 absolute right-2 text-ae-muted hover:text-red-400 text-xs transition-opacity" title="Delete Asset">🗑</button>
        `;

        // Click to select
        el.addEventListener('click', () => {
            state.selectedAsset = asset.id;
            renderAssets(filter, search);
            updateStatus(`Selected: ${asset.name}`);
        });

        // Double click to open if composition
        el.addEventListener('dblclick', () => {
            if (asset.type === 'composition') {
                state.activeCompositionId = asset.id;
                state.currentTime = 0;

                if (!state.openCompositions) state.openCompositions = [];
                if (!state.openCompositions.includes(asset.id)) {
                    state.openCompositions.push(asset.id);
                }

                window.dispatchEvent(new CustomEvent('renderTabs'));
                renderViewport();
                renderTimeline();
                updateStatus(`Opened Composition: ${asset.name}`);
            }
        });

        // Delete button
        el.querySelector('.delete-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            state.assets = state.assets.filter(a => a.id !== asset.id);
            if (state.activeCompositionId === asset.id) {
                state.activeCompositionId = null;
                renderViewport();
                renderTimeline();
            }
            if (state.selectedAsset === asset.id) {
                state.selectedAsset = null;
            }
            // If it was nested in other compositions, it should ideally be removed from their tracks too
            // For simplicity, we just leave missing assets alone and skip rendering them in Timeline.js
            renderAssets(filter, search);
            updateStatus(`Deleted: ${asset.name}`);
        });

        // Drag start
        el.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('application/json', JSON.stringify({ type: 'asset', assetId: asset.id }));
            e.dataTransfer.effectAllowed = 'copy';
            el.classList.add('dragging');
            updateStatus(`Dragging: ${asset.name}`);
        });

        el.addEventListener('dragend', () => {
            el.classList.remove('dragging');
            updateStatus('Ready');
        });

        assetList.appendChild(el);
    });
}

export function initAssetsPanel() {
    assetList = document.getElementById('assetList');
    assetSearch = document.getElementById('assetSearch');

    // Filter Buttons
    document.querySelectorAll('.asset-filter').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.asset-filter').forEach(b => {
                b.classList.remove('active');
                b.style.background = ''; b.style.color = '';
            });
            btn.classList.add('active');
            btn.style.background = '#094771'; btn.style.color = '#fff';
            renderAssets(btn.dataset.filter, assetSearch.value);
        });
    });

    // Set initial filter active style
    const initialFilterBtn = document.querySelector('.asset-filter[data-filter="all"]');
    if (initialFilterBtn) {
        initialFilterBtn.style.background = '#094771';
        initialFilterBtn.style.color = '#fff';
    }

    if (assetSearch) {
        assetSearch.addEventListener('input', (e) => {
            const activeFilter = document.querySelector('.asset-filter.active');
            renderAssets(activeFilter ? activeFilter.dataset.filter : 'all', e.target.value);
        });
    }

    // Context Menu Logic
    const ctxMenu = document.getElementById('assetsContextMenu');
    const ctxImport = document.getElementById('ctxImportAsset');
    const ctxNewComp = document.getElementById('ctxNewComp');

    if (assetList && ctxMenu) {
        assetList.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            ctxMenu.classList.remove('hidden');
            // Adjust position
            let x = e.clientX;
            let y = e.clientY;
            
            // Simple boundary check
            if (x + ctxMenu.offsetWidth > window.innerWidth) x = window.innerWidth - ctxMenu.offsetWidth;
            if (y + ctxMenu.offsetHeight > window.innerHeight) y = window.innerHeight - ctxMenu.offsetHeight;
            
            ctxMenu.style.left = `${x}px`;
            ctxMenu.style.top = `${y}px`;
        });

        // Hide menu when clicking elsewhere
        document.addEventListener('click', () => {
            ctxMenu.classList.add('hidden');
        });

        if (ctxImport) {
            ctxImport.addEventListener('click', () => {
                // We could dispatch an event, or we can just find the global shortcut logic or open the modal directly if we import it.
                // It's cleaner to dispatch since import modal is initialized in app.js
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true }));
                ctxMenu.classList.add('hidden');
            });
        }
        
        if (ctxNewComp) {
            ctxNewComp.addEventListener('click', () => {
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true }));
                ctxMenu.classList.add('hidden');
            });
        }
    }

    renderAssets();
}
