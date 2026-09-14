import { create } from 'zustand'
import { saveProjectToLocal, generateProjectId } from './storage';
import { createAdjustmentLayer } from '../layers/AdjustmentLayer';
import { createNullLayer } from '../layers/NullLayer';
import { createCameraLayer } from '../layers/CameraLayer';
import { createSolidLayer } from '../layers/SolidLayer';
import { createTextLayer } from '../layers/TextLayer';
import { createShapeLayer } from '../layers/ShapeLayer';
import { LAYER_TYPES } from '../layers/LayerTypes';
import { getInterpolatedValue } from '../utils/interpolation';
import { shiftTrackKeyframes } from '../utils/generateSubtitles';

const generateId = () => Math.random().toString(36).slice(2, 6);
const getRandomLightHex = () => {
    const r = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    const g = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    const b = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
};

// Deep clone assets to break reference chains, but keep top-level File objects intact
const cloneAssets = (assets) => assets.map(a => ({
    ...a,
    tracks: a.tracks ? JSON.parse(JSON.stringify(a.tracks)) : []
}));

// Recomputes captionStudioSelectedSegmentIds for a track-selection change: keeps only the
// ids among `trackIds` that are actually caption tracks, and always returns the field
// (even as []) so switching to a non-caption track selection clears any stale value.
const getCaptionSelectionPatch = (state, trackIds) => {
    if (!state.showCaptionStudio) return {};
    const comp = state.getActiveComposition();
    const captionIds = (trackIds || []).filter(id => comp?.tracks?.find(t => t.id === id)?.isCaption);
    return { captionStudioSelectedSegmentIds: captionIds };
};

export const TAB_DEFINITIONS = {
    assets: { id: 'assets', label: 'Project Assets', iconName: 'Folder' },
    effectControls: { id: 'effectControls', label: 'Effect Controls', iconName: 'Sliders' },
    character: { id: 'character', label: 'Character', iconName: 'Type' },
    align: { id: 'align', label: 'Align', iconName: 'AlignCenter' },
    viewport: { id: 'viewport', label: 'Composition', iconName: 'Monitor' },
    effectsBrowser: { id: 'effectsBrowser', label: 'Effects & Presets', iconName: 'Sparkles' },
    timeline: { id: 'timeline', label: 'Timeline', iconName: 'Film' },
    renderQueue: { id: 'renderQueue', label: 'Render Queue', iconName: 'Layers' },
    mediaLibrary: { id: 'mediaLibrary', label: 'Media Library', iconName: 'Film' },
    soundEffects: { id: 'soundEffects', label: 'Sound Effects', iconName: 'Music' },
    gifs: { id: 'gifs', label: 'GIFs', iconName: 'Clapperboard' },
    clips: { id: 'clips', label: 'Video Clips', iconName: 'Video' },
};

export const DEFAULT_WORKSPACE_LAYOUT = {
    slots: {
        leftSlot: { tabs: ['assets'], activeTab: 'assets' },
        leftCenterSlot: { tabs: ['effectControls', 'character'], activeTab: 'effectControls' },
        centerSlot: { tabs: ['viewport'], activeTab: 'viewport' },
        rightSlot: { tabs: ['effectsBrowser', 'align', 'mediaLibrary'], activeTab: 'effectsBrowser' },
        bottomSlot: { tabs: ['timeline'], activeTab: 'timeline' },
    },
    sizes: {
        leftWidth: 220,
        effectControlsWidth: 260,
        rightWidth: 240,
        timelineH: 220,
    },
    tabStyle: {
        preset: 'ae-dark', // 'ae-dark' | 'modern-pill' | 'clean-line'
        density: 'normal', // 'compact' | 'normal' | 'spacious'
        showIcons: true,
        accentColor: '#007acc',
    }
};

const WORKSPACE_STORAGE_KEY = 'easyeditor_workspace_layout_v4';

const loadSavedWorkspaceLayout = () => {
    try {
        const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
        if (!raw) return DEFAULT_WORKSPACE_LAYOUT;
        const parsed = JSON.parse(raw);
        const mergedSlots = { ...DEFAULT_WORKSPACE_LAYOUT.slots, ...(parsed.slots || {}) };

        // A tab introduced in a later app version won't exist in an older saved layout's
        // slots at all (the slot-level merge above just keeps the old tabs list as-is).
        // Append any such missing tab into its default slot so upgrading the app surfaces
        // new tabs without silently discarding the user's existing customizations.
        const placedTabIds = new Set(Object.values(mergedSlots).flatMap(slot => slot?.tabs || []));
        Object.entries(DEFAULT_WORKSPACE_LAYOUT.slots).forEach(([slotKey, defaultSlot]) => {
            defaultSlot.tabs.forEach(tabId => {
                if (placedTabIds.has(tabId)) return;
                const existingSlot = mergedSlots[slotKey] || { tabs: [], activeTab: null };
                mergedSlots[slotKey] = {
                    ...existingSlot,
                    tabs: [...existingSlot.tabs, tabId],
                    activeTab: existingSlot.activeTab || tabId
                };
                placedTabIds.add(tabId);
            });
        });

        return {
            slots: mergedSlots,
            sizes: { ...DEFAULT_WORKSPACE_LAYOUT.sizes, ...(parsed.sizes || {}) },
            tabStyle: { ...DEFAULT_WORKSPACE_LAYOUT.tabStyle, ...(parsed.tabStyle || {}) },
        };
    } catch (e) {
        console.warn("Failed to load saved workspace layout:", e);
        return DEFAULT_WORKSPACE_LAYOUT;
    }
};

const saveWorkspaceLayout = (layout) => {
    try {
        localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(layout));
    } catch (e) {
        console.warn("Failed to save workspace layout:", e);
    }
};

const useStore = create((set, get) => ({
    projectId: null,
    projectName: 'Untitled Project',
    assets: [],
    openCompositions: [],
    activeCompositionId: null,
    editingCompId: null,
    selectedAsset: null,
    selectedClip: null,
    selectedTrack: null,
    selectedTrackIds: [],
    clipboardEffects: null,
    recentEffectIds: [],
    lastSavedAt: null,
    hasUnsavedChanges: false,
    saveError: false,
    rippleTrimEnabled: false,
    renderPresets: [
        { id: 'preset_web_1080p', name: 'Web 1080p (MP4)', format: 'mp4', resScale: 1.0, bitrate: 10000000, qualityPreset: 'standard', exportAlpha: false },
        { id: 'preset_prores_master', name: 'High Quality Master (MOV)', format: 'mov', resScale: 1.0, bitrate: 20000000, qualityPreset: 'high', exportAlpha: false },
        { id: 'preset_transparent_webm', name: 'Transparent WebM', format: 'webm', resScale: 1.0, bitrate: 12000000, qualityPreset: 'standard', exportAlpha: true }
    ],
    trackRowHeight: 40,
    currentTime: 0,
    workArea: [0, 10],
    zoom: 100,
    isPlaying: false,
    drag: null,
    statusMessage: 'Ready',
    showImportModal: false,
    showCompModal: false,
    lastTimeUpdate: 0,
    selectedKeyframes: [],
    contextMenu: null,
    showShortcutsModal: false,
    accentColor: '#007acc',
    whisperModel: 'Xenova/whisper-tiny.en',
    shortcuts: { playPause: 'Space', nextKeyframe: 'KeyK', prevKeyframe: 'KeyJ', easyEase: 'F9', deleteKeyframes: 'Delete', splitLayer: 'KeyC', workAreaStart: 'KeyB', workAreaEnd: 'KeyN', revealPosition: 'KeyP', revealScale: 'KeyS', revealRotation: 'KeyR', revealOpacity: 'KeyT', revealAnimated: 'KeyU' },
    expandedGraphProps: [],
    activeTool: 'selection',
    setActiveTool: (tool) => set({ activeTool: tool }),
    toolMode: 'auto', // 'auto', 'mask', 'shape'
    setToolMode: (mode) => set({ toolMode: mode }),
    showAlpha: false,
    setShowAlpha: (val) => set(state => ({ showAlpha: typeof val === 'function' ? val(state.showAlpha) : val })),
    exportAlpha: false,
    setExportAlpha: (exportAlpha) => set({ exportAlpha }),

    // --- RENDER QUEUE ---
    renderQueue: [],
    startRenderCommand: false,
    stopRenderCommand: false,
    setStartRenderCommand: (val) => set({ startRenderCommand: val }),
    setStopRenderCommand: (val) => set({ stopRenderCommand: val }),
    addToRenderQueue: (item) => set((state) => {
        // Prevent duplicate queueing of the same comp
        if (state.renderQueue.some(q => q.compId === item.compId && q.status !== 'done')) {
            return state;
        }
        const currentWorkArea = item.workArea || [...state.workArea];
        
        let lastSettings = {
            format: 'mp4',
            resScale: 1.0,
            bitrate: 10000000,
            qualityPreset: 'high',
            exportAlpha: false,
            fps: 30
        };
        try {
            const saved = localStorage.getItem('easyeditor_last_export_settings');
            if (saved) lastSettings = { ...lastSettings, ...JSON.parse(saved) };
        } catch (e) {
            console.warn("Failed to parse last export settings:", e);
        }

        const newItem = {
            id: 'rq_' + Date.now() + Math.random().toString(36).slice(2, 5),
            status: 'queued',
            progress: 0,
            ...lastSettings,
            ...item,
            workArea: currentWorkArea
        };
        if (!newItem.qualityPreset) {
            newItem.qualityPreset = newItem.highQuality ? 'high' : 'standard';
        }
        newItem.highQuality = newItem.qualityPreset === 'high';

        return { 
            renderQueue: [...state.renderQueue, newItem] 
        };
    }),
    removeFromRenderQueue: (id) => set((state) => ({
        renderQueue: state.renderQueue.filter(i => i.id !== id)
    })),
    updateRenderQueueItem: (id, updates) => set((state) => {
        try {
            const saved = localStorage.getItem('easyeditor_last_export_settings');
            const current = saved ? JSON.parse(saved) : {};
            localStorage.setItem('easyeditor_last_export_settings', JSON.stringify({ ...current, ...updates }));
        } catch (e) {
            console.warn("Failed to update last export settings:", e);
        }

        return {
            renderQueue: state.renderQueue.map(i => {
                if (i.id !== id) return i;
                const next = { ...i, ...updates };
                if (updates.qualityPreset) {
                    next.highQuality = updates.qualityPreset === 'high';
                }
                return next;
            })
        };
    }),
    clearRenderQueue: () => set({ renderQueue: [] }),
    openRenderQueue: () => {
        const state = get();
        // Check if renderQueue is in any slot
        let foundSlot = null;
        for (const [slotKey, slotData] of Object.entries(state.workspaceLayout.slots)) {
            if (slotData.tabs.includes('renderQueue')) {
                foundSlot = slotKey;
                break;
            }
        }
        
        if (foundSlot) {
            state.setActiveTabInSlot(foundSlot, 'renderQueue');
        } else {
            // Force it into bottomSlot
            state.moveTabToSlot('renderQueue', 'bottomSlot');
            state.setActiveTabInSlot('bottomSlot', 'renderQueue');
        }
    },

    collapsedGroups: {},
    toggleTrackGroup: (trackId, groupName, defaultOpen = false) => set((state) => {
        const key = `${trackId}-${groupName}`;
        const currentOpen = state.collapsedGroups[key] !== undefined ? state.collapsedGroups[key] : defaultOpen;
        return {
            collapsedGroups: {
                ...state.collapsedGroups,
                [key]: !currentOpen
            }
        };
    }),

    // --- CUSTOM TOAST & CONFIRM DIALOGS ---
    toastNotifications: [],
    confirmDialog: null,

    addToast: (message, type = 'info', title = null, duration = 4000) => {
        const id = 'toast_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
        set((state) => ({
            toastNotifications: [...state.toastNotifications, { id, message, type, title, duration }]
        }));

        if (duration > 0) {
            setTimeout(() => {
                get().removeToast(id);
            }, duration);
        }
    },

    removeToast: (id) => set((state) => ({
        toastNotifications: state.toastNotifications.filter(t => t.id !== id)
    })),

    showConfirm: ({ title, message, confirmText, cancelText, variant = 'danger', onConfirm }) => set({
        confirmDialog: { title, message, confirmText, cancelText, variant, onConfirm }
    }),

    closeConfirmDialog: () => set({ confirmDialog: null }),

    // --- WORKSPACE LAYOUT & TAB STYLING ---
    workspaceLayout: loadSavedWorkspaceLayout(),
    showTabCustomizerModal: false,
    setShowTabCustomizerModal: (show) => set({ showTabCustomizerModal: show }),

    setActiveTabInSlot: (slotKey, tabId) => set((state) => {
        const currentSlot = state.workspaceLayout.slots[slotKey] || { tabs: [], activeTab: null };
        const newSlots = {
            ...state.workspaceLayout.slots,
            [slotKey]: {
                ...currentSlot,
                activeTab: tabId
            }
        };
        const newLayout = { ...state.workspaceLayout, slots: newSlots };
        saveWorkspaceLayout(newLayout);
        return { workspaceLayout: newLayout };
    }),

    focusTab: (tabId) => {
        const slots = get().workspaceLayout?.slots || {};
        Object.keys(slots).forEach(slotKey => {
            if (slots[slotKey]?.tabs?.includes(tabId)) {
                get().setActiveTabInSlot(slotKey, tabId);
            }
        });
    },

    moveTabToSlot: (tabId, targetSlotKey, targetIndex = null) => set((state) => {
        const currentSlots = { ...state.workspaceLayout.slots };
        let sourceSlotKey = null;

        Object.keys(currentSlots).forEach(key => {
            if (currentSlots[key]?.tabs?.includes(tabId)) {
                sourceSlotKey = key;
            }
        });

        const updatedSlots = {};
        Object.keys(currentSlots).forEach(key => {
            updatedSlots[key] = {
                tabs: [...(currentSlots[key]?.tabs || [])],
                activeTab: currentSlots[key]?.activeTab
            };
        });

        if (sourceSlotKey) {
            updatedSlots[sourceSlotKey].tabs = updatedSlots[sourceSlotKey].tabs.filter(t => t !== tabId);
            if (updatedSlots[sourceSlotKey].activeTab === tabId) {
                updatedSlots[sourceSlotKey].activeTab = updatedSlots[sourceSlotKey].tabs[0] || null;
            }
        }

        if (!updatedSlots[targetSlotKey]) {
            updatedSlots[targetSlotKey] = { tabs: [], activeTab: null };
        }

        const targetTabs = updatedSlots[targetSlotKey].tabs;
        if (targetIndex !== null && targetIndex >= 0 && targetIndex <= targetTabs.length) {
            targetTabs.splice(targetIndex, 0, tabId);
        } else {
            targetTabs.push(tabId);
        }
        updatedSlots[targetSlotKey].activeTab = tabId;

        const newLayout = { ...state.workspaceLayout, slots: updatedSlots };
        saveWorkspaceLayout(newLayout);
        return { workspaceLayout: newLayout };
    }),

    setWorkspaceSlotSize: (sizeKey, val) => set((state) => {
        const newSizes = { ...state.workspaceLayout.sizes, [sizeKey]: val };
        const newLayout = { ...state.workspaceLayout, sizes: newSizes };
        saveWorkspaceLayout(newLayout);
        return { workspaceLayout: newLayout };
    }),

    updateTabStyleSettings: (stylePartial) => set((state) => {
        const newTabStyle = { ...state.workspaceLayout.tabStyle, ...stylePartial };
        const newLayout = { ...state.workspaceLayout, tabStyle: newTabStyle };
        saveWorkspaceLayout(newLayout);
        return { workspaceLayout: newLayout };
    }),

    resetWorkspaceLayout: () => set(() => {
        saveWorkspaceLayout(DEFAULT_WORKSPACE_LAYOUT);
        return { workspaceLayout: DEFAULT_WORKSPACE_LAYOUT };
    }),

    // --- UNDO / REDO HISTORY ---
    past: [],
    future: [],

    commitHistory: (label = 'Edit') => {
        const state = get();
        const entry = {
            snapshot: cloneAssets(state.assets),
            label: typeof label === 'string' ? label : 'Edit',
            timestamp: Date.now()
        };
        set({
            past: [...state.past.slice(-50), entry],
            future: [],
            hasUnsavedChanges: true
        });
    },

    undo: () => set(state => {
        if (state.past.length === 0) return state;
        const newPast = [...state.past];
        const previousEntry = newPast.pop();
        const previousAssets = previousEntry.snapshot || previousEntry;
        const currentEntry = {
            snapshot: cloneAssets(state.assets),
            label: typeof previousEntry === 'object' && previousEntry.label ? previousEntry.label : 'Edit',
            timestamp: Date.now()
        };
        return { past: newPast, future: [currentEntry, ...state.future], assets: previousAssets, hasUnsavedChanges: true };
    }),

    redo: () => set(state => {
        if (state.future.length === 0) return state;
        const newFuture = [...state.future];
        const nextEntry = newFuture.shift();
        const nextAssets = nextEntry.snapshot || nextEntry;
        const currentEntry = {
            snapshot: cloneAssets(state.assets),
            label: typeof nextEntry === 'object' && nextEntry.label ? nextEntry.label : 'Edit',
            timestamp: Date.now()
        };
        return { past: [...state.past, currentEntry], future: newFuture, assets: nextAssets, hasUnsavedChanges: true };
    }),

    jumpToHistoryIndex: (targetIndex) => {
        const state = get();
        const pastLen = state.past.length;
        if (targetIndex < 0 || targetIndex >= pastLen) return;
        const stepsToUndo = pastLen - targetIndex;
        for (let i = 0; i < stepsToUndo; i++) {
            get().undo();
        }
    },
    // ---------------------------

    setStatusMessage: (msg) => set({ statusMessage: msg }),
    setAssets: (assets) => set({ assets }),
    addAsset: (asset) => { get().commitHistory('Add Asset'); set((state) => ({ assets: [...state.assets, asset] })) },

    /** Adds an existing asset to the active composition as a new track at the current playhead. */
    addAssetToTimelineAtPlayhead: (assetId) => {
        const { assets, getActiveComposition, updateActiveComposition, currentTime, commitHistory } = get();
        const comp = getActiveComposition();
        const asset = assets.find(a => a.id === assetId);
        if (!comp || !asset) return;

        commitHistory('Add Clip');

        let dur = asset.duration || 5;
        if (asset.type === 'composition' && asset.workArea) dur = asset.workArea[1] - asset.workArea[0];
        else if (asset.type === 'image') dur = 5;

        const isAudio = asset.type === 'audio';
        const newTrack = {
            id: 't' + Date.now() + Math.random().toString(36).slice(2, 5),
            name: asset.name, type: asset.type,
            color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'),
            visible: true, locked: false, expanded: false,
            motionBlur: false, blendMode: 'source-over', parentId: null,
            masks: [],
            transform: isAudio ? {
                volume: { value: 100, keyframes: [] }
            } : {
                position: { value: [comp.width / 2 || 960, comp.height / 2 || 540], keyframes: [] },
                scale: { value: [100, 100], keyframes: [] }, rotation: { value: 0, keyframes: [] }, opacity: { value: 100, keyframes: [] }
            },
            clips: [{ id: 'c' + Date.now() + Math.random().toString(36).slice(2, 5), assetId: asset.id, start: Math.max(0, currentTime), duration: Math.max(0.1, dur) }]
        };
        updateActiveComposition(c => ({ ...c, tracks: [newTrack, ...(c.tracks || [])] }));
        get().setStatusMessage(`Added to timeline: ${asset.name}`);
    },

    updateAsset: (id, updates) => {
        get().commitHistory('Update Asset');
        set(state => ({ assets: state.assets.map(a => a.id === id ? { ...a, ...updates } : a) }));
    },

    deleteAsset: (id) => {
        get().commitHistory('Delete Asset');
        set((state) => {
            const asset = state.assets.find(a => a.id === id);
            if (asset && asset.url && asset.url.startsWith('blob:')) {
                try { URL.revokeObjectURL(asset.url); } catch (e) {
                    console.warn("Failed to revoke object URL:", e);
                }
            }
            return {
                assets: state.assets.filter(a => a.id !== id),
                activeCompositionId: state.activeCompositionId === id ? null : state.activeCompositionId,
                selectedAsset: state.selectedAsset === id ? null : state.selectedAsset,
                openCompositions: state.openCompositions.filter(c => c !== id)
            };
        })
    },

    setEditingCompId: (id) => set({ editingCompId: id, showCompModal: !!id }),
    setSelectedKeyframes: (kfs) => set({ selectedKeyframes: kfs }),
    setShowGraphEditor: (show) => set({ showGraphEditor: show }),
    setActiveCompositionId: (id) => set((state) => ({
        activeCompositionId: id,
        openCompositions: state.openCompositions.includes(id) ? state.openCompositions : [...state.openCompositions, id]
    })),
    closeComposition: (id) => set((state) => {
        const newOpen = state.openCompositions.filter(c => c !== id);
        return {
            openCompositions: newOpen,
            activeCompositionId: state.activeCompositionId === id
                ? (newOpen.length > 0 ? newOpen[newOpen.length - 1] : null)
                : state.activeCompositionId
        }
    }),
    setSelectedAsset: (id) => set({ selectedAsset: id }),
    setSelectedClip: (clipInfo) => set((state) => {
        let extra = {};
        if (state.showCaptionStudio) {
            const comp = state.getActiveComposition();
            const track = clipInfo?.trackId ? comp?.tracks?.find(t => t.id === clipInfo.trackId) : null;
            extra = track?.isCaption
                ? {
                    captionStudioSelectedSegmentIds: [track.id],
                    selectedTrackIds: [track.id],
                    selectedTrack: track.id
                }
                : { captionStudioSelectedSegmentIds: [] };
        }
        return { selectedClip: clipInfo, ...extra };
    }),
    setSelectedTrack: (id) => set((state) => {
        const ids = id ? [id] : [];
        return {
            selectedTrack: id,
            selectedTrackIds: ids,
            ...getCaptionSelectionPatch(state, ids)
        };
    }),
    selectTrackOnly: (id) => set((state) => {
        const ids = id ? [id] : [];
        return {
            selectedTrack: id,
            selectedTrackIds: ids,
            selectedClip: null,
            selectedKeyframes: [],
            ...getCaptionSelectionPatch(state, ids)
        };
    }),
    setSelectedTrackIds: (ids) => set((state) => {
        const validIds = ids || [];
        return {
            selectedTrackIds: validIds,
            selectedTrack: validIds.length > 0 ? validIds[validIds.length - 1] : null,
            selectedClip: null,
            selectedKeyframes: [],
            ...getCaptionSelectionPatch(state, validIds)
        };
    }),
    toggleTrackSelection: (trackId, additive = false) => set((state) => {
        if (!trackId) {
            return {
                selectedTrack: null,
                selectedTrackIds: [],
                selectedClip: null,
                selectedKeyframes: [],
                ...getCaptionSelectionPatch(state, [])
            };
        }
        let newIds;
        if (!additive) {
            newIds = [trackId];
        } else {
            const currentIds = state.selectedTrackIds || [];
            const exists = currentIds.includes(trackId);
            newIds = exists ? currentIds.filter(id => id !== trackId) : [...currentIds, trackId];
        }
        const newSelectedTrack = newIds.length > 0 ? newIds[newIds.length - 1] : null;
        return {
            selectedTrackIds: newIds,
            selectedTrack: newSelectedTrack,
            selectedClip: null,
            selectedKeyframes: [],
            ...getCaptionSelectionPatch(state, newIds)
        };
    }),
    selectTrackRange: (trackId) => set((state) => {
        if (!trackId) return state;
        const comp = state.getActiveComposition();
        if (!comp || !comp.tracks || comp.tracks.length === 0) return state;

        const tracks = comp.tracks;
        const clickedIdx = tracks.findIndex(t => t.id === trackId);
        if (clickedIdx === -1) return state;

        const refTrackId = state.selectedTrack || (state.selectedTrackIds && state.selectedTrackIds.length > 0 ? state.selectedTrackIds[state.selectedTrackIds.length - 1] : null);
        const refIdx = refTrackId ? tracks.findIndex(t => t.id === refTrackId) : -1;

        const startIdx = refIdx !== -1 ? Math.min(refIdx, clickedIdx) : clickedIdx;
        const endIdx = refIdx !== -1 ? Math.max(refIdx, clickedIdx) : clickedIdx;

        const rangeIds = tracks.slice(startIdx, endIdx + 1).map(t => t.id);

        return {
            selectedTrackIds: rangeIds,
            selectedTrack: trackId,
            selectedClip: null,
            selectedKeyframes: [],
            ...getCaptionSelectionPatch(state, rangeIds)
        };
    }),
    precomposeTracks: (trackIds, name) => {
        const state = get();
        const comp = state.assets?.find(a => a.id === state.activeCompositionId);
        if (!comp || !comp.tracks || comp.tracks.length === 0) return;

        const idsToPrecomp = Array.isArray(trackIds) ? trackIds : [trackIds];
        const targetTracks = comp.tracks.filter(t => idsToPrecomp.includes(t.id));
        if (targetTracks.length === 0) return;

        let minStart = Infinity;
        let maxEnd = -Infinity;
        targetTracks.forEach(t => {
            (t.clips || []).forEach(c => {
                if (c.start < minStart) minStart = c.start;
                if (c.start + c.duration > maxEnd) maxEnd = c.start + c.duration;
            });
        });
        if (minStart === Infinity) minStart = 0;
        if (maxEnd === -Infinity) maxEnd = Math.min(10, comp.duration || 10);
        const clipDuration = Math.max(0.1, maxEnd - minStart);

        const compName = name || 'Precomp 1';
        const newCompId = 'comp_' + Date.now();
        const clonedTracks = JSON.parse(JSON.stringify(targetTracks));

        if (minStart > 0) {
            clonedTracks.forEach(clonedTrack => {
                (clonedTrack.clips || []).forEach(c => {
                    c.start = Math.max(0, c.start - minStart);
                });
                shiftTrackKeyframes(clonedTrack, -minStart);
            });
        }

        // Clear parentId for any cloned track whose parent wasn't precomposed
        clonedTracks.forEach(ct => {
            if (ct.parentId && !idsToPrecomp.includes(ct.parentId)) {
                ct.parentId = null;
            }
        });

        const newCompAsset = {
            id: newCompId,
            type: 'composition',
            name: compName,
            width: comp.width || 1920,
            height: comp.height || 1080,
            fps: comp.fps || 30,
            duration: clipDuration,
            bgColor: comp.bgColor || '#000000',
            shutterAngle: comp.shutterAngle ?? 180,
            shutterSamples: comp.shutterSamples ?? 8,
            motionBlurEnabled: comp.motionBlurEnabled ?? false,
            workArea: [0, clipDuration],
            tracks: clonedTracks
        };

        const newTrackId = 't' + Date.now();
        const precompTrack = {
            id: newTrackId,
            name: compName,
            type: 'composition',
            color: '#a855f7',
            visible: true,
            locked: false,
            expanded: false,
            motionBlur: false,
            blendMode: 'source-over',
            masks: [],
            transform: {
                position: { value: [(comp.width || 1920) / 2, (comp.height || 1080) / 2], keyframes: [] },
                scale: { value: [100, 100], keyframes: [] },
                rotation: { value: 0, keyframes: [] },
                opacity: { value: 100, keyframes: [] }
            },
            clips: [{
                id: 'c' + Date.now(),
                assetId: newCompId,
                start: minStart,
                duration: clipDuration
            }]
        };

        get().commitHistory('Precompose Layers');

        set((s) => {
            const currentComp = s.assets.find(a => a.id === s.activeCompositionId);
            if (!currentComp) return s;

            const firstIdx = currentComp.tracks.findIndex(t => idsToPrecomp.includes(t.id));
            
            let reparentedCount = 0;
            const remainingTracks = currentComp.tracks.filter(t => !idsToPrecomp.includes(t.id)).map(t => {
                if (t.parentId && idsToPrecomp.includes(t.parentId)) {
                    reparentedCount++;
                    return { ...t, parentId: newTrackId };
                }
                return t;
            });

            const insertIdx = firstIdx !== -1 ? Math.min(firstIdx, remainingTracks.length) : 0;

            const updatedTracks = [...remainingTracks];
            updatedTracks.splice(insertIdx, 0, precompTrack);

            if (reparentedCount > 0) {
                get().addToast?.(`Reparented ${reparentedCount} layer(s) to "${compName}"`, 'info', 'Parenting Updated');
            }

            const updatedAssets = s.assets.map(a => a.id === s.activeCompositionId ? { ...a, tracks: updatedTracks } : a);

            return {
                assets: [...updatedAssets, newCompAsset],
                selectedTrack: newTrackId,
                selectedTrackIds: [newTrackId],
                selectedClip: null,
                selectedKeyframes: []
            };
        });
    },
    selectAllTracks: () => {
        const comp = get().getActiveComposition();
        if (!comp || !comp.tracks || comp.tracks.length === 0) return;
        const allIds = comp.tracks.map(t => t.id);
        set({ selectedTrackIds: allIds, selectedTrack: allIds[allIds.length - 1], selectedClip: null, selectedKeyframes: [] });
    },
    setCurrentTime: (time) => set((state) => {
        const comp = state.assets.find(a => a.id === state.activeCompositionId);
        const maxDur = comp?.duration ?? Infinity;
        const clamped = Math.max(0, Math.min(maxDur, time));
        return { currentTime: clamped };
    }),
    setZoom: (zoom) => set({ zoom }),
    setTrackRowHeight: (height) => set({ trackRowHeight: height }),
    addMarker: (time, label = '') => {
        const { updateActiveComposition, getActiveComposition } = get();
        const comp = getActiveComposition();
        if (!comp) return;
        get().commitHistory('Add Marker');
        const existing = comp.markers || [];
        const newMarker = {
            id: 'm' + Date.now() + Math.floor(Math.random() * 1000),
            time: Math.max(0, time),
            label: label || `Marker ${existing.length + 1}`
        };
        updateActiveComposition(c => ({
            ...c,
            markers: [...(c.markers || []), newMarker].sort((a, b) => a.time - b.time)
        }));
    },
    markAsSaved: () => set({ hasUnsavedChanges: false, lastSavedAt: Date.now() }),
    removeMarker: (markerId) => {
        get().commitHistory('Remove Marker');
        const { updateActiveComposition } = get();
        updateActiveComposition(comp => ({
            ...comp,
            markers: (comp.markers || []).filter(m => m.id !== markerId)
        }));
    },
    copyTrackEffects: (trackId) => {
        const activeComp = get().getActiveComposition();
        if (!activeComp) return;
        const targetId = trackId || get().selectedTrack;
        const track = activeComp.tracks?.find(t => t.id === targetId);
        if (!track || !track.effects || track.effects.length === 0) {
            get().setStatusMessage('No effects to copy');
            return;
        }

        const clonedEffects = JSON.parse(JSON.stringify(track.effects));
        const effectTransformProps = {};

        const instanceIdSet = new Set(clonedEffects.map(e => e.instanceId));
        if (track.transform) {
            Object.keys(track.transform).forEach(key => {
                if (key.startsWith('effect_')) {
                    const parts = key.split('_');
                    const instId = parts[1];
                    if (instanceIdSet.has(instId)) {
                        effectTransformProps[key] = JSON.parse(JSON.stringify(track.transform[key]));
                    }
                }
            });
        }

        set({
            clipboardEffects: {
                effects: clonedEffects,
                effectTransformProps
            }
        });
        get().setStatusMessage(`Copied ${clonedEffects.length} effect(s)`);
    },
    pasteTrackEffects: (targetTrackId) => {
        const clipboard = get().clipboardEffects;
        if (!clipboard || !clipboard.effects || clipboard.effects.length === 0) {
            get().setStatusMessage('No effects in clipboard to paste');
            return;
        }

        const selectedTrackIds = get().selectedTrackIds || [];
        const targetIds = (targetTrackId && selectedTrackIds.includes(targetTrackId) && selectedTrackIds.length > 1)
            ? selectedTrackIds
            : [targetTrackId || get().selectedTrack].filter(Boolean);

        if (targetIds.length === 0) return;
        get().commitHistory('Paste Effects');

        get().updateActiveComposition(comp => {
            const updatedTracks = comp.tracks.map(t => {
                if (!targetIds.includes(t.id)) return t;

                const instanceIdMap = new Map();
                const pastedEffects = clipboard.effects.map(eff => {
                    const newInstanceId = 'eff_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
                    instanceIdMap.set(eff.instanceId, newInstanceId);
                    return {
                        ...JSON.parse(JSON.stringify(eff)),
                        instanceId: newInstanceId
                    };
                });

                const newTransformProps = {};
                Object.entries(clipboard.effectTransformProps || {}).forEach(([oldKey, val]) => {
                    const parts = oldKey.split('_');
                    const oldInstanceId = parts[1];
                    const paramName = parts.slice(2).join('_');
                    const newInstanceId = instanceIdMap.get(oldInstanceId);
                    if (newInstanceId) {
                        const newKey = `effect_${newInstanceId}_${paramName}`;
                        newTransformProps[newKey] = JSON.parse(JSON.stringify(val));
                    }
                });

                return {
                    ...t,
                    effects: [...(t.effects || []), ...pastedEffects],
                    transform: {
                        ...(t.transform || {}),
                        ...newTransformProps
                    }
                };
            });

            return { ...comp, tracks: updatedTracks };
        });

        get().setStatusMessage(`Pasted ${clipboard.effects.length} effect(s)`);
    },
    setIsPlaying: (isPlaying) => set({ isPlaying, lastTimeUpdate: performance.now() }),
    tickTime: (rafTimestamp) => set((state) => {
        if (!state.isPlaying) return state;
        const now = rafTimestamp ?? performance.now();
        const delta = (now - state.lastTimeUpdate) / 1000;
        let newTime = state.currentTime + delta;

        const activeComp = get().getActiveComposition();
        const workEnd = state.workArea[1];
        const workStart = state.workArea[0];

        if (!state.isExporting) {
            if (newTime >= workEnd) { newTime = workStart; }
            if (activeComp && newTime >= activeComp.duration) { newTime = workStart; }
        } else {
            // During export, allow time to advance up to max comp duration or work area
            const exportEnd = Math.max(workEnd, activeComp?.duration || 0);
            if (newTime > exportEnd) newTime = exportEnd;
        }

        return { currentTime: newTime, lastTimeUpdate: now };
    }),
    setDrag: (drag) => set({ drag }),
    setContextMenu: (menu) => set({ contextMenu: menu }),
    setShowImportModal: (show) => set({ showImportModal: show }),
    setWorkArea: (start, end) => set({ workArea: [start, end] }),
    setWorkAreaStart: () => set(state => {
        const time = state.currentTime;
        const end = Math.max(time + 0.1, state.workArea[1]);
        return { workArea: [time, end] };
    }),
    setWorkAreaEnd: () => set(state => {
        const time = state.currentTime;
        const start = Math.min(time - 0.1, state.workArea[0]);
        return { workArea: [Math.max(0, start), time] };
    }),
    
    // Export state
    isExporting: false,
    exportProgress: 0,
    setIsExporting: (isExporting) => set({ isExporting }),
    setExportProgress: (progress) => set({ exportProgress: progress }),

    setShowCompModal: (show) => set(() => {
        if (!show) return { showCompModal: false, editingCompId: null };
        return { showCompModal: true };
    }),

    setShowShortcutsModal: (show) => set({ showShortcutsModal: show }),

    // --- CAPTION STUDIO ---
    showCaptionStudio: false,
    captionStudioSourceTrackId: null,     // audio/video track being transcribed
    captionStudioActiveTab: 'generate',   // 'generate' | 'segments' | 'animate' | 'style' | 'position'
    captionStudioSelectedSegmentIds: [],  // subset of caption track ids being edited
    captionStudioLastGroupId: null,       // captionGroupId of most recently generated batch

    openCaptionStudio: (trackId) => set({
        showCaptionStudio: true,
        captionStudioSourceTrackId: trackId || null,
        captionStudioActiveTab: 'generate',
        captionStudioSelectedSegmentIds: [],
    }),

    closeCaptionStudio: () => set({ showCaptionStudio: false }),

    setCaptionStudioTab: (tab) => set({ captionStudioActiveTab: tab }),

    setCaptionStudioSelection: (trackIds) => set({
        captionStudioSelectedSegmentIds: trackIds,
        selectedTrackIds: trackIds,
        selectedTrack: trackIds[trackIds.length - 1] || null,
        selectedClip: null,
    }),

    toggleCaptionStudioSegment: (trackId) => set((state) => {
        const exists = state.captionStudioSelectedSegmentIds.includes(trackId);
        const next = exists
            ? state.captionStudioSelectedSegmentIds.filter(id => id !== trackId)
            : [...state.captionStudioSelectedSegmentIds, trackId];
        return {
            captionStudioSelectedSegmentIds: next,
            selectedTrackIds: next,
            selectedTrack: next[next.length - 1] || null,
            selectedClip: null,
        };
    }),

    // Deprecated: superseded by Caption Studio (captionStudio* fields). Retained temporarily for safe rollback.
    showSubtitlesModal: false,
    subtitlesSourceTrackId: null,
    setShowSubtitlesModal: (show) => set({ showSubtitlesModal: show }),
    setSubtitlesSourceTrackId: (id) => set({ subtitlesSourceTrackId: id }),
    openSubtitlesModal: (trackId) => set({ showSubtitlesModal: true, subtitlesSourceTrackId: trackId }),
    showPrecomposeModal: false,
    precomposeTrackIds: [],
    setShowPrecomposeModal: (show) => set({ showPrecomposeModal: show }),
    openPrecomposeModal: (trackIds) => set({ showPrecomposeModal: true, precomposeTrackIds: Array.isArray(trackIds) ? trackIds : [trackIds] }),
    setAccentColor: (color) => set({ accentColor: color }),
    setWhisperModel: (model) => set({ whisperModel: model }),
    updateShortcut: (action, code) => set(state => ({ shortcuts: { ...state.shortcuts, [action]: code } })),

    /** Add a special synthetic layer (adjustment, null, camera) to the active composition */
    addSpecialLayer: (layerType, options = {}) => {
        const { getActiveComposition, updateActiveComposition, commitHistory } = get();
        const comp = getActiveComposition();
        if (!comp) return;
        commitHistory(`Add ${layerType} Layer`);
        let track;
        if (layerType === LAYER_TYPES.ADJUSTMENT) track = createAdjustmentLayer(comp);
        else if (layerType === LAYER_TYPES.NULL) track = createNullLayer(comp);
        else if (layerType === LAYER_TYPES.CAMERA) track = createCameraLayer(comp);
        else if (layerType === LAYER_TYPES.SOLID) {
            track = createSolidLayer(comp, options.name || 'Solid', options.color || '#ffffff', options.width || comp.width, options.height || comp.height);
        }
        else if (layerType === LAYER_TYPES.TEXT) {
            track = createTextLayer(comp, options.text !== undefined ? options.text : 'New Text', options);
            if (options.x !== undefined && options.y !== undefined) {
                track.transform.position.value = [options.x, options.y];
            }
        }
        else if (layerType === LAYER_TYPES.SHAPE) {
            track = createShapeLayer(comp, options.name, options.paths, options.fill, options.stroke, options.strokeWidth);
        }
        else return;
        updateActiveComposition(c => ({ ...c, tracks: [track, ...(c.tracks || [])] }));
        get().setSelectedTrack(track.id);
        if (track.clips && track.clips.length > 0) {
            get().setSelectedClip({ trackId: track.id, clipId: track.clips[0].id });
        }
        return track.id;
    },
    
    saveRenderPreset: (name, settings) => {
        const newPreset = {
            id: 'preset_' + Date.now(),
            name: name || 'Custom Preset',
            format: settings.format || 'mp4',
            resScale: settings.resScale || 1.0,
            bitrate: settings.bitrate || 10000000,
            qualityPreset: settings.qualityPreset || 'standard',
            exportAlpha: !!settings.exportAlpha
        };
        set(state => ({
            renderPresets: [...(state.renderPresets || []), newPreset]
        }));
        get().addToast(`Saved render preset "${newPreset.name}"`, 'success', 'Render Preset');
    },

    deleteRenderPreset: (presetId) => {
        set(state => ({
            renderPresets: (state.renderPresets || []).filter(p => p.id !== presetId)
        }));
        get().addToast('Render preset deleted', 'info', 'Render Preset');
    },

    removeGapsOnTrack: (trackId) => {
        const state = get();
        const activeComp = state.getActiveComposition();
        if (!activeComp) return;

        const targetTrack = activeComp.tracks?.find(t => t.id === trackId);
        if (!targetTrack || targetTrack.locked || !targetTrack.clips || targetTrack.clips.length <= 1) return;

        state.commitHistory('Remove Track Gaps');

        state.updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id !== trackId || t.locked || !t.clips || t.clips.length === 0) return t;

                const sortedClips = [...t.clips].sort((a, b) => a.start - b.start);
                let currentPos = sortedClips[0].start;

                const newClips = sortedClips.map((c, i) => {
                    if (i === 0) {
                        currentPos = c.start + c.duration;
                        return c;
                    }
                    const newStart = Math.min(c.start, currentPos);
                    const updatedClip = { ...c, start: newStart };
                    currentPos = newStart + c.duration;
                    return updatedClip;
                });

                return { ...t, clips: newClips };
            })
        }));

        get().setStatusMessage('Removed track gaps');
    },

    removeAllGaps: () => {
        const state = get();
        const activeComp = state.getActiveComposition();
        if (!activeComp) return;

        state.commitHistory('Remove All Gaps');

        state.updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.locked || !t.clips || t.clips.length <= 1) return t;

                const sortedClips = [...t.clips].sort((a, b) => a.start - b.start);
                let currentPos = sortedClips[0].start;

                const newClips = sortedClips.map((c, i) => {
                    if (i === 0) {
                        currentPos = c.start + c.duration;
                        return c;
                    }
                    const newStart = Math.min(c.start, currentPos);
                    const updatedClip = { ...c, start: newStart };
                    currentPos = newStart + c.duration;
                    return updatedClip;
                });

                return { ...t, clips: newClips };
            })
        }));

        get().setStatusMessage('Removed all composition gaps');
    },

    toggleRippleTrim: () => set(state => ({ rippleTrimEnabled: !state.rippleTrimEnabled })),

    rippleDeleteClip: (trackId, clipId) => {
        const state = get();
        const activeComp = state.getActiveComposition();
        if (!activeComp) return;

        const targetTrack = activeComp.tracks?.find(t => t.id === trackId);
        if (!targetTrack) return;

        const targetClip = targetTrack.clips?.find(c => c.id === clipId);
        if (!targetClip) return;

        state.commitHistory('Ripple Delete');

        const deletedEnd = targetClip.start + targetClip.duration;
        const shiftAmount = targetClip.duration;

        state.updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id !== trackId) return t;

                const remainingClips = t.clips
                    .filter(c => c.id !== clipId)
                    .map(c => {
                        if (c.start >= deletedEnd - 0.001) {
                            return { ...c, start: Math.max(0, c.start - shiftAmount) };
                        }
                        return c;
                    });

                return { ...t, clips: remainingClips };
            })
        }));

        set({ selectedClip: null });
        get().setStatusMessage('Ripple deleted clip');
    },
    
    replaceClipAsset: (trackId, clipId, newAssetId) => {
        const state = get();
        const activeComp = state.getActiveComposition();
        if (!activeComp) return;

        const newAsset = state.assets.find(a => a.id === newAssetId);
        if (!newAsset) return;

        state.commitHistory('Replace Clip Asset');

        let isClamped = false;

        state.updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id !== trackId) return t;
                return {
                    ...t,
                    clips: t.clips.map(c => {
                        if (c.id !== clipId) return c;
                        let updatedDuration = c.duration;
                        if (newAsset.duration && newAsset.duration > 0 && c.duration > newAsset.duration) {
                            updatedDuration = newAsset.duration;
                            isClamped = true;
                        }
                        return {
                            ...c,
                            assetId: newAssetId,
                            duration: updatedDuration
                        };
                    })
                };
            })
        }));

        if (isClamped) {
            get().addToast('Clip duration clamped to fit replacement asset length.', 'warning', 'Asset Replaced');
        } else {
            get().setStatusMessage(`Replaced source asset with: ${newAsset.name}`);
        }
    },
    
    updateTextProperty: (trackId, prop, value) => {
        const { currentTime, updateActiveComposition } = get();
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id !== trackId || !t.textOptions) return t;
                const newTextOpts = { ...t.textOptions, [prop]: value };
                let newTransform = t.transform ? { ...t.transform } : {};

                if (['fontSize', 'tracking', 'lineHeight', 'strokeWidth'].includes(prop)) {
                    const existingProp = newTransform[prop];
                    if (existingProp && typeof existingProp === 'object' && Array.isArray(existingProp.keyframes)) {
                        const kfs = existingProp.keyframes;
                        const kfIdx = kfs.findIndex(k => Math.abs(k.time - currentTime) < 0.01);
                        let updatedKfs = [...kfs];
                        if (kfIdx !== -1) {
                            updatedKfs[kfIdx] = { ...updatedKfs[kfIdx], value: value };
                        }
                        newTransform[prop] = {
                            ...existingProp,
                            value: value,
                            keyframes: updatedKfs
                        };
                    } else {
                        newTransform[prop] = { value: value, keyframes: [] };
                    }
                }

                return {
                    ...t,
                    textOptions: newTextOpts,
                    transform: newTransform,
                    name: prop === 'text' && typeof value === 'string'
                        ? (value.trim().substring(0, 20) || t.name)
                        : t.name
                };
            })
        }));
    },

    updateTracksTextProperty: (trackIds, prop, value, { commit = true } = {}) => {
        if (!trackIds || trackIds.length === 0) return;
        if (commit) get().commitHistory('Edit Caption Text Property');
        trackIds.forEach(id => get().updateTextProperty(id, prop, value));
    },

    updateTracksTransformProperty: (trackIds, key, value, { commitLabel } = {}) => {
        const { currentTime, updateActiveComposition, commitHistory } = get();
        if (!trackIds || trackIds.length === 0) return;
        if (commitLabel) commitHistory(commitLabel);
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (!trackIds.includes(t.id)) return t;
                const oldProp = t.transform?.[key];
                let newProp;
                if (oldProp && typeof oldProp === 'object' && 'value' in oldProp) {
                    newProp = { ...oldProp, keyframes: [...(oldProp.keyframes || [])] };
                } else {
                    newProp = { value: oldProp ?? value, keyframes: [] };
                }
                const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - currentTime) < 0.01);
                if (existingIdx >= 0) {
                    newProp.keyframes[existingIdx] = {
                        ...newProp.keyframes[existingIdx],
                        value: Array.isArray(value) ? [...value] : value
                    };
                } else if (newProp.keyframes.length > 0) {
                    newProp.keyframes.push({
                        id: 'k' + Date.now() + Math.random(),
                        time: currentTime,
                        value: Array.isArray(value) ? [...value] : value,
                        easing: 'linear'
                    });
                    newProp.keyframes.sort((a, b) => a.time - b.time);
                } else {
                    newProp.value = Array.isArray(value) ? [...value] : value;
                }
                return { ...t, transform: { ...t.transform, [key]: newProp } };
            })
        }));
    },
    
    addTrackEffect: (trackId, effect, options = {}) => {
        if (!options.skipHistory) {
            get().commitHistory('Add Effect');
        }

        if (effect && effect.id) {
            const currentRecent = get().recentEffectIds || [];
            const updatedRecent = [effect.id, ...currentRecent.filter(id => id !== effect.id)].slice(0, 8);
            set({ recentEffectIds: updatedRecent });
        }

        // Remove non-serializable properties like functions (e.g. applyEffect)
        const cleanEffect = {
            id: effect.id,
            name: effect.name,
            category: effect.category,
            instanceId: effect.instanceId,
            controls: effect.controls ? JSON.parse(JSON.stringify(effect.controls)) : []
        };
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const existingEffects = Array.isArray(t.effects) ? t.effects : [];
                    const newEffects = [...existingEffects, cleanEffect];
                    // Map effect controls to transform properties so they can be keyframed
                    const newTransform = { ...t.transform };
                    effect.controls.forEach(ctrl => {
                        newTransform[`effect_${effect.instanceId}_${ctrl.id}`] = { value: ctrl.default !== undefined ? ctrl.default : 0, keyframes: [] };
                    });
                    return { ...t, effects: newEffects, transform: newTransform };
                }
                return t;
            })
        }));
    },
    
    removeTrackEffect: (trackId, instanceId) => {
        const comp = get().getActiveComposition();
        if (!comp) return;
        const track = comp.tracks?.find(t => t.id === trackId);
        if (!track || !track.effects?.some(e => e.instanceId === instanceId)) return;

        get().commitHistory('Remove Effect');
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const newEffects = (t.effects || []).filter(e => e.instanceId !== instanceId);
                    const newTransform = { ...t.transform };
                    // Clean up keyframes for this effect
                    Object.keys(newTransform).forEach(k => {
                        if (k.startsWith(`effect_${instanceId}_`)) delete newTransform[k];
                    });
                    return { ...t, effects: newEffects, transform: newTransform };
                }
                return t;
            })
        }));
    },
    
    showSolidModal: false,
    setShowSolidModal: (show) => set({ showSolidModal: show }),

    /** Set the parent of a track (layer parenting). Pass null to clear. */
    setTrackParent: (trackId, parentId) => {
        const comp = get().getActiveComposition();
        if (!comp) return;
        const track = comp.tracks?.find(t => t.id === trackId);
        if (!track || track.parentId === (parentId || null)) return;

        get().commitHistory('Parent Layer');
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t =>
                t.id === trackId ? { ...t, parentId: parentId || null } : t
            )
        }));
    },
    toggleGraphProp: (trackId, propKey, idx = null) => set(state => {
        const id = `${trackId}-${propKey}-${idx}`;
        if (state.expandedGraphProps.includes(id)) {
            return { expandedGraphProps: state.expandedGraphProps.filter(x => x !== id) };
        } else {
            return { expandedGraphProps: [...state.expandedGraphProps, id] };
        }
    }),

    toggleTrackProperty: (trackId, prop) => {
        const { selectedTrackIds, updateActiveComposition, getActiveComposition } = get();
        const activeComp = getActiveComposition();
        if (!activeComp || !activeComp.tracks) return;

        const targetTrack = activeComp.tracks.find(t => t.id === trackId);
        if (!targetTrack) return;

        const isMulti = selectedTrackIds && selectedTrackIds.length > 1 && selectedTrackIds.includes(trackId);

        // Determine base value from clicked track. Default for visible & audioEnabled is true.
        const isCurrentlyOn = (prop === 'visible' || prop === 'audioEnabled')
            ? (targetTrack[prop] !== false)
            : !!targetTrack[prop];

        const nextVal = !isCurrentlyOn;
        const targetIds = isMulti ? selectedTrackIds : [trackId];

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (targetIds.includes(t.id)) {
                    if (prop === 'expanded') {
                        return { ...t, expanded: nextVal, visibleProps: [] };
                    }
                    return { ...t, [prop]: nextVal };
                }
                return t;
            })
        }));
    },

    updateTrackProperty: (trackId, prop, value) => {
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => t.id === trackId ? { ...t, [prop]: value } : t)
        }));
    },

    addKeyframe: (trackId, propKey, value) => {
        get().commitHistory('Add Keyframe');
        const { currentTime, updateActiveComposition } = get();
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const oldProp = t.transform[propKey];
                    const newProp = typeof oldProp === 'number' || Array.isArray(oldProp) ? { value: oldProp, keyframes: [] } : { ...oldProp };
                    newProp.keyframes = newProp.keyframes || [];
                    const time = currentTime;
                    
                    const newKeyframe = {
                        id: 'k' + Date.now(),
                        time: time,
                        value: value,
                        easing: 'linear'
                    };
                    
                    newProp.keyframes = [...newProp.keyframes.filter(k => Math.abs(k.time - time) >= 0.01), newKeyframe].sort((a, b) => a.time - b.time);
                    return { ...t, transform: { ...t.transform, [propKey]: newProp } };
                }
                return t;
            })
        }));
    },

    toggleKeyframe: (trackId, propKey) => {
        const comp = get().getActiveComposition();
        if (!comp || !comp.tracks?.some(t => t.id === trackId)) return;
        get().commitHistory('Toggle Keyframe');
        const { currentTime, updateActiveComposition } = get();
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const oldProp = t.transform[propKey];
                    const newProp = typeof oldProp === 'number' || Array.isArray(oldProp) ? { value: oldProp, keyframes: [] } : { ...oldProp };
                    newProp.keyframes = newProp.keyframes || [];
                    const time = currentTime;
                    const existingIdx = newProp.keyframes.findIndex(k => Math.abs(k.time - time) < 0.01);

                    if (existingIdx >= 0) {
                        newProp.keyframes = newProp.keyframes.filter((_, i) => i !== existingIdx);
                    } else {
                        const valAtTime = getInterpolatedValue(newProp, time);
                        newProp.keyframes = [...newProp.keyframes, {
                            id: 'k' + Date.now(), time: time, value: Array.isArray(valAtTime) ? [...valAtTime] : valAtTime, easing: 'linear'
                        }].sort((a, b) => a.time - b.time);
                    }
                    return { ...t, transform: { ...t.transform, [propKey]: newProp } };
                }
                return t;
            })
        }));
    },
    reorderTrack: (draggedIndex, targetIndex) => {
        if (draggedIndex === targetIndex) return;
        const comp = get().getActiveComposition();
        if (!comp || !comp.tracks || draggedIndex < 0 || targetIndex < 0 || draggedIndex >= comp.tracks.length || targetIndex >= comp.tracks.length) return;

        get().commitHistory('Reorder Tracks');
        set(state => {
            if (!state.activeCompositionId) return state;
            const comp = state.assets.find(a => a.id === state.activeCompositionId);
            if (!comp) return state;
            const tracks = [...(comp.tracks || [])];
            const [dragged] = tracks.splice(draggedIndex, 1);
            if (dragged) tracks.splice(targetIndex, 0, dragged);
            return { assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks } : a) };
        })
    },

    moveClip: (oldTrackId, clipId, newTrackId, newStart, shiftedTransform = null) => set(state => {
        if (!state.activeCompositionId) return state;
        const comp = state.assets.find(a => a.id === state.activeCompositionId);
        if (!comp) return state;

        const newTracks = JSON.parse(JSON.stringify(comp.tracks));

        // Same-track move: just update the clip's start time in-place
        if (oldTrackId === newTrackId) {
            const track = newTracks.find(t => t.id === oldTrackId);
            if (!track) return state;
            const clipIdx = track.clips.findIndex(c => c.id === clipId);
            if (clipIdx === -1) return state;
            track.clips[clipIdx] = { ...track.clips[clipIdx], start: newStart };
            if (shiftedTransform) track.transform = shiftedTransform;
            return { assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks: newTracks } : a) };
        }

        const oldTrack = newTracks.find(t => t.id === oldTrackId);
        const newTrack = newTracks.find(t => t.id === newTrackId);

        if (!oldTrack || !newTrack) return state;

        const clipIndex = oldTrack.clips.findIndex(c => c.id === clipId);
        if (clipIndex === -1) return state;

        const [clip] = oldTrack.clips.splice(clipIndex, 1);
        clip.start = newStart;
        newTrack.clips.push(clip);

        if (shiftedTransform) {
            newTrack.transform = shiftedTransform;
        }

        return { assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks: newTracks } : a) };
    }),

    moveClipToNewTrack: (oldTrackId, clipId, newStart, shiftedTransform = null) => set(state => {
        if (!state.activeCompositionId) return state;
        const comp = state.assets.find(a => a.id === state.activeCompositionId);
        if (!comp) return state;

        const newTracks = JSON.parse(JSON.stringify(comp.tracks));
        const oldTrack = newTracks.find(t => t.id === oldTrackId);
        if (!oldTrack) return state;

        const clipIndex = oldTrack.clips.findIndex(c => c.id === clipId);
        if (clipIndex === -1) return state;

        const [clip] = oldTrack.clips.splice(clipIndex, 1);
        clip.start = newStart;

        const newTrack = {
            id: 't' + Date.now(),
            name: oldTrack.name + ' (Moved)',
            type: oldTrack.type,
            color: getRandomLightHex(),
            visible: true,
            locked: false,
            expanded: false,
            motionBlur: oldTrack.motionBlur || false,
            blendMode: oldTrack.blendMode || 'source-over',
            parentId: null,
            masks: [],
            effects: [],
            transform: shiftedTransform || JSON.parse(JSON.stringify(oldTrack.transform)),
            clips: [clip]
        };

        newTracks.push(newTrack);
        const finalTracks = newTracks;

        return {
            assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks: finalTracks } : a),
            selectedTrack: newTrack.id,
            selectedClip: { trackId: newTrack.id, clipId: clip.id }
        };
    }),

    jumpToNextKeyframe: () => {
        const { activeCompositionId, assets, currentTime, setCurrentTime } = get();
        if (!activeCompositionId) return;
        const comp = assets.find(a => a.id === activeCompositionId);
        if (!comp) return;
        let nextTime = Infinity;
        comp.tracks?.forEach(track => {
            if (!track.transform) return;
            Object.values(track.transform).forEach(prop => {
                if (prop && prop.keyframes) {
                    prop.keyframes.forEach(kf => {
                        if (kf.time > currentTime + 0.01 && kf.time < nextTime) nextTime = kf.time;
                    });
                }
            });
        });
        if (nextTime !== Infinity) setCurrentTime(nextTime);
    },
    jumpToPrevKeyframe: () => {
        const { activeCompositionId, assets, currentTime, setCurrentTime } = get();
        if (!activeCompositionId) return;
        const comp = assets.find(a => a.id === activeCompositionId);
        if (!comp) return;
        let prevTime = -Infinity;
        comp.tracks?.forEach(track => {
            if (!track.transform) return;
            Object.values(track.transform).forEach(prop => {
                if (prop && prop.keyframes) {
                    prop.keyframes.forEach(kf => {
                        if (kf.time < currentTime - 0.01 && kf.time > prevTime) prevTime = kf.time;
                    });
                }
            });
        });
        if (prevTime !== -Infinity) setCurrentTime(prevTime);
    },
    setKeyframeEasing: (easingType) => {
        const { selectedKeyframes, selectedTrack, activeCompositionId, assets, updateActiveComposition } = get();

        // Check if there are target keyframes before committing history
        let hasTargetKeyframes = false;
        if (selectedKeyframes.length > 0) {
            hasTargetKeyframes = true;
        } else if (selectedTrack) {
            const comp = assets.find(a => a.id === activeCompositionId);
            if (comp) {
                const track = comp.tracks.find(t => t.id === selectedTrack);
                if (track && track.transform) {
                    hasTargetKeyframes = Object.values(track.transform).some(
                        prop => prop && Array.isArray(prop.keyframes) && prop.keyframes.length > 0
                    );
                }
            }
        }

        if (!hasTargetKeyframes) return;

        get().commitHistory();

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                let trackUpdated = false;
                const newTransform = { ...t.transform };
                Object.keys(newTransform).forEach(propKey => {
                    if (newTransform[propKey] && newTransform[propKey].keyframes) {
                        const newKeyframes = newTransform[propKey].keyframes.map(k => {
                            const isExplicitlySelected = selectedKeyframes.some(sk => sk.trackId === t.id && sk.propKey === propKey && sk.keyframeId === k.id);
                            const isTrackSelected = (selectedKeyframes.length === 0 && selectedTrack === t.id);
                            if (isExplicitlySelected || isTrackSelected) {
                                trackUpdated = true;
                                let newEasing = easingType;
                                if (k.easing === 'bezier' && easingType === 'bezier') newEasing = 'linear';
                                const newKf = { ...k, easing: newEasing };

                                if (newEasing === 'bezier') {
                                    newKf.handleOut = { x: 0.33, y: 0 };
                                    newKf.handleIn = { x: -0.33, y: 0 };
                                } else {
                                    delete newKf.handleOut;
                                    delete newKf.handleIn;
                                }

                                if (newEasing === 'bounce' || newEasing === 'elastic') {
                                    newKf.bounceParams = newKf.bounceParams || { height: 1.0, gravity: 1.0, frequency: 8.0, maxBounces: 4 };
                                }
                                return newKf;
                            }
                            return k;
                        });
                        newTransform[propKey] = { ...newTransform[propKey], keyframes: newKeyframes };
                    }
                });
                return trackUpdated ? { ...t, transform: newTransform } : t;
            })
        }));
    },
    updateSelectedKeyframesBounceParams: (params) => {
        const { selectedKeyframes, selectedTrack, updateActiveComposition, getActiveComposition } = get();
        const comp = getActiveComposition();
        if (!comp) return;

        let hasTarget = false;
        if (selectedKeyframes.length > 0) {
            hasTarget = true;
        } else if (selectedTrack) {
            const track = comp.tracks?.find(t => t.id === selectedTrack);
            if (track && track.transform) {
                hasTarget = Object.values(track.transform).some(
                    prop => prop && Array.isArray(prop.keyframes) && prop.keyframes.some(k => k.easing === 'bounce' || k.easing === 'elastic')
                );
            }
        }
        if (!hasTarget) return;

        get().commitHistory('Update Bounce Parameters');
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                let trackUpdated = false;
                const newTransform = { ...t.transform };
                Object.keys(newTransform).forEach(propKey => {
                    if (newTransform[propKey] && newTransform[propKey].keyframes) {
                        const newKeyframes = newTransform[propKey].keyframes.map(k => {
                            const isExplicitlySelected = selectedKeyframes.some(sk => sk.trackId === t.id && sk.propKey === propKey && sk.keyframeId === k.id);
                            const isTrackSelected = (selectedKeyframes.length === 0 && selectedTrack === t.id);
                            if ((isExplicitlySelected || isTrackSelected) && (k.easing === 'bounce' || k.easing === 'elastic')) {
                                trackUpdated = true;
                                return {
                                    ...k,
                                    bounceParams: {
                                        ...(k.bounceParams || { height: 1.0, gravity: 1.0, frequency: 8.0, maxBounces: 4 }),
                                        ...params
                                    }
                                };
                            }
                            return k;
                        });
                        newTransform[propKey] = { ...newTransform[propKey], keyframes: newKeyframes };
                    }
                });
                return trackUpdated ? { ...t, transform: newTransform } : t;
            })
        }));
    },
    deleteSelectedKeyframes: () => {
        const { selectedKeyframes, updateActiveComposition } = get();
        if (!selectedKeyframes || selectedKeyframes.length === 0) return;
        get().commitHistory('Delete Keyframes');
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                let trackUpdated = false;
                const newTransform = { ...t.transform };
                Object.keys(newTransform).forEach(propKey => {
                    if (newTransform[propKey] && newTransform[propKey].keyframes) {
                        const initialLength = newTransform[propKey].keyframes.length;
                        const newKeyframes = newTransform[propKey].keyframes.filter(k =>
                            !selectedKeyframes.some(sk => sk.trackId === t.id && sk.propKey === propKey && sk.keyframeId === k.id)
                        );
                        if (newKeyframes.length !== initialLength) {
                            trackUpdated = true;
                            newTransform[propKey] = { ...newTransform[propKey], keyframes: newKeyframes };
                        }
                    }
                });
                return trackUpdated ? { ...t, transform: newTransform } : t;
            })
        }));
        set({ selectedKeyframes: [] });
    },
    deleteSelection: () => {
        const { selectedKeyframes, selectedTrack, selectedTrackIds, selectedClip, selectedAsset, deleteSelectedKeyframes, deleteAsset, updateActiveComposition } = get();

        if (selectedKeyframes.length > 0) { deleteSelectedKeyframes(); return; }

        const idsToDelete = (selectedTrackIds && selectedTrackIds.length > 0) ? selectedTrackIds : (selectedTrack ? [selectedTrack] : []);
        if (!selectedClip && idsToDelete.length === 0 && !selectedAsset) return;

        get().commitHistory('Delete Selection');

        if (selectedClip) {
            updateActiveComposition(comp => {
                const newTracks = comp.tracks.map(t => ({
                    ...t,
                    clips: t.clips.filter(c => c.id !== selectedClip.clipId)
                }));
                return { ...comp, tracks: newTracks };
            });
            set({ selectedClip: null });
            return;
        }

        if (idsToDelete.length > 0) {
            updateActiveComposition(comp => ({ ...comp, tracks: comp.tracks.filter(t => !idsToDelete.includes(t.id)) }));
            set({ selectedTrack: null, selectedTrackIds: [] }); return;
        }

        if (selectedAsset) { deleteAsset(selectedAsset); set({ selectedAsset: null }); return; }
    },
    centerTrack: (trackId) => {
        const { updateActiveComposition, getActiveComposition } = get();
        const comp = getActiveComposition();
        if (!comp || !comp.tracks?.some(t => t.id === trackId)) return;
        get().commitHistory('Center Layer');
        updateActiveComposition(c => ({
            ...c,
            tracks: c.tracks.map(t => {
                if (t.id === trackId) {
                    return { ...t, transform: { ...t.transform, position: { ...t.transform.position, value: [comp.width / 2 || 960, comp.height / 2 || 540] } } };
                }
                return t;
            })
        }));
    },
    splitTrack: (trackIds) => {
        const { currentTime, updateActiveComposition, getActiveComposition } = get();
        const comp = getActiveComposition();
        if (!comp) return;

        const idsToSplit = Array.isArray(trackIds) ? trackIds : [trackIds];
        const canSplit = idsToSplit.some(trackId => {
            const track = comp.tracks?.find(t => t.id === trackId);
            if (!track || !track.clips || track.clips.length === 0) return false;
            return track.clips.some(c => currentTime > c.start && currentTime < (c.start + c.duration));
        });
        if (!canSplit) return;

        get().commitHistory('Split Layer');
        updateActiveComposition(comp => {
            let updatedTracks = [...comp.tracks];
            let modified = false;

            idsToSplit.forEach(trackId => {
                const trackIndex = updatedTracks.findIndex(t => t.id === trackId);
                if (trackIndex === -1) return;

                const track = updatedTracks[trackIndex];
                if (!track.clips || track.clips.length === 0) return;

                const clipIndex = track.clips.findIndex(c => currentTime > c.start && currentTime < (c.start + c.duration));
                if (clipIndex === -1) return;

                const clip = track.clips[clipIndex];
                const clipEnd = clip.start + clip.duration;

                const newTrack = JSON.parse(JSON.stringify(track));
                newTrack.id = 't' + generateId();
                newTrack.name = track.name + ' (Split)';
                newTrack.color = getRandomLightHex();

                const newDuration = currentTime - clip.start;
                const oldSourceOffset = clip.sourceOffset || 0;

                const secondHalfClip = JSON.parse(JSON.stringify(clip));
                secondHalfClip.id = 'c' + generateId();
                secondHalfClip.start = currentTime;
                secondHalfClip.duration = clipEnd - currentTime;
                secondHalfClip.sourceOffset = oldSourceOffset + newDuration;
                newTrack.clips = [secondHalfClip];

                const updatedClips = track.clips.map((c, idx) =>
                    idx === clipIndex ? { ...c, duration: newDuration } : c
                );

                updatedTracks[trackIndex] = { ...track, clips: updatedClips };
                updatedTracks.splice(trackIndex, 0, newTrack);
                modified = true;
            });

            return modified ? { ...comp, tracks: updatedTracks } : comp;
        });
    },
    revealTrackProperty: (propKey) => {
        const { selectedClip, selectedTrack, updateActiveComposition } = get();
        const targetTrackId = selectedTrack || selectedClip?.trackId;
        if (!targetTrackId) return;
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === targetTrackId) {
                    let newVisible = [];
                    if (propKey === 'animated') {
                        newVisible = Object.keys(t.transform).filter(k => t.transform[k]?.keyframes?.length > 0);
                        if (newVisible.length === 0) return t;
                    } else {
                        if (t.expanded && t.visibleProps && t.visibleProps.length === 1 && t.visibleProps[0] === propKey) {
                            return { ...t, expanded: false, visibleProps: [] };
                        }
                        newVisible = [propKey];
                    }
                    return { ...t, expanded: true, visibleProps: newVisible };
                }
                return t;
            })
        }));
    },
    getActiveComposition: () => {
        const { activeCompositionId, assets } = get();
        if (!activeCompositionId) return null;
        return assets.find(a => a.id === activeCompositionId) || null;
    },
    updateActiveComposition: (updater) => set((state) => {
        if (!state.activeCompositionId) return state;
        const newAssets = state.assets.map(a => a.id === state.activeCompositionId ? updater(a) : a);
        return { assets: newAssets };
    }),
    setProjectDetails: (id, name) => set({ projectId: id, projectName: name }),
    loadProjectState: (projectData) => set({ projectId: projectData.id, projectName: projectData.name, hasUnsavedChanges: false, lastSavedAt: Date.now(), ...projectData.data }),
    resetProjectState: (id, name) => set({
        projectId: id, projectName: name, hasUnsavedChanges: false, lastSavedAt: null, assets: [], openCompositions: [],
        activeCompositionId: null, editingCompId: null, selectedAsset: null, selectedClip: null, selectedTrack: null,
        currentTime: 0, zoom: 100, selectedKeyframes: [], past: [], future: []
    })
}));

let saveTimeout = null;
useStore.subscribe((state, prevState) => {
    const dataChanged =
        state.assets !== prevState.assets ||
        state.openCompositions !== prevState.openCompositions ||
        state.activeCompositionId !== prevState.activeCompositionId ||
        state.workArea !== prevState.workArea ||
        state.projectName !== prevState.projectName ||
        state.workspaceLayout !== prevState.workspaceLayout ||
        state.renderQueue !== prevState.renderQueue ||
        state.collapsedGroups !== prevState.collapsedGroups ||
        state.shortcuts !== prevState.shortcuts ||
        state.accentColor !== prevState.accentColor ||
        state.whisperModel !== prevState.whisperModel ||
        state.renderPresets !== prevState.renderPresets;

    if (!dataChanged) return;

    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
        const currentId = state.projectId || generateProjectId();
        if (!state.projectId) {
            useStore.setState({ projectId: currentId });
        }
        const { assets, openCompositions, activeCompositionId, workArea, zoom, workspaceLayout, renderQueue, collapsedGroups, shortcuts, accentColor, whisperModel, renderPresets } = state;
        saveProjectToLocal(currentId, state.projectName || 'Untitled Project', {
            assets, openCompositions, activeCompositionId, workArea, zoom,
            workspaceLayout, renderQueue, collapsedGroups, shortcuts, accentColor, whisperModel, renderPresets
        }).then(() => {
            useStore.setState({ hasUnsavedChanges: false, lastSavedAt: Date.now(), saveError: false });
        }).catch(err => {
            console.error("Auto-save failed:", err);
            useStore.setState({ saveError: true });
            useStore.getState().addToast('Failed to save your project. Your changes may be lost if you close this tab.', 'error', 'Autosave Failed');
        });
    }, 300);
});

if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', (e) => {
        if (useStore.getState().hasUnsavedChanges) {
            e.preventDefault();
            e.returnValue = '';
        }
    });
}

export default useStore;