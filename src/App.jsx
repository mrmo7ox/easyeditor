import React, { useEffect } from 'react'
import useStore from './store/useStore'
import TopMenuBar from './components/TopMenuBar'
import ToolBar from './components/ToolBar'
import AssetsPanel from './components/AssetsPanel'
import Viewport from './components/Viewport'
import RightInspector from './components/RightInspector'
import Timeline from './components/Timeline'
import StatusBar from './components/StatusBar'
import Modals from './components/Modals'
import ShortcutsModal from './components/ShortcutsModal'
import GlobalContextMenu from './components/GlobalContextMenu'

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ color: 'red', padding: '20px', background: 'white', position: 'absolute', inset: 0, zIndex: 9999 }}>
          <h1>React Crashed</h1>
          <pre>{this.state.error?.toString()}</pre>
          <pre>{this.state.errorInfo?.componentStack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const isPlaying = useStore(state => state.isPlaying)
  const setIsPlaying = useStore(state => state.setIsPlaying)
  const shortcuts = useStore(state => state.shortcuts)
  const jumpToNextKeyframe = useStore(state => state.jumpToNextKeyframe)
  const jumpToPrevKeyframe = useStore(state => state.jumpToPrevKeyframe)
  const showShortcutsModal = useStore(state => state.showShortcutsModal)
  const setKeyframeEasing = useStore(state => state.setKeyframeEasing)
  const deleteSelectedKeyframes = useStore(state => state.deleteSelectedKeyframes)
  const revealTrackProperty = useStore(state => state.revealTrackProperty)

  useEffect(() => {
    // If the modal is open, let it handle keypresses
    if (showShortcutsModal) return;
    
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      
      if (e.code === shortcuts.playPause) {
        e.preventDefault()
        setIsPlaying(!isPlaying)
      } else if (e.code === shortcuts.nextKeyframe) {
        e.preventDefault()
        jumpToNextKeyframe()
      } else if (e.code === shortcuts.prevKeyframe) {
        e.preventDefault()
        jumpToPrevKeyframe()
      } else if (e.code === shortcuts.easyEase) {
        e.preventDefault()
        setKeyframeEasing('bezier')
      } else if (e.code === shortcuts.deleteKeyframes) {
        e.preventDefault()
        deleteSelectedKeyframes()
      } else if (e.code === shortcuts.revealPosition) {
        e.preventDefault()
        revealTrackProperty('position')
      } else if (e.code === shortcuts.revealScale) {
        e.preventDefault()
        revealTrackProperty('scale')
      } else if (e.code === shortcuts.revealRotation) {
        e.preventDefault()
        revealTrackProperty('rotation')
      } else if (e.code === shortcuts.revealOpacity) {
        e.preventDefault()
        revealTrackProperty('opacity')
      } else if (e.code === shortcuts.revealAnimated) {
        e.preventDefault()
        revealTrackProperty('animated')
      }
    }
    
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isPlaying, setIsPlaying, shortcuts, jumpToNextKeyframe, jumpToPrevKeyframe, showShortcutsModal, setKeyframeEasing, deleteSelectedKeyframes, revealTrackProperty])

  return (
    <ErrorBoundary>
      <div className="h-screen w-screen overflow-hidden flex flex-col select-none bg-ae-bg text-ae-text">
      <TopMenuBar />
      <ToolBar />
      
      <div className="flex-1 flex overflow-hidden flex-row">
        <AssetsPanel />
        <div className="w-1 bg-ae-border hover:bg-ae-blue cursor-col-resize shrink-0 z-50 transition-colors" />
        
        <main className="flex-1 flex flex-col min-w-0 relative">
          <div className="flex-1 flex min-h-0 flex-row">
            <Viewport />
            <RightInspector />
          </div>
          <div className="h-1 bg-ae-border hover:bg-ae-blue cursor-row-resize shrink-0 z-50 transition-colors w-full" />
          <Timeline />
        </main>
      </div>

      <StatusBar />
      <Modals />
      <ShortcutsModal />
      <GlobalContextMenu />
    </div>
    </ErrorBoundary>
  )
}

export default App
