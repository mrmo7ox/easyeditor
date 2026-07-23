import { state, getActiveComposition } from '../state.js';
import { renderViewport } from './Viewport.js';
import { renderTimeline } from './Timeline.js';

let viewportTabsContainer;
let timelineTabsContainer;

export function renderTabs() {
    if (!viewportTabsContainer || !timelineTabsContainer) return;

    // Filter openCompositions to ensure they still exist in assets
    state.openCompositions = state.openCompositions.filter(id => state.assets.find(a => a.id === id));

    // If active composition is not in openCompositions, add it
    if (state.activeCompositionId && !state.openCompositions.includes(state.activeCompositionId)) {
        state.openCompositions.push(state.activeCompositionId);
    }

    if (state.openCompositions.length === 0) {
        viewportTabsContainer.innerHTML = '';
        timelineTabsContainer.innerHTML = '';
        timelineTabsContainer.classList.add('hidden');
        return;
    }

    timelineTabsContainer.classList.remove('hidden');

    let viewportTabsHtml = '';
    let timelineTabsHtml = '';

    state.openCompositions.forEach(id => {
        const comp = state.assets.find(a => a.id === id);
        if (!comp) return;

        const isActive = id === state.activeCompositionId;
        const activeClassVP = isActive ? 'active bg-ae-dark' : 'bg-ae-surface hover:bg-ae-panel';
        const activeClassTL = isActive ? 'text-ae-text bg-ae-dark' : 'text-ae-muted hover:text-ae-text bg-ae-surface hover:bg-ae-panel';
        const indicator = isActive ? '<span class="w-2 h-2 rounded-full bg-ae-blue shrink-0"></span>' : '';

        // Viewport Tab
        viewportTabsHtml += `
            <button class="tab-btn ${activeClassVP} px-3 h-full text-2xs flex items-center gap-1.5 border-r border-ae-border" data-id="${id}">
                ${indicator}
                <span class="truncate max-w-[120px]">Composition: ${comp.name}</span>
                <span class="close-tab text-ae-muted hover:text-red-400 ml-1 px-1 rounded hover:bg-white/10">×</span>
            </button>
        `;

        // Timeline Tab
        timelineTabsHtml += `
            <div class="${activeClassTL} px-3 h-full text-2xs rounded-t flex items-center gap-2 cursor-pointer border-r border-ae-border timeline-tab-btn" data-id="${id}">
                <span class="truncate max-w-[120px]">${comp.name} Timeline</span>
                <span class="close-tab text-ae-muted hover:text-red-400 px-1 rounded hover:bg-white/10">×</span>
            </div>
        `;
    });

    viewportTabsContainer.innerHTML = viewportTabsHtml;
    timelineTabsContainer.innerHTML = timelineTabsHtml;

    // Attach Event Listeners
    const attachListeners = (container, btnClass) => {
        container.querySelectorAll(btnClass).forEach(btn => {
            const id = btn.dataset.id;
            
            // Switch tab
            btn.addEventListener('click', (e) => {
                if (e.target.classList.contains('close-tab')) return;
                state.activeCompositionId = id;
                state.currentTime = 0;
                renderTabs();
                renderViewport();
                renderTimeline();
            });

            // Close tab
            btn.querySelector('.close-tab').addEventListener('click', (e) => {
                e.stopPropagation();
                state.openCompositions = state.openCompositions.filter(cId => cId !== id);
                if (state.activeCompositionId === id) {
                    state.activeCompositionId = state.openCompositions.length > 0 ? state.openCompositions[state.openCompositions.length - 1] : null;
                    state.currentTime = 0;
                }
                renderTabs();
                renderViewport();
                renderTimeline();
            });
        });
    };

    attachListeners(viewportTabsContainer, '.tab-btn');
    attachListeners(timelineTabsContainer, '.timeline-tab-btn');
}

export function initTabs() {
    viewportTabsContainer = document.getElementById('viewportTabs');
    timelineTabsContainer = document.getElementById('timelineTabs');
    renderTabs();
}
