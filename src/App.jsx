import React, { useEffect, useCallback, useRef } from "react"
import useStore from "./store/useStore"
import TopMenuBar from "./components/TopMenuBar"
import ToolBar from "./components/ToolBar"
import DockPanel from "./components/layout/DockPanel"
import TabCustomizerModal from "./components/layout/TabCustomizerModal"
import CustomAlertDialog from "./components/CustomAlertDialog"
import RenderQueueProcessor from "./components/RenderQueueProcessor"
import StatusBar from "./components/StatusBar"
import Modals from "./components/Modals"
import ShortcutsModal from "./components/ShortcutsModal"
import SolidModal from "./components/SolidModal"
import GenerateSubtitlesModal from "./components/GenerateSubtitlesModal"
import CaptionStudioModal from "./components/CaptionStudioModal"
import PrecomposeModal from "./components/PrecomposeModal"
import PsdImportModal from "./components/PsdImportModal"
import GlobalContextMenu from "./components/GlobalContextMenu"
import ProjectManager from "./components/ProjectManager"
import { isKeyframeSelected } from "./hooks/keyframeSelection"
import { splitSelectedLayers } from "./hooks/layerCommands"
import useDesktopProjectSync from "./hooks/useDesktopProjectSync"

const BUTTON_ACTIVATION_CODES = ['Space', 'Enter', 'NumpadEnter']

const isNumericValue = (value) =>
  (typeof value === 'number' && Number.isFinite(value)) ||
  (Array.isArray(value) && value.length > 0 && value.every(v => typeof v === 'number' && Number.isFinite(v)))

const isAnyModalOpen = (state) =>
  !state.projectId ||
  state.showCompModal || state.showShortcutsModal || state.showCaptionStudio ||
  state.showSubtitlesModal || state.showPrecomposeModal || state.showSolidModal ||
  state.showTabCustomizerModal || state.showImportModal || !!state.confirmDialog || !!state.psdImportFile ||
  !!document.querySelector('[role="dialog"]')

const shouldIgnoreGlobalShortcut = (e) => {
  const target = e.target;
  const tag = target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return true;
  if (tag === 'BUTTON' && BUTTON_ACTIVATION_CODES.includes(e.code)) return true;
  return isAnyModalOpen(useStore.getState());
}

const getSelectedEffect = () => {
  const state = useStore.getState();
  const selected = state.selectedEffect;
  if (!selected) return null;
  const track = state.getActiveComposition()?.tracks?.find(t => t.id === selected.trackId);
  return track?.effects?.some(effect => String(effect.instanceId) === selected.instanceId) ? selected : null;
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }
  static getDerivedStateFromError(error) { return { hasError: true, error }; }
  componentDidCatch(error, errorInfo) { this.setState({ errorInfo }); }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ color: "red", padding: "20px", background: "white", position: "absolute", inset: 0, zIndex: 9999 }}>
          <h1>React Crashed</h1>
          <pre>{this.state.error?.toString()}</pre>
          <pre>{this.state.errorInfo?.componentStack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

function Divider({ direction = "horizontal", onDragStart }) {
  const isCol = direction === "horizontal"
  return (
    <div
      className={`shrink-0 z-50 group relative ${isCol ? "cursor-col-resize bg-ae-border hover:bg-ae-blue" : "cursor-row-resize bg-ae-border hover:bg-ae-blue w-full"}`}
      style={isCol ? { width: 4 } : { height: 4 }}
      onMouseDown={onDragStart}
    >
      <div className={`absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-60 transition-opacity ${isCol ? "flex-col gap-0.5" : "flex-row gap-0.5"}`}>
        {[0, 1, 2].map(i => (<div key={i} className="w-1 h-1 rounded-full bg-white" />))}
      </div>
    </div>
  );
}

function App() {
  useDesktopProjectSync()
  const shortcuts = useStore(state => state.shortcuts)
  const jumpToNextKeyframe = useStore(state => state.jumpToNextKeyframe)
  const jumpToPrevKeyframe = useStore(state => state.jumpToPrevKeyframe)
  const setKeyframeEasing = useStore(state => state.setKeyframeEasing)
  const deleteSelection = useStore(state => state.deleteSelection)
  const revealTrackProperty = useStore(state => state.revealTrackProperty)
  const undo = useStore(state => state.undo)
  const redo = useStore(state => state.redo)
  const accentColor = useStore(state => state.accentColor)

  const workspaceLayout = useStore(state => state.workspaceLayout)
  const setWorkspaceSlotSize = useStore(state => state.setWorkspaceSlotSize)

  const leftWidth = workspaceLayout.sizes?.leftWidth ?? 220
  const effectControlsWidth = workspaceLayout.sizes?.effectControlsWidth ?? 260
  const rightWidth = workspaceLayout.sizes?.rightWidth ?? 240
  const timelineH = workspaceLayout.sizes?.timelineH ?? 220

  useEffect(() => {
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(() => {
        const state = useStore.getState();
        if (state.setStatusMessage) {
          state.setStatusMessage('Web fonts loaded & ready');
        }
      });
    }
  }, []);

  useEffect(() => {
    let lastTime = performance.now();
    let rafId;

    const loop = (now) => {
      const state = useStore.getState();
      if (state.isPlaying) {
        const activeComp = state.assets.find(a => a.id === state.activeCompositionId);
        const fps = activeComp?.fps || 30;
        const frameTime = 1000 / fps;

        if (now - lastTime >= frameTime) {
          lastTime = now - ((now - lastTime) % frameTime);
          state.tickTime(now);
        }
      } else {
        lastTime = now;
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    if (!accentColor || accentColor.length < 4) return;
    const hexToRgb = (hex) => {
      const fullHex = hex.length === 4
        ? '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]
        : hex;
      const r = parseInt(fullHex.slice(1, 3), 16);
      const g = parseInt(fullHex.slice(3, 5), 16);
      const b = parseInt(fullHex.slice(5, 7), 16);
      return `${r}, ${g}, ${b}`;
    };
    const root = document.documentElement;
    root.style.setProperty('--ae-accent', accentColor);
    const rgbStr = hexToRgb(accentColor);
    root.style.setProperty('--ae-accent-rgb', rgbStr);
    root.style.setProperty('--ae-blue', `rgba(${rgbStr}, 0.8)`);
  }, [accentColor]);

  const dragStartRef = useRef({})

  const startResize = useCallback((e, which) => {
    e.preventDefault()
    e.stopPropagation()
    dragStartRef.current = { which, startX: e.clientX, startY: e.clientY, leftWidth, effectControlsWidth, rightWidth, timelineH }
    document.body.style.userSelect = "none"
    document.body.style.cursor = (which === "left" || which === "right" || which === "effectControls") ? "col-resize" : "row-resize"

    const onMove = (evt) => {
      const { which, startX, startY, leftWidth: lw, effectControlsWidth: ecw, rightWidth: rw, timelineH: th } = dragStartRef.current
      const dx = evt.clientX - startX
      const dy = evt.clientY - startY
      if (which === "left") setWorkspaceSlotSize("leftWidth", Math.max(160, Math.min(500, lw + dx)))
      else if (which === "effectControls") setWorkspaceSlotSize("effectControlsWidth", Math.max(160, Math.min(500, ecw + dx)))
      else if (which === "right") setWorkspaceSlotSize("rightWidth", Math.max(180, Math.min(500, rw - dx)))
      else if (which === "timeline") setWorkspaceSlotSize("timelineH", Math.max(120, Math.min(600, th - dy)))
    }

    const onUp = () => {
      document.body.style.userSelect = ""
      document.body.style.cursor = ""
      document.removeEventListener("mousemove", onMove)
      document.removeEventListener("mouseup", onUp)
    }

    document.addEventListener("mousemove", onMove)
    document.addEventListener("mouseup", onUp)
  }, [leftWidth, effectControlsWidth, rightWidth, timelineH, setWorkspaceSlotSize])

  useEffect(() => {
    const preventPageZoom = (e) => {
      if (e.ctrlKey || e.metaKey) {
        const tag = e.target?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
        }
      }
    };
    window.addEventListener("wheel", preventPageZoom, { passive: false });
    return () => window.removeEventListener("wheel", preventPageZoom);
  }, []);

  useEffect(() => {
    const dispatchZoom = (delta) => {
      const target = document.querySelector('.timeline-container-custom:hover') ? 'timeline-zoom' : 'viewport-zoom';
      window.dispatchEvent(new CustomEvent(target, { detail: { delta } }));
    };

    const handleCommandShortcut = (e) => {
      if (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd') { dispatchZoom(1.25); return true; }
      if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') { dispatchZoom(0.8); return true; }
      if (e.code === 'Digit0' || e.code === 'Numpad0') { window.dispatchEvent(new CustomEvent('viewport-zoom-fit')); return true; }
      if (e.code === 'KeyA') { useStore.getState().selectAllTracks(); return true; }
      if (e.code === 'KeyC' && useStore.getState().selectedMaskId) { useStore.getState().copyMask(); return true; }
      if (e.code === 'KeyC' && getSelectedEffect()) { const { trackId, instanceId } = getSelectedEffect(); useStore.getState().copyTrackEffects(trackId, [instanceId]); return true; }
      if (e.code === 'KeyC') { useStore.getState().copySelectedLayers(); return true; }
      if (e.code === 'KeyV' && useStore.getState().clipboardMask && useStore.getState().selectedTrack) { useStore.getState().pasteMask(); return true; }
      if (e.code === 'KeyV' && useStore.getState().clipboardEffects && useStore.getState().selectedTrack) { useStore.getState().pasteTrackEffects(); return true; }
      if (e.code === 'KeyV' && useStore.getState().clipboardLayers) { useStore.getState().pasteLayers(); return true; }
      if (e.code === 'KeyZ') { if (e.shiftKey) redo(); else undo(); return true; }
      if (e.code === 'KeyY') { redo(); return true; }
      if (e.code === 'KeyK' || (e.shiftKey && e.code === 'KeyD')) { splitSelectedLayers(); return true; }
      if (e.code === 'KeyD') { useStore.getState().duplicateSelectedLayers(); return true; }
      return false;
    };

    const handleBareShortcut = (e) => {
      const state = useStore.getState();
      const activeComp = state.getActiveComposition();
      const fps = activeComp?.fps || 30;

      if (e.code === shortcuts.playPause) { state.setIsPlaying(!state.isPlaying); return true; }
      if (e.code === shortcuts.splitLayer) { splitSelectedLayers(); return true; }
      if (e.code === shortcuts.nextKeyframe) { jumpToNextKeyframe(); return true; }
      if (e.code === shortcuts.prevKeyframe) { jumpToPrevKeyframe(); return true; }
      if (e.code === shortcuts.easyEase) { setKeyframeEasing("bezier"); return true; }
      if (e.code === shortcuts.deleteKeyframes) { deleteSelection(); return true; }
      if (e.code === (shortcuts.workAreaStart || 'KeyB')) {
        state.setWorkAreaStart();
        state.addToast(`Work Area Start set to ${state.currentTime.toFixed(2)}s`, 'info', 'Work Area');
        return true;
      }
      if (e.code === (shortcuts.workAreaEnd || 'KeyN')) {
        state.setWorkAreaEnd();
        state.addToast(`Work Area End set to ${state.currentTime.toFixed(2)}s`, 'info', 'Work Area');
        return true;
      }
      if (e.code === shortcuts.revealAnchorPoint) { revealTrackProperty("anchorPoint"); return true; }
      if (e.code === shortcuts.revealPosition) { revealTrackProperty("position"); return true; }
      if (e.code === shortcuts.revealScale) { revealTrackProperty("scale"); return true; }
      if (e.code === shortcuts.revealRotation) { revealTrackProperty("rotation"); return true; }
      if (e.code === shortcuts.revealOpacity) { revealTrackProperty("opacity"); return true; }
      if (e.code === shortcuts.revealAnimated) { revealTrackProperty("animated"); return true; }
      if (e.code === 'KeyV') { state.setActiveTool('selection'); return true; }
      if (e.code === 'KeyH') { state.setActiveTool('hand'); return true; }
      if (e.code === 'KeyZ') { state.setActiveTool('zoom'); return true; }
      if (e.code === 'KeyG') { state.setActiveTool('pen'); return true; }
      if (e.code === 'KeyQ') { state.setActiveTool(state.activeTool === 'rect' ? 'ellipse' : 'rect'); return true; }
      if (!activeComp) return false;
      if (e.code === 'Digit0' || e.code === 'Numpad0') { state.playFromStart(); return true; }
      if (e.code === 'Home') { state.setCurrentTime(state.workArea?.[0] ?? 0); return true; }
      if (e.code === 'End') { state.setCurrentTime(Math.min(activeComp.duration, state.workArea?.[1] ?? activeComp.duration)); return true; }
      if (e.code === 'PageUp') { state.setCurrentTime(Math.max(0, state.currentTime - 1 / fps)); return true; }
      if (e.code === 'PageDown') { state.setCurrentTime(Math.min(activeComp.duration, state.currentTime + 1 / fps)); return true; }
      return false;
    };

    const handleArrowNudge = (e) => {
      const isLeft = e.code === 'ArrowLeft';
      const isRight = e.code === 'ArrowRight';
      const isUp = e.code === 'ArrowUp';
      const isDown = e.code === 'ArrowDown';
      if (!isLeft && !isRight && !isUp && !isDown) return false;

      const state = useStore.getState();
      const activeComp = state.getActiveComposition();
      if (!activeComp) return false;
      const selectedKeyframes = state.selectedKeyframes || [];
      const selectedClip = state.selectedClip;
      const fps = activeComp.fps || 30;
      const timeStep = e.shiftKey ? 1.0 : (1 / fps);
      const valueStep = e.shiftKey ? 10.0 : 1.0;
      const isValueNudge = isUp || isDown;

      if (selectedKeyframes.length > 0) {
        const delta = isUp ? valueStep : -valueStep;
        const isSelectedKf = (trackId, propKey, kfId) => isKeyframeSelected(selectedKeyframes, trackId, propKey, kfId);
        const canNudge = activeComp.tracks.some(t => Object.entries(t.transform || {}).some(([pKey, prop]) =>
          prop?.keyframes?.some(k => isSelectedKf(t.id, pKey, k.id) && (!isValueNudge || isNumericValue(k.value)))
        ));
        if (!canNudge) return true;
        if (!e.repeat) state.commitHistory(isValueNudge ? 'Nudge Keyframe Value' : 'Nudge Keyframe Time');

        state.updateActiveComposition(comp => ({
          ...comp,
          tracks: comp.tracks.map(t => {
            let trackModified = false;
            const newTransform = { ...t.transform };
            Object.keys(newTransform).forEach(pKey => {
              const prop = newTransform[pKey];
              if (!prop?.keyframes) return;
              let propModified = false;
              const newKeyframes = prop.keyframes.map(k => {
                if (!isSelectedKf(t.id, pKey, k.id)) return k;
                if (isValueNudge) {
                  if (!isNumericValue(k.value)) return k;
                  propModified = true;
                  return { ...k, value: Array.isArray(k.value) ? k.value.map(v => v + delta) : k.value + delta };
                }
                propModified = true;
                const newTime = isLeft ? Math.max(0, k.time - timeStep) : Math.min(activeComp.duration, k.time + timeStep);
                return { ...k, time: newTime };
              });
              if (propModified) {
                trackModified = true;
                newTransform[pKey] = { ...prop, keyframes: newKeyframes.sort((a, b) => a.time - b.time) };
              }
            });
            return trackModified ? { ...t, transform: newTransform } : t;
          })
        }));
        return true;
      }

      if (selectedClip && (isLeft || isRight)) {
        if (!e.repeat) state.commitHistory('Nudge Clip');
        const delta = isLeft ? -timeStep : timeStep;
        state.updateActiveComposition(comp => ({
          ...comp,
          tracks: comp.tracks.map(t => {
            if (t.id !== selectedClip.trackId) return t;
            return {
              ...t,
              clips: t.clips.map(c => c.id !== selectedClip.clipId ? c : { ...c, start: Math.max(0, c.start + delta) })
            };
          })
        }));
        return true;
      }
      return false;
    };

    const handleKeyDown = (e) => {
      if (shouldIgnoreGlobalShortcut(e)) return;

      if (e.ctrlKey || e.metaKey) {
        if (handleCommandShortcut(e)) e.preventDefault();
        return;
      }
      if (e.altKey) return;

      if (handleBareShortcut(e) || handleArrowNudge(e)) e.preventDefault();
    };

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [shortcuts, jumpToNextKeyframe, jumpToPrevKeyframe, setKeyframeEasing, deleteSelection, revealTrackProperty, undo, redo])

  useEffect(() => {
    const handleContextMenu = (e) => {
      if (e.target.tagName !== "INPUT" && e.target.tagName !== "TEXTAREA") e.preventDefault()
    }
    window.addEventListener("contextmenu", handleContextMenu)
    return () => window.removeEventListener("contextmenu", handleContextMenu)
  }, [])

  return (
    <ErrorBoundary>
      <div className="h-screen w-screen overflow-hidden flex flex-col select-none bg-ae-bg text-ae-text">
        <TopMenuBar />
        <ToolBar />
        <div className="flex-1 flex overflow-hidden flex-row min-h-0">
          <div style={{ width: leftWidth }} className="flex flex-col shrink-0 overflow-hidden">
            <DockPanel slotKey="leftSlot" />
          </div>
          <Divider direction="horizontal" onDragStart={(e) => startResize(e, "left")} />
          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            <div className="flex flex-row flex-1 min-h-0 overflow-hidden">
              <div style={{ width: effectControlsWidth }} className="flex flex-col shrink-0 overflow-hidden">
                <DockPanel slotKey="leftCenterSlot" />
              </div>
              <Divider direction="horizontal" onDragStart={(e) => startResize(e, "effectControls")} />
              
              <div className="flex-1 min-w-0 flex flex-col w-full h-full overflow-hidden">
                <DockPanel slotKey="centerSlot" />
              </div>
              
              <Divider direction="horizontal" onDragStart={(e) => startResize(e, "right")} />
              <div style={{ width: rightWidth }} className="flex flex-col shrink-0 overflow-hidden">
                <DockPanel slotKey="rightSlot" />
              </div>
            </div>
            <Divider direction="vertical" onDragStart={(e) => startResize(e, "timeline")} />
            <div style={{ height: timelineH }} className="flex flex-col shrink-0 overflow-hidden">
              <DockPanel slotKey="bottomSlot" />
            </div>
          </main>
        </div>
        <StatusBar />
        <Modals />
        <ShortcutsModal />
        <SolidModal />
        <GenerateSubtitlesModal />
        <CaptionStudioModal />
        <PrecomposeModal />
        <PsdImportModal />
        <TabCustomizerModal />
        <CustomAlertDialog />
        <RenderQueueProcessor />
        <GlobalContextMenu />
        <ProjectManager />
      </div>
    </ErrorBoundary>
  )
}

export default App