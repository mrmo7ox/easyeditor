import { state, getActiveComposition } from './state.js';
import { initTopMenuBar } from './components/TopMenuBar.js';
import { initToolBar } from './components/ToolBar.js';
import { initAssetsPanel, renderAssets } from './components/AssetsPanel.js';
import { initViewport, renderViewport } from './components/Viewport.js';
import { initTimeline, renderTimeline, togglePlayback } from './components/Timeline.js';
import { initMotionTools } from './components/MotionTools.js';
import { initTextStyler } from './components/TextStyler.js';
import { initImportModal, openImportModal } from './components/ImportModal.js';
import { initStatusBar, updateStatus } from './components/StatusBar.js';
import { initCompositionModal, openCompositionModal } from './components/CompositionModal.js';
import { initTabs, renderTabs } from './components/Tabs.js';

window.addEventListener('renderAssets', () => renderAssets());
window.addEventListener('renderTabs', () => renderTabs());

document.addEventListener('DOMContentLoaded', () => {
    // Initialize component modules
    initStatusBar();
    initTopMenuBar();
    initToolBar();
    initAssetsPanel();
    initViewport();
    initTimeline();
    initMotionTools();
    initTextStyler();
    initImportModal();
    initCompositionModal();
    initTabs();
    
    // Wire up Composition Menu
    const menuItems = document.querySelectorAll('header span');
    menuItems.forEach(item => {
        if (item.textContent.trim() === 'Composition') {
            item.addEventListener('click', openCompositionModal);
            item.classList.add('cursor-pointer');
            item.classList.remove('cursor-default');
        }
    });

    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        // Prevent shortcut triggers when typing inside inputs
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
            return;
        }

        if (e.ctrlKey && e.key.toLowerCase() === 'i') {
            e.preventDefault();
            openImportModal();
        }

        if (e.ctrlKey && e.key.toLowerCase() === 'n') {
            e.preventDefault();
            openCompositionModal();
        }

        if (e.key === ' ') {
            e.preventDefault();
            togglePlayback();
        }

        if (e.key === 'Delete') {
            if (state.selectedClip) {
                const activeComp = getActiveComposition();
                if (activeComp) {
                    activeComp.tracks.forEach(t => {
                        t.clips = t.clips.filter(c => c.id !== state.selectedClip);
                    });
                    state.selectedClip = null;
                    renderTimeline();
                    updateStatus('Clip deleted');
                }
            } else if (state.selectedAsset) {
                const asset = state.assets.find(a => a.id === state.selectedAsset);
                if (asset) {
                    state.assets = state.assets.filter(a => a.id !== state.selectedAsset);
                    if (state.activeCompositionId === state.selectedAsset) {
                        state.activeCompositionId = null;
                        renderViewport();
                        renderTimeline();
                    }
                    state.selectedAsset = null;
                    // Note: Ideally we should import renderAssets in app.js and call it
                    // But we can trigger a custom event or just dispatch if needed.
                    // For now, let's just dispatch an event or we should import it at the top.
                    window.dispatchEvent(new CustomEvent('renderAssets'));
                    updateStatus(`Deleted: ${asset.name}`);
                }
            }
        }
    });

    // Initial render checks
    renderViewport();
    renderTimeline();

    console.log('Motion Studio initialized. Multi-file modular system ready.');
});
