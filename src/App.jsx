import React, { useEffect, useState, useCallback, useRef } from "react"
import useStore from "./store/useStore"
import TopMenuBar from "./components/TopMenuBar"
import ToolBar from "./components/ToolBar"
import AssetsPanel from "./components/AssetsPanel"
import Viewport from "./components/Viewport"
import EffectControls from "./components/EffectControls"
import EffectsBrowser from "./components/EffectsBrowser"
import Timeline from "./components/Timeline"
import StatusBar from "./components/StatusBar"
import Modals from "./components/Modals"
import RenderModal from './components/RenderModal'
import ShortcutsModal from "./components/ShortcutsModal"
import SolidModal from "./components/SolidModal"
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

  // Apply theme accent CSS variables whenever color changes
  useEffect(() => {
    const hexToRgb = (hex) => {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `${r}, ${g}, ${b}`;
    };
    const root = document.documentElement;
    root.style.setProperty('--ae-accent', accentColor);
    root.style.setProperty('--ae-accent-rgb', hexToRgb(accentColor));
    // Derive a slightly lighter shade for hover states
    root.style.setProperty('--ae-blue', accentColor + 'cc');
  }, [accentColor]);

  const [leftWidth, setLeftWidth] = useState(220)
  const [effectControlsWidth, setEffectControlsWidth] = useState(260)
  const [rightWidth, setRightWidth] = useState(240)
  const [timelineH, setTimelineH] = useState(220)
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
      if (which === "left") setLeftWidth(Math.max(160, Math.min(500, lw + dx)))
      else if (which === "effectControls") setEffectControlsWidth(Math.max(200, Math.min(500, ecw + dx)))
      else if (which === "right") setRightWidth(Math.max(180, Math.min(500, rw - dx)))
      else if (which === "timeline") setTimelineH(Math.max(120, Math.min(600, th - dy)))
    }

    const onUp = () => {
      document.body.style.userSelect = ""
      document.body.style.cursor = ""
      document.removeEventListener("mousemove", onMove)
      document.removeEventListener("mouseup", onUp)
    }

    document.addEventListener("mousemove", onMove)
    document.addEventListener("mouseup", onUp)
  }, [leftWidth, rightWidth, timelineH])

  useEffect(() => {
    if (showShortcutsModal) return;
    const handleKeyDown = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return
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

      if (e.code === shortcuts.playPause) { e.preventDefault(); setIsPlaying(!isPlaying) }
      else if (e.code === shortcuts.nextKeyframe) { e.preventDefault(); jumpToNextKeyframe() }
      else if (e.code === shortcuts.prevKeyframe) { e.preventDefault(); jumpToPrevKeyframe() }
      else if (e.code === shortcuts.easyEase) { e.preventDefault(); setKeyframeEasing("bezier") }
      else if (e.code === shortcuts.deleteKeyframes) { e.preventDefault(); deleteSelection() }
      else if (e.code === shortcuts.revealPosition) { e.preventDefault(); revealTrackProperty("position") }
      else if (e.code === shortcuts.revealScale) { e.preventDefault(); revealTrackProperty("scale") }
      else if (e.code === shortcuts.revealRotation) { e.preventDefault(); revealTrackProperty("rotation") }
      else if (e.code === shortcuts.revealOpacity) { e.preventDefault(); revealTrackProperty("opacity") }
      else if (e.code === shortcuts.revealAnimated) { e.preventDefault(); revealTrackProperty("animated") }
      else if (e.code === shortcuts.splitLayer) {
        e.preventDefault();
        const state = useStore.getState();
        if (state.selectedTrack) state.splitTrack(state.selectedTrack);
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isPlaying, setIsPlaying, shortcuts, jumpToNextKeyframe, jumpToPrevKeyframe, showShortcutsModal, setKeyframeEasing, deleteSelection, revealTrackProperty, undo, redo])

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
            <AssetsPanel />
          </div>
          <Divider direction="horizontal" onDragStart={(e) => startResize(e, "left")} />
          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            <div className="flex flex-row flex-1 min-h-0 overflow-hidden">
              <div style={{ width: effectControlsWidth }} className="flex flex-col shrink-0 overflow-hidden">
                <EffectControls />
              </div>
              <Divider direction="horizontal" onDragStart={(e) => startResize(e, "effectControls")} />
              
              <div className="flex-1 min-w-0 flex flex-col w-full h-full overflow-hidden">
                <Viewport />
              </div>
              
              <Divider direction="horizontal" onDragStart={(e) => startResize(e, "right")} />
              <div style={{ width: rightWidth }} className="flex flex-col shrink-0 overflow-hidden">
                <EffectsBrowser />
              </div>
            </div>
            <Divider direction="vertical" onDragStart={(e) => startResize(e, "timeline")} />
            <div style={{ height: timelineH }} className="flex flex-col shrink-0 overflow-hidden">
              <Timeline />
            </div>
          </main>
        </div>
        <StatusBar />
        <Modals />
        <RenderModal />
        <ShortcutsModal />
        <SolidModal />
        <GlobalContextMenu />
        <ProjectManager />
      </div>
    </ErrorBoundary>
  )
}

export default App