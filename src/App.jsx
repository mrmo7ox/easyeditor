import React, { useEffect, useState, useCallback, useRef } from "react"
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
import GlobalContextMenu from "./components/GlobalContextMenu"
import ProjectManager from "./components/ProjectManager"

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
  const isPlaying = useStore(state => state.isPlaying)
  const setIsPlaying = useStore(state => state.setIsPlaying)
  const shortcuts = useStore(state => state.shortcuts)
  const jumpToNextKeyframe = useStore(state => state.jumpToNextKeyframe)
  const jumpToPrevKeyframe = useStore(state => state.jumpToPrevKeyframe)
  const showShortcutsModal = useStore(state => state.showShortcutsModal)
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

  // Preload & await web fonts on startup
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

  // Global Playback Engine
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

  // Apply theme accent CSS variables whenever color changes
  useEffect(() => {
    if (!accentColor || accentColor.length < 4) return;
    const hexToRgb = (hex) => {
      // Expand 3-digit hex to 6-digit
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
    // Derive a slightly transparent variant for hover states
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
    if (showShortcutsModal) return;
    const handleKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return

      // --- VIEWPORT ZOOM SHORTCUTS (Ctrl + +, Ctrl + -, Ctrl + 0) ---
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '+' || e.key === '=' || e.code === 'Equal' || e.code === 'NumpadAdd') {
          e.preventDefault();
          if (document.querySelector('.timeline-container-custom:hover')) {
             window.dispatchEvent(new CustomEvent('timeline-zoom', { detail: { delta: 1.25 } }));
          } else {
             window.dispatchEvent(new CustomEvent('viewport-zoom', { detail: { delta: 1.25 } }));
          }
          return;
        }
        if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          if (document.querySelector('.timeline-container-custom:hover')) {
             window.dispatchEvent(new CustomEvent('timeline-zoom', { detail: { delta: 0.8 } }));
          } else {
             window.dispatchEvent(new CustomEvent('viewport-zoom', { detail: { delta: 0.8 } }));
          }
          return;
        }
        if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('viewport-zoom-fit'));
          return;
        }
      }

      // --- SELECT ALL TRACKS (Ctrl + A) ---
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyA' || e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        useStore.getState().selectAllTracks();
        return;
      }

      // --- UNDO / REDO ---
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        redo();
        return;
      }

      if (e.code === shortcuts.playPause) { e.preventDefault(); useStore.getState().setIsPlaying(!useStore.getState().isPlaying) }
      else if (e.code === shortcuts.nextKeyframe) { e.preventDefault(); jumpToNextKeyframe() }
      else if (e.code === shortcuts.prevKeyframe) { e.preventDefault(); jumpToPrevKeyframe() }
      else if (e.code === shortcuts.easyEase) { e.preventDefault(); setKeyframeEasing("bezier") }
      else if (e.code === shortcuts.deleteKeyframes) { e.preventDefault(); deleteSelection() }
      else if (e.code === (shortcuts.workAreaStart || 'KeyB')) {
        e.preventDefault();
        useStore.getState().setWorkAreaStart();
        useStore.getState().addToast(`Work Area Start set to ${useStore.getState().currentTime.toFixed(2)}s (Key B)`, 'info', 'Work Area');
      }
      else if (e.code === (shortcuts.workAreaEnd || 'KeyN')) {
        e.preventDefault();
        useStore.getState().setWorkAreaEnd();
        useStore.getState().addToast(`Work Area End set to ${useStore.getState().currentTime.toFixed(2)}s (Key N)`, 'info', 'Work Area');
      }
      else if (e.code === 'KeyV') { e.preventDefault(); useStore.getState().setActiveTool('selection') }
      else if (e.code === 'KeyH') { e.preventDefault(); useStore.getState().setActiveTool('hand') }
      else if (e.code === 'KeyG') { e.preventDefault(); useStore.getState().setActiveTool('pen') }
      else if (e.code === 'KeyQ') {
        e.preventDefault();
        const currentTool = useStore.getState().activeTool;
        useStore.getState().setActiveTool(currentTool === 'rect' ? 'ellipse' : 'rect');
      }
      else if (e.code === shortcuts.revealPosition) { e.preventDefault(); revealTrackProperty("position") }
      else if (e.code === shortcuts.revealScale) { e.preventDefault(); revealTrackProperty("scale") }
      else if (e.code === shortcuts.revealRotation) { e.preventDefault(); revealTrackProperty("rotation") }
      else if (e.code === shortcuts.revealOpacity) { e.preventDefault(); revealTrackProperty("opacity") }
      else if (e.code === shortcuts.revealAnimated) { e.preventDefault(); revealTrackProperty("animated") }
      else if (
        (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.altKey) ||
        e.code === shortcuts.splitLayer ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyD') ||
        ((e.ctrlKey || e.metaKey) && e.code === 'KeyK')
      ) {
        e.preventDefault();
        const state = useStore.getState();
        const targets = (state.selectedTrackIds && state.selectedTrackIds.length > 0)
          ? state.selectedTrackIds
          : (state.selectedTrack ? [state.selectedTrack] : []);
        if (targets.length > 0) {
          state.splitTrack(targets);
          state.addToast?.(`Split ${targets.length} layer(s) at playhead`, 'info', 'Blade Cut');
        } else {
          state.addToast?.('Select a layer to cut at playhead', 'warning', 'Blade Cut');
        }
      }

      // --- ARROW KEY NUDGING (Clips & Keyframes) ---
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code) || ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        const state = useStore.getState();
        const selectedKeyframes = state.selectedKeyframes || [];
        const selectedClip = state.selectedClip;
        const activeComp = state.getActiveComposition();

        if (activeComp) {
          const isLeft = e.code === 'ArrowLeft' || e.key === 'ArrowLeft';
          const isRight = e.code === 'ArrowRight' || e.key === 'ArrowRight';
          const isUp = e.code === 'ArrowUp' || e.key === 'ArrowUp';
          const isDown = e.code === 'ArrowDown' || e.key === 'ArrowDown';

          const fps = activeComp.fps || 30;
          const timeStep = e.shiftKey ? 1.0 : (1 / fps);
          const valueStep = e.shiftKey ? 10.0 : 1.0;

          if (selectedKeyframes.length > 0) {
            e.preventDefault();
            if (!e.repeat) {
              state.commitHistory(isUp || isDown ? 'Nudge Keyframe Value' : 'Nudge Keyframe Time');
            }

            state.updateActiveComposition(comp => ({
              ...comp,
              tracks: comp.tracks.map(t => {
                let trackModified = false;
                const newTransform = { ...t.transform };

                Object.keys(newTransform).forEach(pKey => {
                  const prop = newTransform[pKey];
                  if (prop && prop.keyframes) {
                    let propModified = false;
                    const newKeyframes = prop.keyframes.map(k => {
                      const isSelected = selectedKeyframes.some(
                        sk => sk.trackId === t.id && sk.propKey === pKey && sk.keyframeId === k.id
                      );
                      if (isSelected) {
                        propModified = true;
                        trackModified = true;

                        let newTime = k.time;
                        if (isLeft) newTime = Math.max(0, k.time - timeStep);
                        if (isRight) newTime = Math.min(activeComp.duration, k.time + timeStep);

                        let newVal = k.value;
                        if (isUp || isDown) {
                          const delta = isUp ? valueStep : -valueStep;
                          if (Array.isArray(k.value)) {
                            newVal = k.value.map(v => v + delta);
                          } else {
                            newVal = k.value + delta;
                          }
                        }

                        return { ...k, time: newTime, value: newVal };
                      }
                      return k;
                    });

                    if (propModified) {
                      newTransform[pKey] = {
                        ...prop,
                        keyframes: newKeyframes.sort((a, b) => a.time - b.time)
                      };
                    }
                  }
                });

                return trackModified ? { ...t, transform: newTransform } : t;
              })
            }));
            return;
          }

          if (selectedClip && (isLeft || isRight)) {
            e.preventDefault();
            if (!e.repeat) {
              state.commitHistory('Nudge Clip');
            }

            const delta = isLeft ? -timeStep : timeStep;

            state.updateActiveComposition(comp => ({
              ...comp,
              tracks: comp.tracks.map(t => {
                if (t.id !== selectedClip.trackId) return t;
                return {
                  ...t,
                  clips: t.clips.map(c => {
                    if (c.id !== selectedClip.clipId) return c;
                    const newStart = Math.max(0, c.start + delta);
                    return { ...c, start: newStart };
                  })
                };
              })
            }));
            return;
          }
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [shortcuts, jumpToNextKeyframe, jumpToPrevKeyframe, showShortcutsModal, setKeyframeEasing, deleteSelection, revealTrackProperty, undo, redo])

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