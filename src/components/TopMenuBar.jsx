import React, { useState, useRef } from 'react'
import useStore from '../store/useStore'

export default function TopMenuBar() {
    const setShowShortcutsModal = useStore(state => state.setShowShortcutsModal)
    const projectName = useStore(state => state.projectName)
    const projectId = useStore(state => state.projectId)
    const setStatusMessage = useStore(state => state.setStatusMessage)
    const resetProjectState = useStore(state => state.resetProjectState)
    const loadProjectState = useStore(state => state.loadProjectState)
    const setShowCompModal = useStore(state => state.setShowCompModal)
    const setEditingCompId = useStore(state => state.setEditingCompId)
    const activeCompositionId = useStore(state => state.activeCompositionId)
    const accentColor = useStore(state => state.accentColor)
    const setIsExporting = useStore(state => state.setIsExporting)

    const [fileMenuOpen, setFileMenuOpen] = useState(false)
    const [compMenuOpen, setCompMenuOpen] = useState(false)
    const fileInputRef = useRef(null)

    const handleExportVideo = () => {
        setFileMenuOpen(false)
        if (!activeCompositionId) {
            alert('Please open a composition to export.')
            return
        }
        setIsExporting(true)
    }

    const handleExport = () => {
        setFileMenuOpen(false)
        const state = useStore.getState()
        const exportData = {
            id: state.projectId,
            name: state.projectName,
            data: {
                assets: state.assets.map(a => { const { file, url, ...rest } = a; return rest }),
                openCompositions: state.openCompositions,
                activeCompositionId: state.activeCompositionId,
                workArea: state.workArea,
                zoom: state.zoom
            }
        }
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${state.projectName.replace(/\s+/g, '_')}_Backup.json`
        a.click()
        URL.revokeObjectURL(url)
        setStatusMessage('Project exported successfully.')
    }

    const handleImport = (e) => {
        setFileMenuOpen(false)
        const file = e.target.files?.[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = (ev) => {
            try {
                const projectData = JSON.parse(ev.target.result)
                if (projectData.data) {
                    if (projectData.data.assets?.length > 0)
                        alert('Note: Imported JSON projects do not contain media files. You may need to re-import media assets.')
                    loadProjectState(projectData)
                    setStatusMessage(`Imported: ${projectData.name}`)
                }
            } catch (err) {
                alert('Failed to parse project file.')
            }
        }
        reader.readAsText(file)
        e.target.value = ''
    }

    return (
        <header className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 text-2xs shrink-0 relative">
            <input type="file" accept=".json" ref={fileInputRef} className="hidden" onChange={handleImport} />

            {/* FILE MENU */}
            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${fileMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setFileMenuOpen(!fileMenuOpen); setCompMenuOpen(false) }}
                >
                    File
                </span>
                {fileMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setFileMenuOpen(false)} />
                        <div className="absolute top-full left-0 mt-1 w-48 bg-ae-panel border border-ae-border rounded shadow-xl z-50 py-1 flex flex-col">
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                                Import Project (.json)
                            </div>
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={handleExport}>
                                Save Project Backup
                            </div>
                            <div className="h-px bg-ae-border my-1" />
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={handleExportVideo}>
                                Export Video (.webm)
                            </div>
                            <div className="h-px bg-ae-border my-1" />
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer"
                                onClick={() => { setFileMenuOpen(false); resetProjectState(null, 'Untitled Project') }}>
                                Close Project
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* COMPOSITION MENU */}
            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${compMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setCompMenuOpen(!compMenuOpen); setFileMenuOpen(false) }}
                >
                    Composition
                </span>
                {compMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setCompMenuOpen(false)} />
                        <div className="absolute top-full left-0 mt-1 w-56 bg-ae-panel border border-ae-border rounded shadow-xl z-50 py-1 flex flex-col">
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer"
                                onClick={() => { setShowCompModal(true); setCompMenuOpen(false) }}>
                                New Composition...
                            </div>
                            <div
                                className={`px-3 py-1.5 ${activeCompositionId ? 'hover:bg-ae-blue hover:text-white cursor-pointer' : 'text-ae-muted opacity-50 cursor-not-allowed'}`}
                                onClick={() => { if (activeCompositionId) { setEditingCompId(activeCompositionId); setCompMenuOpen(false) } }}
                            >
                                Composition Settings...
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Push everything else to the right */}
            <div className="flex-1" />

            {/* Project name */}
            {projectId && (
                <span className="text-ae-accent px-3 border-r border-ae-border/40 mr-2 truncate max-w-[200px]">
                    {projectName}
                    <span className="text-ae-muted text-[9px] ml-1 opacity-60">• saved</span>
                </span>
            )}

            {/* ⚙ SETTINGS — single button for theme + shortcuts */}
            <button
                id="settings-btn"
                onClick={() => setShowShortcutsModal(true)}
                title="Settings — theme color & keyboard shortcuts"
                className="flex items-center gap-1.5 px-2.5 py-0.5 rounded hover:bg-ae-hover transition-colors group"
            >
                <span
                    className="w-2.5 h-2.5 rounded-full border border-white/30 shadow-sm shrink-0"
                    style={{ backgroundColor: accentColor }}
                />
                <span className="text-ae-muted group-hover:text-ae-text transition-colors">⚙ Settings</span>
            </button>

            <span className="text-ae-muted/50 px-3 border-l border-ae-border/30 ml-1 hidden sm:inline">Motion Studio v2.0</span>
        </header>
    )
}