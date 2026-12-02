import { create } from 'zustand'
import { saveProjectToLocal, generateProjectId, deleteProject } from './storage';
import { createAdjustmentLayer } from '../layers/AdjustmentLayer';
import { createNullLayer } from '../layers/NullLayer';
import { createCameraLayer } from '../layers/CameraLayer';
import { createSolidLayer } from '../layers/SolidLayer';
import { createTextLayer } from '../layers/TextLayer';
import { createShapeLayer } from '../layers/ShapeLayer';
import { createMediaLayer } from '../layers/MediaLayer';
import { LAYER_TYPES } from '../layers/LayerTypes';
import { getInterpolatedValue, findKeyframeIndexAtTime } from '../utils/interpolation';
import { generateId, revokeMediaUrl } from '../utils';
import { resolveClipSourceTime } from '../engine/trackTiming';
import { THREE_D_PROPERTY_DEFAULTS, withThreeDProperties } from '../engine/layer3d';
import { getEffectControls } from '../effects/effectControls';
import { withCameraDepthProperties } from '../engine/cameraDepth';
import { PHONE_CAMERA_PRESET_METADATA, reusableMetadata } from '../engine/exportMetadata';
import { detachMask, ensureMaskProperties, getMaskProperties, getMaskPropKey } from '../hooks/maskProperties';
import { DEFAULT_ANCHOR_POINT } from '../hooks/resolveTrackTransform';
import { isPlainObject, regenerateTrackKeyframeIds, shiftTrackKeyframeTimes, toPropertyObject, applyPropertyValueAtTime, clearOrphanedParents, removeAssetReferences, removeEmptyTracks, cloneTrackWithNewIds, prepareLayersForPaste, buildEffectClipboard, applyEffectClipboard, resetTrackTransform, resetTrackEffects } from './projectData';

const DEFAULT_SHORTCUTS = { playPause: 'Space', nextKeyframe: 'KeyK', prevKeyframe: 'KeyJ', easyEase: 'F9', deleteKeyframes: 'Delete', splitLayer: 'KeyC', workAreaStart: 'KeyB', workAreaEnd: 'KeyN', revealAnchorPoint: 'KeyA', revealPosition: 'KeyP', revealScale: 'KeyS', revealRotation: 'KeyR', revealOpacity: 'KeyT', revealAnimated: 'KeyU' };

const DEFAULT_RENDER_PRESETS = [
    { id: 'preset_web_1080p', name: 'Web 1080p (MP4)', format: 'mp4', resScale: 1.0, bitrate: 10000000, qualityPreset: 'standard', exportAlpha: false },
    { id: 'preset_prores_master', name: 'High Quality Master (MOV)', format: 'mov', resScale: 1.0, bitrate: 20000000, qualityPreset: 'high', exportAlpha: false },
    { id: 'preset_transparent_webm', name: 'Transparent WebM', format: 'webm', resScale: 1.0, bitrate: 12000000, qualityPreset: 'standard', exportAlpha: true },
    { id: 'preset_phone_camera', name: 'Phone Camera (iPhone MOV)', format: 'mov', resScale: 1.0, bitrate: 20000000, qualityPreset: 'standard', exportAlpha: false, metadata: PHONE_CAMERA_PRESET_METADATA }
];

const EXPORT_SETTINGS_STORAGE_KEY = 'easyeditor_last_export_settings';
const EXPORT_SETTING_KEYS = ['format', 'resScale', 'bitrate', 'qualityPreset', 'exportAlpha', 'fps', 'presetId'];

const pickExportSettings = (source) => {
    const settings = {};
    if (!isPlainObject(source)) return settings;
    EXPORT_SETTING_KEYS.forEach(key => {
        if (source[key] !== undefined) settings[key] = source[key];
    });
    return settings;
};

const readSavedExportSettings = () => {
    try {
        const saved = localStorage.getItem(EXPORT_SETTINGS_STORAGE_KEY);
        return saved ? pickExportSettings(JSON.parse(saved)) : {};
    } catch (e) {
        console.warn("Failed to parse last export settings:", e);
        return {};
    }
};

const isValidWorkArea = (workArea) =>
    Array.isArray(workArea) && workArea.length === 2 &&
    Number.isFinite(workArea[0]) && Number.isFinite(workArea[1]) && workArea[1] > workArea[0];

const getCompWorkArea = (comp) => {
    if (isValidWorkArea(comp?.workArea)) return [comp.workArea[0], comp.workArea[1]];
    return [0, comp?.duration > 0 ? comp.duration : 10];
};

const withActiveCompWorkArea = (state, workArea) => ({
    workArea,
    assets: state.activeCompositionId
        ? state.assets.map(a => a.id === state.activeCompositionId ? { ...a, workArea } : a)
        : state.assets
});

const buildValidatedSelection = (state, assets) => {
    const assetIds = new Set(assets.map(a => a.id));
    const compIds = new Set(assets.filter(a => a.type === 'composition').map(a => a.id));
    const openCompositions = (state.openCompositions || []).filter(id => compIds.has(id));
    const activeCompositionId = compIds.has(state.activeCompositionId)
        ? state.activeCompositionId
        : (openCompositions[openCompositions.length - 1] || null);
    const activeComp = activeCompositionId ? assets.find(a => a.id === activeCompositionId) : null;
    const trackById = new Map((activeComp?.tracks || []).map(t => [t.id, t]));
    const selectedTrackIds = (state.selectedTrackIds || []).filter(id => trackById.has(id));
    const selectedTrack = trackById.has(state.selectedTrack)
        ? state.selectedTrack
        : (selectedTrackIds[selectedTrackIds.length - 1] || null);
    const clipTrack = state.selectedClip ? trackById.get(state.selectedClip.trackId) : null;
    const selectedClip = clipTrack?.clips?.some(c => c.id === state.selectedClip.clipId) ? state.selectedClip : null;
    const selectedKeyframes = (state.selectedKeyframes || []).filter(sk =>
        trackById.get(sk.trackId)?.transform?.[sk.propKey]?.keyframes?.some(k => k.id === sk.keyframeId)
    );
    const editingCompRemoved = !!state.editingCompId && !compIds.has(state.editingCompId);
    return {
        openCompositions,
        activeCompositionId,
        selectedTrack,
        selectedTrackIds,
        selectedClip,
        selectedKeyframes,
        selectedAsset: assetIds.has(state.selectedAsset) ? state.selectedAsset : null,
        editingCompId: editingCompRemoved ? null : state.editingCompId,
        showCompModal: editingCompRemoved ? false : state.showCompModal,
        workArea: activeComp ? getCompWorkArea(activeComp) : state.workArea
    };
};

const collectProjectBlobUrls = (state) => {
    const urls = new Set();
    const addAssetUrls = (assets) => (assets || []).forEach(a => {
        if (a?.url) urls.add(a.url);
        if (a?.thumbnailUrl) urls.add(a.thumbnailUrl);
    });
    addAssetUrls(state.assets);
    [...(state.past || []), ...(state.future || [])].forEach(entry => addAssetUrls(entry?.snapshot || entry));
    (state.renderQueue || []).forEach(item => { if (item?.downloadUrl) urls.add(item.downloadUrl); });
    return urls;
};

const releaseProjectResources = (state) => {
    collectProjectBlobUrls(state).forEach(revokeMediaUrl);
};

const buildProjectResetState = (id, name) => ({
    projectId: id,
    projectName: name,
    hasUnsavedChanges: false,
    lastSavedAt: null,
    saveError: false,
    assets: [],
    openCompositions: [],
    activeCompositionId: null,
    editingCompId: null,
    showCompModal: false,
    selectedAsset: null,
    selectedClip: null,
    selectedTrack: null,
    selectedTrackIds: [],
    selectedMaskId: null,
    selectedEffect: null,
    selectedKeyframes: [],
    currentTime: 0,
    isPlaying: false,
    workArea: [0, 10],
    zoom: 100,
    drag: null,
    contextMenu: null,
    collapsedGroups: {},
    expandedGraphProps: [],
    past: [],
    future: [],
    renderQueue: [],
    showCaptionStudio: false,
    captionStudioSourceTrackId: null,
    captionStudioSelectedSegmentIds: []
});

const withCurrentEffectControls = (effect) => {
    const controls = getEffectControls(effect);
    return controls === effect?.controls ? effect : { ...effect, controls };
};

const sanitizeLoadedTrack = (track, comp) => {
    const withEffects = Array.isArray(track?.effects) ? { ...track, effects: track.effects.map(withCurrentEffectControls) } : track;
    return withEffects?.type === 'camera' ? { ...withEffects, transform: withCameraDepthProperties(withEffects.transform, comp) } : withEffects;
};

const sanitizeLoadedComposition = (comp) => ({
    ...comp,
    tracks: Array.isArray(comp.tracks) ? comp.tracks.map(track => sanitizeLoadedTrack(track, comp)) : []
});

const sanitizeLoadedAssets = (assets) => Array.isArray(assets)
    ? assets
        .filter(a => isPlainObject(a) && a.id)
        .map(a => a.type === 'composition' ? sanitizeLoadedComposition(a) : a)
    : [];

const sanitizeLoadedRenderQueue = (queue) => Array.isArray(queue)
    ? queue.filter(item => isPlainObject(item) && item.id).map(item => {
        const next = { ...item, downloadUrl: null, downloadName: null };
        if (next.status === 'rendering' || next.status === 'zipping') {
            next.status = 'pending';
            next.progress = 0;
        }
        return next;
    })
    : [];

const mergeRenderPresets = (savedPresets) => {
    if (!Array.isArray(savedPresets)) return DEFAULT_RENDER_PRESETS;
    const defaultIds = new Set(DEFAULT_RENDER_PRESETS.map(p => p.id));
    const customPresets = savedPresets.filter(p => isPlainObject(p) && p.id && !defaultIds.has(p.id));
    return [...DEFAULT_RENDER_PRESETS, ...customPresets];
};

let saveTimeout = null;
let autosaveSuspended = false;
const cancelPendingAutosave = () => {
    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = null;
};

export const suspendAutosave = () => {
    autosaveSuspended = true;
    cancelPendingAutosave();
};

const getRandomLightHex = () => {
    const r = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    const g = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    const b = Math.floor(Math.random() * 100 + 155).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
};

const cloneAssets = (assets) => assets.map(a => ({
    ...a,
    tracks: a.tracks ? JSON.parse(JSON.stringify(a.tracks)) : []
}));

const getCaptionSelectionPatch = (state, trackIds) => {
    if (!state.showCaptionStudio) return {};
    const comp = state.getActiveComposition();
    const captionIds = (trackIds || []).filter(id => comp?.tracks?.find(t => t.id === id)?.isCaption);
    return { captionStudioSelectedSegmentIds: captionIds };
};

const KEYFRAMEABLE_FALLBACKS = { anchorPoint: DEFAULT_ANCHOR_POINT, ...THREE_D_PROPERTY_DEFAULTS };

export const TAB_DEFINITIONS = {
    assets: { id: 'assets', label: 'Project Assets', iconName: 'Folder' },
    effectControls: { id: 'effectControls', label: 'Effect Controls', iconName: 'Sliders' },
    character: { id: 'character', label: 'Character', iconName: 'Type' },
    align: { id: 'align', label: 'Align', iconName: 'AlignCenter' },
    anchorPoint: { id: 'anchorPoint', label: 'Anchor Point', iconName: 'Crosshair' },
    viewport: { id: 'viewport', label: 'Composition', iconName: 'Monitor' },
    effectsBrowser: { id: 'effectsBrowser', label: 'Effects & Presets', iconName: 'Sparkles' },
    timeline: { id: 'timeline', label: 'Timeline', iconName: 'Film' },
    renderQueue: { id: 'renderQueue', label: 'Render Queue', iconName: 'Layers' },
    mediaLibrary: { id: 'mediaLibrary', label: 'Media Library', iconName: 'Film' },
    soundEffects: { id: 'soundEffects', label: 'Sound Effects', iconName: 'Music' },
    gifs: { id: 'gifs', label: 'GIFs', iconName: 'Clapperboard' },
    clips: { id: 'clips', label: 'Video Clips', iconName: 'Video' },
    youtube: { id: 'youtube', label: 'YouTube', iconName: 'Youtube' },
};

export const DEFAULT_WORKSPACE_LAYOUT = {
    slots: {
        leftSlot: { tabs: ['assets'], activeTab: 'assets' },
        leftCenterSlot: { tabs: ['effectControls', 'character'], activeTab: 'effectControls' },
        centerSlot: { tabs: ['viewport'], activeTab: 'viewport' },
        rightSlot: { tabs: ['effectsBrowser', 'align', 'anchorPoint', 'mediaLibrary', 'youtube'], activeTab: 'effectsBrowser' },
        bottomSlot: { tabs: ['timeline'], activeTab: 'timeline' },
    },
    sizes: {
        leftWidth: 220,
        effectControlsWidth: 260,
        rightWidth: 240,
        timelineH: 220,
    },
    tabStyle: {
        preset: 'ae-dark',
        density: 'normal',
        showIcons: true,
        accentColor: '#007acc',
    }
};

const EASY_EASE_OUT_HANDLE = { x: 0.33, y: 0 };
const EASY_EASE_IN_HANDLE = { x: -0.33, y: 0 };
const LINEAR_OUT_HANDLE = { x: 0.33, y: 0.33 };
const DEFAULT_BOUNCE_PARAMS = { height: 1.0, gravity: 1.0, frequency: 8.0, maxBounces: 4 };

const withEasing = (keyframe, easingType) => {
    const next = { ...keyframe, easing: easingType };
    delete next.handleOut;
    delete next.handleIn;
    if (easingType === 'bounce' || easingType === 'elastic') {
        next.bounceParams = next.bounceParams || DEFAULT_BOUNCE_PARAMS;
    }
    return next;
};

const applyEasyEase = (sortedKeyframes, targetIds) => sortedKeyframes.map((k, i) => {
    const next = sortedKeyframes[i + 1];
    const isTarget = targetIds.has(k.id);
    const easesNextIn = next && targetIds.has(next.id);
    if (!isTarget && !easesNextIn) return k;
    if (isTarget) {
        return { ...k, easing: 'bezier', handleOut: { ...EASY_EASE_OUT_HANDLE }, handleIn: { ...EASY_EASE_IN_HANDLE } };
    }
    if (k.easing === 'bezier') return k;
    if (k.easing && k.easing !== 'linear') return k;
    return { ...k, easing: 'bezier', handleOut: { ...LINEAR_OUT_HANDLE } };
});

const WORKSPACE_STORAGE_KEY = 'easyeditor_workspace_layout_v4';
const LAYER_PANEL_WIDTH_STORAGE_KEY = 'easyeditor_timeline_layer_panel_width';
const TRACK_ROW_HEIGHT_STORAGE_KEY = 'easyeditor_timeline_track_row_height';
const TRACK_ROW_HEIGHTS = [24, 40, 64];
const DEFAULT_TRACK_ROW_HEIGHT = 40;

const loadTrackRowHeight = () => {
    try {
        const saved = Number(localStorage.getItem(TRACK_ROW_HEIGHT_STORAGE_KEY));
        return TRACK_ROW_HEIGHTS.includes(saved) ? saved : DEFAULT_TRACK_ROW_HEIGHT;
    } catch {
        return DEFAULT_TRACK_ROW_HEIGHT;
    }
};
const LAYER_PANEL_MIN_WIDTH = 390;
const LAYER_PANEL_MAX_WIDTH = 900;
const LAYER_PANEL_DEFAULT_WIDTH = 470;

const clampLayerPanelWidth = (width) => Math.round(Math.min(LAYER_PANEL_MAX_WIDTH, Math.max(LAYER_PANEL_MIN_WIDTH, Number(width) || LAYER_PANEL_DEFAULT_WIDTH)));

const loadLayerPanelWidth = () => {
    try {
        const saved = localStorage.getItem(LAYER_PANEL_WIDTH_STORAGE_KEY);
        return saved === null ? LAYER_PANEL_DEFAULT_WIDTH : clampLayerPanelWidth(saved);
    } catch {
        return LAYER_PANEL_DEFAULT_WIDTH;
    }
};

const mergeWorkspaceLayout = (parsed) => {
    if (!isPlainObject(parsed)) return DEFAULT_WORKSPACE_LAYOUT;
    const mergedSlots = { ...DEFAULT_WORKSPACE_LAYOUT.slots, ...(parsed.slots || {}) };

    const placedTabIds = new Set(Object.values(mergedSlots).flatMap(slot => slot?.tabs || []));
    Object.entries(DEFAULT_WORKSPACE_LAYOUT.slots).forEach(([slotKey, defaultSlot]) => {
        defaultSlot.tabs.forEach(tabId => {
            if (placedTabIds.has(tabId)) return;
            const existingSlot = mergedSlots[slotKey] || { tabs: [], activeTab: null };
            mergedSlots[slotKey] = {
                ...existingSlot,
                tabs: [...(existingSlot.tabs || []), tabId],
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
};

const loadSavedWorkspaceLayout = () => {
    try {
        const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
        if (!raw) return DEFAULT_WORKSPACE_LAYOUT;
        return mergeWorkspaceLayout(JSON.parse(raw));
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
    selectedMaskId: null,
    selectedEffect: null,
    clipboardEffects: null,
    clipboardMask: null,
    clipboardLayers: null,
    recentEffectIds: [],
    lastSavedAt: null,
    hasUnsavedChanges: false,
    saveError: false,
    rippleTrimEnabled: false,
    renderPresets: DEFAULT_RENDER_PRESETS,
    trackRowHeight: loadTrackRowHeight(),
    timelineLayerPanelWidth: loadLayerPanelWidth(),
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
    shortcuts: DEFAULT_SHORTCUTS,
    expandedGraphProps: [],
    activeTool: 'selection',
    setActiveTool: (tool) => set({ activeTool: tool }),
    toolMode: 'auto',
    setToolMode: (mode) => set({ toolMode: mode }),
    showAlpha: false,
    setShowAlpha: (val) => set(state => ({ showAlpha: typeof val === 'function' ? val(state.showAlpha) : val })),
    exportAlpha: false,
    setExportAlpha: (exportAlpha) => set({ exportAlpha }),

    renderQueue: [],
    startRenderCommand: false,
    stopRenderCommand: false,
    setStartRenderCommand: (val) => set({ startRenderCommand: val }),
    setStopRenderCommand: (val) => set({ stopRenderCommand: val }),
    addToRenderQueue: (item) => set((state) => {
        if (state.renderQueue.some(q => q.compId === item.compId && q.status !== 'done')) {
            return state;
        }
        const currentWorkArea = item.workArea || [...state.workArea];
        const lastSettings = {
            format: 'mp4',
            resScale: 1.0,
            bitrate: 10000000,
            qualityPreset: 'high',
            exportAlpha: false,
            fps: 30,
            ...readSavedExportSettings()
        };

        const newItem = {
            ...lastSettings,
            ...item,
            id: generateId('rq_'),
            status: 'queued',
            progress: 0,
            downloadUrl: null,
            downloadName: null,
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
    removeFromRenderQueue: (id) => set((state) => {
        state.renderQueue.filter(i => i.id === id).forEach(i => revokeMediaUrl(i.downloadUrl));
        return { renderQueue: state.renderQueue.filter(i => i.id !== id) };
    }),
    updateRenderQueueItem: (id, updates) => set((state) => {
        const settingUpdates = pickExportSettings(updates);
        if (Object.keys(settingUpdates).length > 0) {
            try {
                localStorage.setItem(EXPORT_SETTINGS_STORAGE_KEY, JSON.stringify({ ...readSavedExportSettings(), ...settingUpdates }));
            } catch (e) {
                console.warn("Failed to update last export settings:", e);
            }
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
    clearRenderQueue: () => set((state) => {
        state.renderQueue.forEach(i => revokeMediaUrl(i.downloadUrl));
        return { renderQueue: [] };
    }),
    openRenderQueue: () => {
        const state = get();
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
        return {
            past: newPast,
            future: [currentEntry, ...state.future],
            assets: previousAssets,
            hasUnsavedChanges: true,
            ...buildValidatedSelection(state, previousAssets)
        };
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
        return {
            past: [...state.past, currentEntry],
            future: newFuture,
            assets: nextAssets,
            hasUnsavedChanges: true,
            ...buildValidatedSelection(state, nextAssets)
        };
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

    setStatusMessage: (msg) => set({ statusMessage: msg }),
    setAssets: (assets) => set({ assets }),
    addAsset: (asset, { skipHistory = false } = {}) => get().addAssets([asset], { skipHistory, historyLabel: 'Add Asset' }),

    addAssets: (newAssets, { skipHistory = false, historyLabel = 'Add Assets' } = {}) => {
        if (newAssets.length === 0) return;
        if (!skipHistory) get().commitHistory(historyLabel);
        set((state) => ({ assets: [...state.assets, ...newAssets] }));
    },

    addAssetToTimelineAtPlayhead: (assetId, { skipHistory = false } = {}) => {
        const { assets, getActiveComposition, updateActiveComposition, currentTime, commitHistory } = get();
        const comp = getActiveComposition();
        const asset = assets.find(a => a.id === assetId);
        if (!comp || !asset) return;

        if (!skipHistory) commitHistory('Add Clip');

        const newTrack = createMediaLayer(comp, asset, currentTime);
        updateActiveComposition(c => ({ ...c, tracks: [newTrack, ...(c.tracks || [])] }));
        get().setStatusMessage(`Added to timeline: ${asset.name}`);
    },

    updateAsset: (id, updates) => {
        get().commitHistory('Update Asset');
        set(state => ({ assets: state.assets.map(a => a.id === id ? { ...a, ...updates } : a) }));
    },

    deleteAsset: (id) => {
        if (!get().assets.some(a => a.id === id)) return;
        get().commitHistory('Delete Asset');
        set((state) => {
            const assets = state.assets
                .filter(a => a.id !== id)
                .map(a => removeAssetReferences(a, id));
            return { assets, ...buildValidatedSelection(state, assets) };
        });
    },

    setEditingCompId: (id) => set({ editingCompId: id, showCompModal: !!id }),
    setSelectedKeyframes: (kfs) => set({ selectedKeyframes: kfs }),
    setShowGraphEditor: (show) => set({ showGraphEditor: show }),
    setActiveCompositionId: (id) => set((state) => {
        const comp = state.assets.find(a => a.id === id);
        return {
            activeCompositionId: id,
            openCompositions: state.openCompositions.includes(id) ? state.openCompositions : [...state.openCompositions, id],
            ...(comp ? { workArea: getCompWorkArea(comp) } : {})
        };
    }),
    closeComposition: (id) => set((state) => {
        const newOpen = state.openCompositions.filter(c => c !== id);
        const nextActiveId = state.activeCompositionId === id
            ? (newOpen.length > 0 ? newOpen[newOpen.length - 1] : null)
            : state.activeCompositionId;
        const nextComp = state.assets.find(a => a.id === nextActiveId);
        return {
            openCompositions: newOpen,
            activeCompositionId: nextActiveId,
            ...(nextComp ? { workArea: getCompWorkArea(nextComp) } : {})
        };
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
    setSelectedMaskId: (maskId) => set({ selectedMaskId: maskId }),
    setSelectedTrack: (id) => set((state) => {
        const ids = id ? [id] : [];
        return {
            selectedTrack: id,
            selectedTrackIds: ids,
            selectedMaskId: null,
            selectedEffect: null,
            ...getCaptionSelectionPatch(state, ids)
        };
    }),
    selectTrackOnly: (id) => set((state) => {
        const ids = id ? [id] : [];
        return {
            selectedTrack: id,
            selectedTrackIds: ids,
            selectedMaskId: null,
            selectedEffect: null,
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
            selectedMaskId: null,
            selectedEffect: null,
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
                selectedMaskId: null,
                selectedEffect: null,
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
            selectedMaskId: null,
            selectedEffect: null,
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
            selectedEffect: null,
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
                    c.start = c.start - minStart;
                });
                shiftTrackKeyframeTimes(clonedTrack, -minStart);
            });
        }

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
    setTrackRowHeight: (height) => {
        const next = TRACK_ROW_HEIGHTS.includes(height) ? height : DEFAULT_TRACK_ROW_HEIGHT;
        set({ trackRowHeight: next });
        try {
            localStorage.setItem(TRACK_ROW_HEIGHT_STORAGE_KEY, String(next));
        } catch (e) {
            console.warn("Failed to save timeline row height:", e);
        }
    },
    setTimelineLayerPanelWidth: (width) => {
        const next = clampLayerPanelWidth(width);
        set({ timelineLayerPanelWidth: next });
        try {
            localStorage.setItem(LAYER_PANEL_WIDTH_STORAGE_KEY, String(next));
        } catch (e) {
            console.warn("Failed to save timeline layer panel width:", e);
        }
    },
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
    resetLayerTransforms: (trackIds) => {
        const comp = get().getActiveComposition();
        const ids = new Set(trackIds || []);
        const targets = (comp?.tracks || []).filter(t => ids.has(t.id) && t.type !== 'audio');
        if (targets.length === 0) {
            get().setStatusMessage('Select a layer to reset');
            return;
        }
        get().commitHistory(targets.length > 1 ? 'Reset Transforms' : 'Reset Transform');
        get().updateActiveComposition(current => ({
            ...current,
            tracks: current.tracks.map(t => targets.some(target => target.id === t.id) ? resetTrackTransform(t, current) : t)
        }));
        get().setStatusMessage(targets.length > 1 ? `Reset transform on ${targets.length} layers` : 'Reset transform');
    },
    resetLayerEffects: (trackIds, instanceIds = null) => {
        const comp = get().getActiveComposition();
        const ids = new Set(trackIds || []);
        const wanted = instanceIds ? new Set(instanceIds.map(String)) : null;
        const targets = (comp?.tracks || []).filter(t => ids.has(t.id) && (t.effects || []).some(e => !wanted || wanted.has(String(e.instanceId))));
        if (targets.length === 0) {
            get().setStatusMessage('No effects to reset');
            return;
        }
        get().commitHistory(instanceIds?.length === 1 ? 'Reset Effect' : 'Reset Effects');
        get().updateActiveComposition(current => ({
            ...current,
            tracks: current.tracks.map(t => targets.some(target => target.id === t.id) ? resetTrackEffects(t, instanceIds) : t)
        }));
        get().setStatusMessage(instanceIds?.length === 1 ? 'Reset effect to default values' : 'Reset effects to default values');
    },
    selectEffect: (trackId, instanceId) => set({ selectedEffect: trackId && instanceId ? { trackId, instanceId: String(instanceId) } : null }),
    copyTrackEffects: (trackId, instanceIds = null) => {
        const activeComp = get().getActiveComposition();
        if (!activeComp) return;
        const targetId = trackId || get().selectedTrack;
        const track = activeComp.tracks?.find(t => t.id === targetId);
        const clipboard = buildEffectClipboard(track, instanceIds);
        const { effects } = clipboard;
        if (effects.length === 0) {
            get().setStatusMessage('No effects to copy');
            return;
        }

        set({ clipboardEffects: clipboard, clipboardLayers: null, clipboardMask: null });
        get().setStatusMessage(effects.length > 1 ? `Copied ${effects.length} effects` : `Copied effect: ${effects[0].name}`);
    },
    duplicateSelectedLayers: () => {
        const { selectedTrackIds, selectedTrack, getActiveComposition, updateActiveComposition, commitHistory, setStatusMessage } = get();
        const tracks = getActiveComposition()?.tracks || [];
        const requestedIds = (selectedTrackIds && selectedTrackIds.length > 0) ? selectedTrackIds : [selectedTrack].filter(Boolean);
        const sources = tracks.filter(t => requestedIds.includes(t.id));
        if (sources.length === 0) {
            setStatusMessage('Select a layer to duplicate');
            return;
        }

        const copiesBySourceId = new Map(sources.map(source => [source.id, cloneTrackWithNewIds(source)]));
        copiesBySourceId.forEach(copy => {
            if (copiesBySourceId.has(copy.parentId)) copy.parentId = copiesBySourceId.get(copy.parentId).id;
        });

        commitHistory(sources.length > 1 ? 'Duplicate Layers' : 'Duplicate Layer');
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.flatMap(t => copiesBySourceId.has(t.id) ? [copiesBySourceId.get(t.id), t] : [t])
        }));
        get().setSelectedTrackIds([...copiesBySourceId.values()].map(copy => copy.id));
        setStatusMessage(sources.length > 1 ? `Duplicated ${sources.length} layers` : 'Duplicated layer');
    },
    copySelectedLayers: () => {
        const { selectedTrackIds, selectedTrack, getActiveComposition, setStatusMessage } = get();
        const requestedIds = (selectedTrackIds && selectedTrackIds.length > 0) ? selectedTrackIds : [selectedTrack].filter(Boolean);
        const sources = (getActiveComposition()?.tracks || []).filter(t => requestedIds.includes(t.id));
        if (sources.length === 0) {
            setStatusMessage('Select a layer to copy');
            return;
        }
        set({ clipboardLayers: JSON.parse(JSON.stringify(sources)), clipboardMask: null, clipboardEffects: null });
        setStatusMessage(sources.length > 1 ? `Copied ${sources.length} layers` : 'Copied layer');
    },
    pasteLayers: () => {
        const { clipboardLayers, selectedTrackIds, selectedTrack, getActiveComposition, updateActiveComposition, commitHistory, setStatusMessage, assets } = get();
        const comp = getActiveComposition();
        if (!comp) return;
        if (!clipboardLayers?.length) {
            setStatusMessage('No layers in clipboard to paste');
            return;
        }
        const { layers, skipped } = prepareLayersForPaste(clipboardLayers, comp, assets);
        if (layers.length === 0) {
            setStatusMessage('Nothing to paste: the copied layers would nest this composition in itself or their media was deleted');
            return;
        }
        const tracks = comp.tracks || [];
        const requestedIds = (selectedTrackIds && selectedTrackIds.length > 0) ? selectedTrackIds : [selectedTrack].filter(Boolean);
        const selectedIndexes = requestedIds.map(id => tracks.findIndex(t => t.id === id)).filter(index => index >= 0);
        const insertAt = selectedIndexes.length ? Math.min(...selectedIndexes) : 0;

        commitHistory(layers.length > 1 ? 'Paste Layers' : 'Paste Layer');
        updateActiveComposition(current => {
            const currentTracks = current.tracks || [];
            return { ...current, tracks: [...currentTracks.slice(0, insertAt), ...layers, ...currentTracks.slice(insertAt)] };
        });
        get().setSelectedTrackIds(layers.map(layer => layer.id));
        const pastedLabel = layers.length > 1 ? `Pasted ${layers.length} layers` : 'Pasted layer';
        setStatusMessage(skipped ? `${pastedLabel}, skipped ${skipped} that could not be pasted here` : pastedLabel);
    },
    copyMask: (trackId) => {
        const tracks = get().getActiveComposition()?.tracks || [];
        const { selectedMaskId } = get();
        const track = trackId
            ? tracks.find(t => t.id === trackId)
            : tracks.find(t => t.masks?.some(m => m.id === selectedMaskId));
        const masks = track?.masks || [];
        const mask = masks.find(m => m.id === selectedMaskId) || masks[masks.length - 1];
        if (!mask) {
            get().setStatusMessage('Select a mask to copy');
            return;
        }
        const properties = {};
        getMaskProperties(mask).forEach(({ suffix }) => {
            const prop = track.transform?.[getMaskPropKey(mask.id, suffix)];
            if (prop !== undefined) properties[suffix] = JSON.parse(JSON.stringify(prop));
        });
        set({ clipboardMask: { mask: JSON.parse(JSON.stringify(mask)), properties }, clipboardLayers: null, clipboardEffects: null });
        get().setStatusMessage('Copied mask');
    },
    pasteMask: (targetTrackId) => {
        const clipboard = get().clipboardMask;
        if (!clipboard) {
            get().setStatusMessage('No mask in clipboard to paste');
            return;
        }
        const tracks = get().getActiveComposition()?.tracks || [];
        const selectedTrackIds = get().selectedTrackIds || [];
        const requestedIds = targetTrackId && !selectedTrackIds.includes(targetTrackId)
            ? [targetTrackId]
            : (selectedTrackIds.length > 0 ? selectedTrackIds : [get().selectedTrack].filter(Boolean));
        const targetIds = requestedIds.filter(id => tracks.some(t => t.id === id && !t.locked));
        if (targetIds.length === 0) {
            get().setStatusMessage('Select an unlocked layer to paste the mask on');
            return;
        }

        get().commitHistory('Paste Mask');
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (!targetIds.includes(t.id)) return t;
                const mask = { ...JSON.parse(JSON.stringify(clipboard.mask)), id: generateId('mask_') };
                const maskTransform = {};
                Object.entries(clipboard.properties).forEach(([suffix, prop]) => {
                    maskTransform[getMaskPropKey(mask.id, suffix)] = JSON.parse(JSON.stringify(prop));
                });
                regenerateTrackKeyframeIds({ transform: maskTransform });
                return ensureMaskProperties({ ...t, masks: [...(t.masks || []), mask], transform: { ...(t.transform || {}), ...maskTransform } }, mask);
            })
        }));

        if (targetIds.length === 1 && get().selectedTrack !== targetIds[0]) get().setSelectedTrack(targetIds[0]);
        get().setStatusMessage(targetIds.length > 1 ? `Pasted mask on ${targetIds.length} layers` : 'Pasted mask');
    },
    pasteTrackEffects: (targetTrackId, { onlyTarget = false } = {}) => {
        const clipboard = get().clipboardEffects;
        if (!clipboard?.effects?.length) {
            get().setStatusMessage('No effects in clipboard to paste');
            return;
        }

        const selectedTrackIds = get().selectedTrackIds || [];
        const targetIds = targetTrackId
            ? (!onlyTarget && selectedTrackIds.includes(targetTrackId) && selectedTrackIds.length > 1 ? selectedTrackIds : [targetTrackId])
            : (selectedTrackIds.length > 0 ? selectedTrackIds : [get().selectedTrack].filter(Boolean));
        const targets = (get().getActiveComposition()?.tracks || []).filter(t => targetIds.includes(t.id));
        if (targets.length === 0) {
            get().setStatusMessage('Select a layer to paste effects onto');
            return;
        }

        const results = new Map(targets.map(t => [t.id, applyEffectClipboard(t, clipboard)]));
        const pastedCount = [...results.values()].reduce((sum, result) => sum + result.pasted.length, 0);
        const skippedCount = [...results.values()].reduce((sum, result) => sum + result.skipped, 0);
        if (pastedCount === 0) {
            get().setStatusMessage('Those effects do not work on the selected layer type');
            return;
        }

        get().commitHistory(pastedCount > 1 ? 'Paste Effects' : 'Paste Effect');
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => results.get(t.id)?.pasted.length ? results.get(t.id).track : t)
        }));

        const pastedLabel = pastedCount > 1 ? `Pasted ${pastedCount} effects` : 'Pasted effect';
        get().setStatusMessage(skippedCount > 0 ? `${pastedLabel}, skipped ${skippedCount} that do not fit the layer type` : pastedLabel);
    },
    setIsPlaying: (isPlaying) => set({ isPlaying, lastTimeUpdate: performance.now() }),
    playFromStart: () => set(state => ({
        currentTime: Math.max(0, state.workArea?.[0] ?? 0),
        isPlaying: true,
        lastTimeUpdate: performance.now()
    })),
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
            const exportEnd = Math.max(workEnd, activeComp?.duration || 0);
            if (newTime > exportEnd) newTime = exportEnd;
        }

        return { currentTime: newTime, lastTimeUpdate: now };
    }),
    setDrag: (drag) => set({ drag }),
    setContextMenu: (menu) => set({ contextMenu: menu }),
    setShowImportModal: (show) => set({ showImportModal: show }),
    setWorkArea: (start, end) => set(state => withActiveCompWorkArea(state, [start, end])),
    setWorkAreaStart: () => set(state => {
        const time = state.currentTime;
        const end = Math.max(time + 0.1, state.workArea[1]);
        return withActiveCompWorkArea(state, [time, end]);
    }),
    setWorkAreaEnd: () => set(state => {
        const time = state.currentTime;
        const start = Math.min(time - 0.1, state.workArea[0]);
        return withActiveCompWorkArea(state, [Math.max(0, start), time]);
    }),
    
    isExporting: false,
    exportProgress: 0,
    setIsExporting: (isExporting) => set({ isExporting }),
    setExportProgress: (progress) => set({ exportProgress: progress }),

    setShowCompModal: (show) => set(() => {
        if (!show) return { showCompModal: false, editingCompId: null };
        return { showCompModal: true };
    }),

    setShowShortcutsModal: (show) => set({ showShortcutsModal: show }),

    showCaptionStudio: false,
    captionStudioSourceTrackId: null,
    captionStudioActiveTab: 'generate',
    captionStudioSelectedSegmentIds: [],
    captionStudioLastGroupId: null,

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
            exportAlpha: !!settings.exportAlpha,
            metadata: reusableMetadata(settings.metadata)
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
        get().pruneEmptyTracks();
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
                const newTransform = t.transform ? { ...t.transform } : {};

                if (['fontSize', 'tracking', 'lineHeight', 'strokeWidth'].includes(prop)) {
                    newTransform[prop] = applyPropertyValueAtTime(newTransform[prop], value, currentTime);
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
                const newProp = applyPropertyValueAtTime(t.transform?.[key], value, currentTime);
                return { ...t, transform: { ...t.transform, [key]: newProp } };
            })
        }));
    },
    
    addTrackEffect: (trackId, effect, options = {}) => {
        const comp = get().getActiveComposition();
        if (!effect || !comp?.tracks?.some(t => t.id === trackId)) return;
        if (!options.skipHistory) {
            get().commitHistory('Add Effect');
        }
        const controls = Array.isArray(effect.controls) ? effect.controls : [];

        if (effect && effect.id) {
            const currentRecent = get().recentEffectIds || [];
            const updatedRecent = [effect.id, ...currentRecent.filter(id => id !== effect.id)].slice(0, 8);
            set({ recentEffectIds: updatedRecent });
        }

        const cleanEffect = {
            id: effect.id,
            name: effect.name,
            category: effect.category,
            instanceId: effect.instanceId,
            controls: JSON.parse(JSON.stringify(controls))
        };
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const existingEffects = Array.isArray(t.effects) ? t.effects : [];
                    const newEffects = [...existingEffects, cleanEffect];
                    const newTransform = { ...t.transform };
                    controls.forEach(ctrl => {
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

    psdImportFile: null,
    setPsdImportFile: (file) => set({ psdImportFile: file }),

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

        const isCurrentlyOn = (prop === 'visible' || prop === 'audioEnabled')
            ? (targetTrack[prop] !== false)
            : !!targetTrack[prop];

        const nextVal = !isCurrentlyOn;
        const targetIds = isMulti ? selectedTrackIds : [trackId];

        if (prop !== 'expanded') get().commitHistory(prop === 'threeD' ? 'Toggle 3D Layer' : `Toggle Layer ${prop}`);
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (targetIds.includes(t.id)) {
                    if (prop === 'expanded') {
                        return { ...t, expanded: nextVal, visibleProps: [] };
                    }
                    if (prop === 'threeD' && nextVal) {
                        return { ...t, threeD: true, transform: withThreeDProperties(t.transform) };
                    }
                    return { ...t, [prop]: nextVal };
                }
                return t;
            })
        }));
    },

    updateTrackProperty: (trackId, prop, value) => {
        const track = get().getActiveComposition()?.tracks?.find(t => t.id === trackId);
        if (!track || track[prop] === value) return;
        if (prop !== 'expanded') get().commitHistory(`Change Layer ${prop}`);
        get().updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => t.id === trackId ? { ...t, [prop]: value } : t)
        }));
    },

    addKeyframe: (trackId, propKey, value) => {
        const comp = get().getActiveComposition();
        if (!comp || !comp.tracks?.some(t => t.id === trackId)) return;
        get().commitHistory('Add Keyframe');
        const { currentTime, updateActiveComposition } = get();
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const newProp = toPropertyObject(t.transform?.[propKey], value);
                    const time = currentTime;

                    const newKeyframe = {
                        id: generateId('k'),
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
        const fallbackValue = KEYFRAMEABLE_FALLBACKS[propKey];
        if (comp?.tracks?.find(t => t.id === trackId)?.transform?.[propKey] === undefined && fallbackValue === undefined) return;
        get().commitHistory('Toggle Keyframe');
        const { currentTime, updateActiveComposition } = get();
        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                if (t.id === trackId) {
                    const newProp = toPropertyObject(t.transform?.[propKey], fallbackValue);
                    const time = currentTime;
                    const existingIdx = findKeyframeIndexAtTime(newProp.keyframes, time);

                    if (existingIdx >= 0) {
                        newProp.keyframes = newProp.keyframes.filter((_, i) => i !== existingIdx);
                    } else {
                        const valAtTime = getInterpolatedValue(newProp, time);
                        newProp.keyframes = [...newProp.keyframes, {
                            id: generateId('k'), time: time, value: Array.isArray(valAtTime) ? [...valAtTime] : valAtTime, easing: 'linear'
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
        if (!comp || !comp.tracks || draggedIndex < 0 || targetIndex < 0 || draggedIndex >= comp.tracks.length || targetIndex > comp.tracks.length) return;

        const draggedId = comp.tracks[draggedIndex].id;
        const isDropAtEnd = targetIndex === comp.tracks.length;
        const targetId = isDropAtEnd ? null : comp.tracks[targetIndex].id;
        const selectedIds = get().selectedTrackIds || [];
        const movingIds = new Set(selectedIds.length > 1 && selectedIds.includes(draggedId) ? selectedIds : [draggedId]);
        if (targetId && movingIds.has(targetId)) return;

        get().commitHistory(movingIds.size > 1 ? 'Reorder Layers' : 'Reorder Tracks');
        set(state => {
            if (!state.activeCompositionId) return state;
            const comp = state.assets.find(a => a.id === state.activeCompositionId);
            if (!comp) return state;
            const allTracks = comp.tracks || [];
            const movingBlock = allTracks.filter(t => movingIds.has(t.id));
            const remaining = allTracks.filter(t => !movingIds.has(t.id));
            const insertAt = isDropAtEnd ? remaining.length : remaining.findIndex(t => t.id === targetId) + (targetIndex > draggedIndex ? 1 : 0);
            const tracks = [...remaining.slice(0, insertAt), ...movingBlock, ...remaining.slice(insertAt)];
            return { assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks } : a) };
        })
    },

    moveClip: (oldTrackId, clipId, newTrackId, newStart, shiftedTransform = null) => set(state => {
        if (!state.activeCompositionId) return state;
        const comp = state.assets.find(a => a.id === state.activeCompositionId);
        if (!comp) return state;

        const newTracks = JSON.parse(JSON.stringify(comp.tracks));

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
        newTrack.clips = [...(newTrack.clips || []), clip];

        return { assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks: newTracks } : a) };
    }),

    pruneEmptyTracks: () => set(state => {
        const comp = state.assets.find(a => a.id === state.activeCompositionId);
        if (!comp || !Array.isArray(comp.tracks)) return state;
        const { tracks, removedIds } = removeEmptyTracks(comp.tracks);
        if (removedIds.size === 0) return state;
        const remainingSelection = state.selectedTrackIds.filter(id => !removedIds.has(id));
        return {
            assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks } : a),
            selectedTrack: removedIds.has(state.selectedTrack) ? (remainingSelection[0] ?? null) : state.selectedTrack,
            selectedTrackIds: remainingSelection,
            selectedClip: state.selectedClip && removedIds.has(state.selectedClip.trackId) ? null : state.selectedClip,
        };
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

        const newTrack = JSON.parse(JSON.stringify(oldTrack));
        newTrack.id = generateId('t');
        newTrack.name = oldTrack.name + ' (Moved)';
        newTrack.color = getRandomLightHex();
        newTrack.clips = [clip];
        newTrack.parentId = oldTrack.parentId ?? null;
        if (shiftedTransform) newTrack.transform = JSON.parse(JSON.stringify(shiftedTransform));
        regenerateTrackKeyframeIds(newTrack);

        newTracks.push(newTrack);

        return {
            assets: state.assets.map(a => a.id === comp.id ? { ...a, tracks: newTracks } : a),
            selectedTrack: newTrack.id,
            selectedTrackIds: [newTrack.id],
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
    setKeyframeEasing: (easingType, { skipHistory = false } = {}) => {
        const { selectedKeyframes, selectedTrack, activeCompositionId, assets, updateActiveComposition } = get();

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

        if (!skipHistory) get().commitHistory('Change Keyframe Easing');

        const isTargetKeyframe = (trackId, propKey, keyframeId) => selectedKeyframes.length > 0
            ? selectedKeyframes.some(sk => sk.trackId === trackId && sk.propKey === propKey && sk.keyframeId === keyframeId)
            : selectedTrack === trackId;

        updateActiveComposition(comp => ({
            ...comp,
            tracks: comp.tracks.map(t => {
                let trackUpdated = false;
                const newTransform = { ...t.transform };
                Object.keys(newTransform).forEach(propKey => {
                    const keyframes = newTransform[propKey]?.keyframes;
                    if (!Array.isArray(keyframes) || keyframes.length === 0) return;
                    const sorted = [...keyframes].sort((a, b) => a.time - b.time);
                    const targetIds = new Set(sorted.filter(k => isTargetKeyframe(t.id, propKey, k.id)).map(k => k.id));
                    if (targetIds.size === 0) return;
                    trackUpdated = true;
                    const updated = easingType === 'bezier'
                        ? applyEasyEase(sorted, targetIds)
                        : sorted.map(k => targetIds.has(k.id) ? withEasing(k, easingType) : k);
                    newTransform[propKey] = { ...newTransform[propKey], keyframes: updated };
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
        const { selectedKeyframes, selectedTrack, selectedTrackIds, selectedClip, selectedAsset, deleteSelectedKeyframes, deleteAsset, updateActiveComposition, getActiveComposition, commitHistory, setStatusMessage } = get();

        if (selectedKeyframes.length > 0) { deleteSelectedKeyframes(); return; }

        const tracks = getActiveComposition()?.tracks || [];

        const { selectedMaskId } = get();
        const maskTrack = selectedMaskId ? tracks.find(t => t.masks?.some(m => m.id === selectedMaskId)) : null;
        if (maskTrack) {
            if (maskTrack.locked) { setStatusMessage('Cannot delete a mask on a locked layer'); return; }
            commitHistory('Delete Mask');
            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => t.id === maskTrack.id ? detachMask({ ...t, transform: { ...t.transform } }, selectedMaskId) : t)
            }));
            set({ selectedMaskId: null });
            return;
        }

        if (selectedClip) {
            const clipTrack = tracks.find(t => t.clips?.some(c => c.id === selectedClip.clipId));
            const clip = clipTrack?.clips.find(c => c.id === selectedClip.clipId);
            if (!clipTrack || !clip) { set({ selectedClip: null }); return; }
            if (clipTrack.locked || clip.locked) { setStatusMessage('Cannot delete a clip on a locked layer'); return; }
            commitHistory('Delete Clip');
            updateActiveComposition(comp => ({
                ...comp,
                tracks: comp.tracks.map(t => t.id === clipTrack.id ? { ...t, clips: t.clips.filter(c => c.id !== clip.id) } : t)
            }));
            set({ selectedClip: null });
            get().pruneEmptyTracks();
            return;
        }

        const requestedIds = (selectedTrackIds && selectedTrackIds.length > 0) ? selectedTrackIds : (selectedTrack ? [selectedTrack] : []);
        const requestedTracks = tracks.filter(t => requestedIds.includes(t.id));
        if (requestedTracks.length > 0) {
            const deletableIds = new Set(requestedTracks.filter(t => !t.locked).map(t => t.id));
            if (deletableIds.size === 0) { setStatusMessage('Cannot delete locked layers'); return; }
            commitHistory(deletableIds.size > 1 ? 'Delete Layers' : 'Delete Layer');
            updateActiveComposition(comp => ({
                ...comp,
                tracks: clearOrphanedParents(comp.tracks.filter(t => !deletableIds.has(t.id)), deletableIds)
            }));
            set(state => {
                const remainingIds = (state.selectedTrackIds || []).filter(id => !deletableIds.has(id));
                return {
                    selectedTrackIds: remainingIds,
                    selectedTrack: remainingIds[remainingIds.length - 1] || null,
                    selectedClip: null
                };
            });
            return;
        }

        if (selectedAsset) deleteAsset(selectedAsset);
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
                newTrack.id = generateId('t');
                newTrack.name = track.name + ' (Split)';
                newTrack.color = getRandomLightHex();
                regenerateTrackKeyframeIds(newTrack);

                const newDuration = currentTime - clip.start;
                const oldSourceOffset = clip.sourceOffset || 0;
                const isReversed = track.reverse === true;

                const secondHalfClip = JSON.parse(JSON.stringify(clip));
                secondHalfClip.id = generateId('c');
                secondHalfClip.start = currentTime;
                secondHalfClip.duration = clipEnd - currentTime;
                const secondHalfSourceLength = resolveClipSourceTime(track.transform, { ...secondHalfClip, sourceOffset: 0 }, clipEnd, false);
                secondHalfClip.sourceOffset = isReversed
                    ? oldSourceOffset
                    : resolveClipSourceTime(track.transform, clip, currentTime, false);
                newTrack.clips = [secondHalfClip];

                const firstHalfSourceOffset = isReversed ? oldSourceOffset + secondHalfSourceLength : oldSourceOffset;
                const updatedClips = track.clips.map((c, idx) =>
                    idx === clipIndex ? { ...c, duration: newDuration, sourceOffset: firstHalfSourceOffset } : c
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
    loadProjectState: (projectData) => {
        const state = get();
        const data = isPlainObject(projectData?.data) ? projectData.data : {};
        const projectName = typeof projectData?.name === 'string' && projectData.name ? projectData.name : 'Untitled Project';
        const base = buildProjectResetState(projectData?.id || generateProjectId(), projectName);
        const assets = sanitizeLoadedAssets(data.assets);
        const selection = buildValidatedSelection({
            ...base,
            openCompositions: Array.isArray(data.openCompositions) ? data.openCompositions : [],
            activeCompositionId: data.activeCompositionId ?? null,
            workArea: isValidWorkArea(data.workArea) ? data.workArea : base.workArea
        }, assets);

        cancelPendingAutosave();
        releaseProjectResources(state);
        set({
            ...base,
            ...selection,
            lastSavedAt: Date.now(),
            assets,
            zoom: Number.isFinite(data.zoom) ? data.zoom : base.zoom,
            collapsedGroups: isPlainObject(data.collapsedGroups) ? data.collapsedGroups : base.collapsedGroups,
            shortcuts: { ...DEFAULT_SHORTCUTS, ...(isPlainObject(data.shortcuts) ? data.shortcuts : {}) },
            accentColor: typeof data.accentColor === 'string' ? data.accentColor : state.accentColor,
            whisperModel: typeof data.whisperModel === 'string' ? data.whisperModel : state.whisperModel,
            renderPresets: mergeRenderPresets(data.renderPresets),
            workspaceLayout: isPlainObject(data.workspaceLayout) ? mergeWorkspaceLayout(data.workspaceLayout) : state.workspaceLayout,
            renderQueue: sanitizeLoadedRenderQueue(data.renderQueue)
        });
    },
    resetProjectState: (id, name) => {
        cancelPendingAutosave();
        releaseProjectResources(get());
        set(buildProjectResetState(id, name));
    },
    deleteOpenProject: async () => {
        const { projectId, projectName } = get();
        if (!projectId) return;
        cancelPendingAutosave();
        try {
            await deleteProject(projectId);
        } catch (err) {
            console.error('Failed to delete project:', err);
            get().addToast(`Could not delete "${projectName}" from local storage.`, 'error', 'Delete Failed');
            return;
        }
        get().resetProjectState(null, 'Untitled Project');
        get().addToast(`Project "${projectName}" deleted successfully.`, 'info', 'Project Deleted');
    }
}));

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

    cancelPendingAutosave();
    if (!state.projectId || autosaveSuspended) return;

    saveTimeout = setTimeout(() => {
        saveTimeout = null;
        const currentId = state.projectId;
        const { assets, openCompositions, activeCompositionId, workArea, zoom, workspaceLayout, renderQueue, collapsedGroups, shortcuts, accentColor, whisperModel, renderPresets } = state;
        saveProjectToLocal(currentId, state.projectName || 'Untitled Project', {
            assets, openCompositions, activeCompositionId, workArea, zoom,
            workspaceLayout, renderQueue, collapsedGroups, shortcuts, accentColor, whisperModel, renderPresets
        }).then(() => {
            if (useStore.getState().projectId !== currentId) return;
            useStore.setState({ hasUnsavedChanges: false, lastSavedAt: Date.now(), saveError: false });
        }).catch(err => {
            console.error("Auto-save failed:", err);
            const current = useStore.getState();
            if (current.projectId !== currentId || current.saveError) return;
            useStore.setState({ saveError: true });
            current.addToast('Failed to save your project. Your changes may be lost if you close this tab.', 'error', 'Autosave Failed');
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