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

export const TAB_DEFINITIONS = {
    assets: { id: 'assets', label: 'Project Assets', iconName: 'Folder' },
    effectControls: { id: 'effectControls', label: 'Effect Controls', iconName: 'Sliders' },
    character: { id: 'character', label: 'Character', iconName: 'Type' },
    align: { id: 'align', label: 'Align', iconName: 'AlignCenter' },
    viewport: { id: 'viewport', label: 'Composition', iconName: 'Monitor' },
    effectsBrowser: { id: 'effectsBrowser', label: 'Effects & Presets', iconName: 'Sparkles' },
    timeline: { id: 'timeline', label: 'Timeline', iconName: 'Film' },
    renderQueue: { id: 'renderQueue', label: 'Render Queue', iconName: 'Layers' },
};

export const DEFAULT_WORKSPACE_LAYOUT = {
    slots: {
        leftSlot: { tabs: ['assets'], activeTab: 'assets' },
        leftCenterSlot: { tabs: ['effectControls', 'character'], activeTab: 'effectControls' },
        centerSlot: { tabs: ['viewport'], activeTab: 'viewport' },
        rightSlot: { tabs: ['effectsBrowser', 'align'], activeTab: 'effectsBrowser' },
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
        return {
            slots: { ...DEFAULT_WORKSPACE_LAYOUT.slots, ...(parsed.slots || {}) },
            sizes: { ...DEFAULT_WORKSPACE_LAYOUT.sizes, ...(parsed.sizes || {}) },
            tabStyle: { ...DEFAULT_WORKSPACE_LAYOUT.tabStyle, ...(parsed.tabStyle || {}) },
        };
    } catch (e) {
        return DEFAULT_WORKSPACE_LAYOUT;
    }
};

const saveWorkspaceLayout = (layout) => {
    try {
        localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(layout));
    } catch (e) { }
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
    shortcuts: { playPause: 'Space', nextKeyframe: 'KeyK', prevKeyframe: 'KeyJ', easyEase: 'F9', deleteKeyframes: 'Delete', splitLayer: 'KeyD', workAreaStart: 'KeyB', workAreaEnd: 'KeyN', revealPosition: 'KeyP', revealScale: 'KeyS', revealRotation: 'KeyR', revealOpacity: 'KeyT', revealAnimated: 'KeyU' },
    expandedGraphProps: [],
    activeTool: 'selection',
    setActiveTool: (tool) => set({ activeTool: tool }),
    toolMode: 'auto', // 'auto', 'mask', 'shape'
    setToolMode: (mode) => set({ toolMode: mode }),
    showAlpha: false,
    setShowAlpha: (val) => set(state => ({ showAlpha: typeof val === 'function' ? val(state.showAlpha) : val })),
    exportAlpha: true,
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
        } catch (e) {}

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
        } catch (e) {}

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

    commitHistory: () => {
        const state = get();
        set({
            past: [...state.past.slice(-50), cloneAssets(state.assets)], // Limit to 50 undos to prevent memory leaks
            future: []
        });
    },

    undo: () => set(state => {
        if (state.past.length === 0) return state;
        const newPast = [...state.past];
        const previous = newPast.pop();
        const current = cloneAssets(state.assets);
        return { past: newPast, future: [current, ...state.future], assets: previous };
    }),

    redo: () => set(state => {
        if (state.future.length === 0) return state;
        const newFuture = [...state.future];
        const next = newFuture.shift();
        const current = cloneAssets(state.assets);
        return { past: [...state.past, current], future: newFuture, assets: next };
    }),
    // ---------------------------

    setStatusMessage: (msg) => set({ statusMessage: msg }),
    setAssets: (assets) => set({ assets }),
    addAsset: (asset) => { get().commitHistory(); set((state) => ({ assets: [...state.assets, asset] })) },

    updateAsset: (id, updates) => {
        get().commitHistory();
        set(state => ({ assets: state.assets.map(a => a.id === id ? { ...a, ...updates } : a) }));
    },

    removeAsset: (id) => {
        get().commitHistory();
        set((state) => {
            const asset = state.assets.find(a => a.id === id);
            if (asset && asset.url && asset.url.startsWith('blob:')) {
                try { URL.revokeObjectURL(asset.url); } catch (e) { }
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
    setSelectedClip: (id) => set({ selectedClip: id }),
    setSelectedTrack: (id) => set({ selectedTrack: id }),
    setCurrentTime: (time) => set({ currentTime: time }),
    setZoom: (zoom) => set({ zoom }),
    setIsPlaying: (isPlaying) => set({ isPlaying, lastTimeUpdate: performance.now() }),
    tickTime: () => set((state) => {
        if (!state.isPlaying) return state;
        const now = performance.now();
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

    setShowCompModal: (show) => set(state => {
        if (!show) return { showCompModal: false, editingCompId: null };
        return { showCompModal: true };
    }),

    setShowShortcutsModal: (show) => set({ showShortcutsModal: show }),
    showSubtitlesModal: false,
    subtitlesSourceTrackId: null,
    setShowSubtitlesModal: (show) => set({ showSubtitlesModal: show }),
    setSubtitlesSourceTrackId: (id) => set({ subtitlesSourceTrackId: id }),
    openSubtitlesModal: (trackId) => set({ showSubtitlesModal: true, subtitlesSourceTrackId: trackId }),
    setAccentColor: (color) => set({ accentColor: color }),
    updateShortcut: (action, code) => set(state => ({ shortcuts: { ...state.shortcuts, [action]: code } })),

    /** Add a special synthetic layer (adjustment, null, camera) to the active composition */
    addSpecialLayer: (layerType, options = {}) => {
        const { getActiveComposition, updateActiveComposition, commitHistory } = get();
        const comp = getActiveComposition();
        if (!comp) return;
        commitHistory();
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
    
    updateTextProperty: (trackId, prop, value) => {
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => t.id === trackId && t.textOptions ? {
                ...t, textOptions: { ...t.textOptions, [prop]: value }, name: prop === 'text' ? value.substring(0, 15) : t.name
            } : t)
        }));
    },
    
    addTrackEffect: (trackId, effect) => {
        get().commitHistory();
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
                    const newEffects = [...(t.effects || []), cleanEffect];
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
        get().commitHistory();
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
        get().commitHistory();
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
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const nextVal = !t[prop];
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

    toggleKeyframe: (trackId, propKey) => {
        get().commitHistory();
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
    reorderTrack: (dragIndex, hoverIndex) => {
        get().commitHistory();
        set(state => {
            if (!state.activeCompositionId) return state;
            const comp = state.assets.find(a => a.id === state.activeCompositionId);
            if (!comp) return state;
            const tracks = [...(comp.tracks || [])];
            const [dragged] = tracks.splice(dragIndex, 1);
            tracks.splice(hoverIndex, 0, dragged);
            return { assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks } : a) };
        })
    },

    moveClip: (oldTrackId, clipId, newTrackId, newStart, shiftedTransform = null) => set(state => {
        if (!state.activeCompositionId || oldTrackId === newTrackId) return state;
        const comp = state.assets.find(a => a.id === state.activeCompositionId);
        if (!comp) return state;

        const newTracks = JSON.parse(JSON.stringify(comp.tracks));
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

        const finalTracks = newTracks.filter(t => t.clips.length > 0);
        return { assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks: finalTracks } : a) };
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
            transform: shiftedTransform || JSON.parse(JSON.stringify(oldTrack.transform)),
            clips: [clip]
        };

        newTracks.push(newTrack);
        const finalTracks = newTracks.filter(t => t.clips.length > 0);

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
        get().commitHistory();
        const { selectedKeyframes, selectedTrack, updateActiveComposition } = get();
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
        get().commitHistory();
        const { selectedKeyframes, updateActiveComposition } = get();
        if (selectedKeyframes.length === 0) return;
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
        get().commitHistory();
        const { selectedKeyframes, selectedTrack, selectedClip, selectedAsset, deleteSelectedKeyframes, removeAsset, updateActiveComposition } = get();

        if (selectedKeyframes.length > 0) { deleteSelectedKeyframes(); return; }

        if (selectedClip) {
            updateActiveComposition(comp => {
                const newTracks = comp.tracks.map(t => ({
                    ...t,
                    clips: t.clips.filter(c => c.id !== selectedClip.clipId)
                })).filter(t => t.clips.length > 0);
                return { ...comp, tracks: newTracks };
            });
            set({ selectedClip: null });
            return;
        }

        if (selectedTrack) {
            updateActiveComposition(comp => ({ ...comp, tracks: comp.tracks.filter(t => t.id !== selectedTrack) }));
            set({ selectedTrack: null }); return;
        }

        if (selectedAsset) { removeAsset(selectedAsset); set({ selectedAsset: null }); return; }
    },
    centerTrack: (trackId) => {
        get().commitHistory();
        const { updateActiveComposition, getActiveComposition } = get();
        const comp = getActiveComposition();
        if (!comp) return;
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
    splitTrack: (trackId) => {
        get().commitHistory();
        const { currentTime, updateActiveComposition } = get();
        updateActiveComposition(comp => {
            const trackIndex = comp.tracks.findIndex(t => t.id === trackId);
            if (trackIndex === -1) return comp;

            const track = comp.tracks[trackIndex];
            const newTrack = JSON.parse(JSON.stringify(track));
            newTrack.id = 't' + generateId();
            newTrack.name = track.name + ' (Split)';
            newTrack.color = getRandomLightHex();

            if (track.clips && track.clips.length > 0) {
                const clip = track.clips[0];
                const clipEnd = clip.start + clip.duration;
                if (currentTime > clip.start && currentTime < clipEnd) {
                    const newDuration = currentTime - clip.start;
                    const oldSourceOffset = clip.sourceOffset || 0;
                    
                    newTrack.clips[0].id = 'c' + generateId();
                    newTrack.clips[0].start = currentTime;
                    newTrack.clips[0].duration = clipEnd - currentTime;
                    newTrack.clips[0].sourceOffset = oldSourceOffset + newDuration;

                    const newTracks = [...comp.tracks];
                    newTracks[trackIndex] = { ...track, clips: [{ ...clip, duration: newDuration }] };
                    newTracks.splice(trackIndex, 0, newTrack);
                    return { ...comp, tracks: newTracks };
                }
            }
            return comp;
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
    loadProjectState: (projectData) => set({ projectId: projectData.id, projectName: projectData.name, ...projectData.data }),
    resetProjectState: (id, name) => set({
        projectId: id, projectName: name, assets: [], openCompositions: [],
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
        state.accentColor !== prevState.accentColor;

    if (!dataChanged) return;

    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => {
        const currentId = state.projectId || generateProjectId();
        if (!state.projectId) {
            useStore.setState({ projectId: currentId });
        }
        const { assets, openCompositions, activeCompositionId, workArea, zoom, workspaceLayout, renderQueue, collapsedGroups, shortcuts, accentColor } = state;
        saveProjectToLocal(currentId, state.projectName || 'Untitled Project', {
            assets, openCompositions, activeCompositionId, workArea, zoom,
            workspaceLayout, renderQueue, collapsedGroups, shortcuts, accentColor
        }).catch(err => console.error("Auto-save failed:", err));
    }, 300);
});

export default useStore;