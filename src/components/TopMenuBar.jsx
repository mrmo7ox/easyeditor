import React from 'react'
import useStore from '../store/useStore'

export default function TopMenuBar() {
  const setShowCompModal = useStore(state => state.setShowCompModal)
  const setShowShortcutsModal = useStore(state => state.setShowShortcutsModal)

  return (
    <header className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 text-2xs shrink-0">
        <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">File</span>
        <span onClick={() => setShowShortcutsModal(true)} className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-pointer">Edit Shortcuts</span>
        <span onClick={() => setShowCompModal(true)} className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-pointer">Composition</span>
        <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Layer</span>
        <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Effect</span>
        <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Animation</span>
        <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">View</span>
        <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Window</span>
        <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Help</span>
        <div className="flex-1"></div>
        <span className="text-ae-muted px-2">Motion Studio v2.0 (React)</span>
    </header>
  )
}
