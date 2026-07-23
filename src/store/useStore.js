import { create } from 'zustand'

const useStore = create((set, get) => ({
  assets: [],
  openCompositions: [],
  activeCompositionId: null,
  selectedAsset: null,
  selectedClip: null,
  selectedTrack: null,
  currentTime: 0,
  workArea: [0, 10], // [start, end] in seconds
  zoom: 100, // Pixels per second
  isPlaying: false,
  drag: null,
  statusMessage: 'Ready',
  showImportModal: false,
  showCompModal: false,
  lastTimeUpdate: 0,
  selectedKeyframes: [],
  contextMenu: null,
  showShortcutsModal: false,
  shortcuts: { playPause: 'Space', nextKeyframe: 'KeyK', prevKeyframe: 'KeyJ', easyEase: 'F9', deleteKeyframes: 'Delete', revealPosition: 'KeyP', revealScale: 'KeyS', revealRotation: 'KeyR', revealOpacity: 'KeyT', revealAnimated: 'KeyU' },
  expandedGraphProps: [], // Array of "trackId-propKey"

  // Actions
  setStatusMessage: (msg) => set({ statusMessage: msg }),
  setAssets: (assets) => set({ assets }),
  addAsset: (asset) => set((state) => ({ assets: [...state.assets, asset] })),
  removeAsset: (id) => set((state) => ({
      assets: state.assets.filter(a => a.id !== id),
      activeCompositionId: state.activeCompositionId === id ? null : state.activeCompositionId,
      selectedAsset: state.selectedAsset === id ? null : state.selectedAsset,
      openCompositions: state.openCompositions.filter(c => c !== id)
  })),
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
      if (activeComp && newTime >= activeComp.duration) {
          newTime = 0; // loop or stop
      }
      return { currentTime: newTime, lastTimeUpdate: now };
  }),
  setDrag: (drag) => set({ drag }),
  setContextMenu: (menu) => set({ contextMenu: menu }),
  setShowImportModal: (show) => set({ showImportModal: show }),
  setWorkArea: (start, end) => set({ workArea: [start, end] }),
  setShowCompModal: (show) => set({ showCompModal: show }),
  setShowShortcutsModal: (show) => set({ showShortcutsModal: show }),
  updateShortcut: (action, code) => set(state => ({ shortcuts: { ...state.shortcuts, [action]: code } })),
  toggleGraphProp: (trackId, propKey, idx = null) => set(state => {
      const id = `${trackId}-${propKey}-${idx}`;
      if (state.expandedGraphProps.includes(id)) {
          return { expandedGraphProps: state.expandedGraphProps.filter(x => x !== id) };
      } else {
          return { expandedGraphProps: [...state.expandedGraphProps, id] };
      }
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
                    if (kf.time > currentTime + 0.01 && kf.time < nextTime) {
                        nextTime = kf.time;
                    }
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
                    if (kf.time < currentTime - 0.01 && kf.time > prevTime) {
                        prevTime = kf.time;
                    }
                });
            }
        });
    });

    if (prevTime !== -Infinity) setCurrentTime(prevTime);
  },

  setKeyframeEasing: (easingType) => {
      const { selectedKeyframes, updateActiveComposition } = get();
      updateActiveComposition(comp => ({
          ...comp,
          tracks: comp.tracks.map(t => {
              let trackUpdated = false;
              const newTransform = { ...t.transform };
              
              Object.keys(newTransform).forEach(propKey => {
                  if (newTransform[propKey] && newTransform[propKey].keyframes) {
                      const newKeyframes = newTransform[propKey].keyframes.map(k => {
                          if (selectedKeyframes.some(sk => sk.trackId === t.id && sk.propKey === propKey && sk.keyframeId === k.id)) {
                              trackUpdated = true;
                              const newKf = { ...k, easing: easingType };
                              if (easingType === 'bezier') {
                                  newKf.handleOut = newKf.handleOut || { x: 0.33, y: 0 };
                                  newKf.handleIn = newKf.handleIn || { x: -0.33, y: 0 };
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

  deleteSelectedKeyframes: () => {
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
                      if (newVisible.length === 0) return t; // Do nothing if no animated props
                  } else {
                      // Toggle logic: if already showing exactly this property, close it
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

  // Computed / Helper
  getActiveComposition: () => {
    const { activeCompositionId, assets } = get();
    if (!activeCompositionId) return null;
    return assets.find(a => a.id === activeCompositionId) || null;
  },
  updateActiveComposition: (updater) => set((state) => {
    if (!state.activeCompositionId) return state;
    const newAssets = state.assets.map(a => 
        a.id === state.activeCompositionId ? updater(a) : a
    );
    return { assets: newAssets };
  })
}))

export default useStore
