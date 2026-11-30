import React, { useState, useRef } from 'react'
import useStore from '../store/useStore'
import { generateProjectId, isDesktopStorage, openProjectsFolder } from '../store/storage'
import { History, Undo2, Redo2, Sparkles, Check, Settings, Rows3, FolderOpen, FileImage, Box } from 'lucide-react'
import { importModelFiles } from '../models/importModelFiles'
import { WHISPER_MODELS } from '../constants/captionStudio'

const TRACK_ROW_HEIGHT_PRESETS = [
    { label: 'Small', height: 24 },
    { label: 'Medium', height: 40 },
    { label: 'Large', height: 64 }
]

export default function TopMenuBar() {
    const trackRowHeight = useStore(state => state.trackRowHeight || 40)
    const setTrackRowHeight = useStore(state => state.setTrackRowHeight)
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
    const setShowTabCustomizerModal = useStore(state => state.setShowTabCustomizerModal)
    const resetWorkspaceLayout = useStore(state => state.resetWorkspaceLayout)
    const whisperModel = useStore(state => state.whisperModel)
    const setWhisperModel = useStore(state => state.setWhisperModel)
    const openCaptionStudio = useStore(state => state.openCaptionStudio)
    const setPsdImportFile = useStore(state => state.setPsdImportFile)

    const past = useStore(state => state.past)
    const future = useStore(state => state.future)
    const jumpToHistoryIndex = useStore(state => state.jumpToHistoryIndex)

    const [fileMenuOpen, setFileMenuOpen] = useState(false)
    const [compMenuOpen, setCompMenuOpen] = useState(false)
    const [captionsMenuOpen, setCaptionsMenuOpen] = useState(false)
    const [windowMenuOpen, setWindowMenuOpen] = useState(false)
    const [historyMenuOpen, setHistoryMenuOpen] = useState(false)
    const fileInputRef = useRef(null)
    const psdInputRef = useRef(null)
    const modelInputRef = useRef(null)

    const addToast = useStore(state => state.addToast)

    const handleExportVideo = () => {
        setFileMenuOpen(false)
        if (!activeCompositionId) {
            addToast('Please open a composition to export.', 'warning', 'No Active Composition')
            return
        }
        const state = useStore.getState()
        state.addToRenderQueue({
            compId: activeCompositionId,
            format: 'mp4',
            exportAlpha: false,
            fps: 30,
            bitrate: 10000000,
            workArea: [...state.workArea]
        })
        state.openRenderQueue()
    }

    const handleExport = () => {
        setFileMenuOpen(false)
        const state = useStore.getState()
        const currentId = state.projectId || generateProjectId()
        if (!state.projectId) {
            useStore.setState({ projectId: currentId })
        }
        const exportData = {
            id: currentId,
            name: state.projectName || 'Untitled Project',
            lastModified: Date.now(),
            data: {
                assets: state.assets.map(a => { const { file, url, ...rest } = a; return rest }),
                openCompositions: state.openCompositions,
                activeCompositionId: state.activeCompositionId,
                workArea: state.workArea,
                zoom: state.zoom,
                shortcuts: state.shortcuts,
                accentColor: state.accentColor,
            }
        }
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${(state.projectName || 'Project').replace(/\s+/g, '_')}_Backup.json`
        a.click()
        URL.revokeObjectURL(url)
        addToast('Project backup downloaded.', 'success', 'Export Successful')
        setStatusMessage('Project exported successfully.')
    }

    const handleOpenProjectsFolder = () => {
        setFileMenuOpen(false)
        openProjectsFolder().catch(() => {
            addToast('Could not open the projects folder.', 'error', 'Open Folder Failed')
        })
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
                    const applyImport = () => {
                        if (projectData.data.assets?.length > 0)
                            addToast('Note: Imported JSON projects do not contain media files. You may need to re-import media assets.', 'info', 'Media Re-import Needed')
                        loadProjectState({ ...projectData, id: generateProjectId() })
                        addToast(`Successfully imported ${projectData.name}`, 'success', 'Project Imported')
                        setStatusMessage(`Imported: ${projectData.name}`)
                    }
                    const state = useStore.getState()
                    if (state.hasUnsavedChanges) {
                        state.showConfirm({
                            title: 'Import Project',
                            message: 'You have unsaved changes in the current project. Importing will discard them. Continue?',
                            confirmText: 'Import Without Saving',
                            cancelText: 'Cancel',
                            variant: 'danger',
                            onConfirm: applyImport
                        })
                    } else {
                        applyImport()
                    }
                }
            } catch {
                addToast('Failed to parse project file. Ensure it is a valid JSON file.', 'error', 'Import Error')
            }
        }
        reader.readAsText(file)
        e.target.value = ''
    }

    return (
        <header className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 text-2xs shrink-0 relative z-[90]">
            <input type="file" accept=".json" ref={fileInputRef} className="hidden" onChange={handleImport} />
            <input type="file" accept=".psd,.psb" ref={psdInputRef} className="hidden" onChange={(e) => { if (e.target.files?.[0]) setPsdImportFile(e.target.files[0]); e.target.value = '' }} />
            <input type="file" accept=".obj,.mtl,.png,.jpg,.jpeg,.gif,.webp" multiple ref={modelInputRef} className="hidden" onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length > 0) importModelFiles(files) }} />

            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${fileMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setFileMenuOpen(!fileMenuOpen); setCompMenuOpen(false); setCaptionsMenuOpen(false); setWindowMenuOpen(false); setHistoryMenuOpen(false); }}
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
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer flex items-center justify-between" onClick={() => { setFileMenuOpen(false); psdInputRef.current?.click() }}>
                                <span>Import Photoshop File...</span>
                                <FileImage size={13} className="text-ae-accent" />
                            </div>
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer flex items-center justify-between" title="Select the .obj file together with its .mtl file and textures" onClick={() => { setFileMenuOpen(false); modelInputRef.current?.click() }}>
                                <span>Import 3D Model (.obj)...</span>
                                <Box size={13} className="text-ae-accent" />
                            </div>
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={handleExport}>
                                Save Project Backup
                            </div>
                            {isDesktopStorage && (
                                <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer flex items-center justify-between" onClick={handleOpenProjectsFolder}>
                                    <span>Open Projects Folder</span>
                                    <FolderOpen size={13} className="text-ae-accent" />
                                </div>
                            )}
                            <div className="h-px bg-ae-border my-1" />
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={handleExportVideo}>
                                Add to Render Queue
                            </div>
                            <div className="h-px bg-ae-border my-1" />
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer"
                                onClick={() => {
                                    setFileMenuOpen(false)
                                    const state = useStore.getState()
                                    if (state.hasUnsavedChanges) {
                                        state.showConfirm({
                                            title: 'Close Project',
                                            message: 'You have unsaved changes. Closing this project will discard them. Continue?',
                                            confirmText: 'Close Without Saving',
                                            cancelText: 'Cancel',
                                            variant: 'danger',
                                            onConfirm: () => resetProjectState(null, 'Untitled Project')
                                        })
                                    } else {
                                        resetProjectState(null, 'Untitled Project')
                                    }
                                }}>
                                Close Project
                            </div>
                            <div className="h-px bg-ae-border my-1" />
                            <div
                                className="px-3 py-1.5 text-red-400 hover:bg-red-600 hover:text-white cursor-pointer"
                                onClick={() => {
                                    setFileMenuOpen(false);
                                    const state = useStore.getState();
                                    if (!state.projectId) {
                                        state.addToast('No saved project is currently open to delete.', 'warning', 'No Open Project');
                                        return;
                                    }
                                    state.showConfirm({
                                        title: 'Delete Current Project',
                                        message: `Are you sure you want to delete "${state.projectName}" permanently? This cannot be undone.`,
                                        confirmText: 'Delete Project',
                                        cancelText: 'Cancel',
                                        variant: 'danger',
                                        onConfirm: () => state.deleteOpenProject()
                                    });
                                }}
                            >
                                Delete Project...
                            </div>
                        </div>
                    </>
                )}
            </div>

            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${compMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setCompMenuOpen(!compMenuOpen); setFileMenuOpen(false); setCaptionsMenuOpen(false); setWindowMenuOpen(false); setHistoryMenuOpen(false); }}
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

            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${captionsMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setCaptionsMenuOpen(!captionsMenuOpen); setFileMenuOpen(false); setCompMenuOpen(false); setWindowMenuOpen(false); setHistoryMenuOpen(false); }}
                >
                    Captions & AI
                </span>
                {captionsMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setCaptionsMenuOpen(false)} />
                        <div className="absolute top-full left-0 mt-1 w-64 bg-ae-panel border border-ae-border rounded shadow-xl z-50 py-1 flex flex-col select-none">
                            <div
                                className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer flex items-center justify-between text-xs"
                                onClick={() => { openCaptionStudio(); setCaptionsMenuOpen(false); }}
                            >
                                <span>Open Caption Studio...</span>
                                <Sparkles size={13} className="text-ae-accent" />
                            </div>
                            <div className="h-px bg-ae-border my-1" />
                            <div className="px-3 py-1 text-[10px] uppercase font-semibold text-ae-muted tracking-wider">
                                Speech AI Models
                            </div>
                            {WHISPER_MODELS.map(m => {
                                const isSelected = (whisperModel || 'Xenova/whisper-tiny.en') === m.id
                                return (
                                    <div
                                        key={m.id}
                                        className={`px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer flex items-center justify-between text-2xs ${isSelected ? 'font-semibold text-ae-accent' : 'text-ae-text'}`}
                                        onClick={() => {
                                            setWhisperModel(m.id);
                                            setCaptionsMenuOpen(false);
                                            addToast(`Active Speech Recognition model set to: ${m.label}`, 'info', 'Model Selected');
                                        }}
                                    >
                                        <div className="flex items-center gap-1.5 truncate">
                                            {isSelected ? <Check size={12} className="text-ae-accent shrink-0" /> : <div className="w-3 shrink-0" />}
                                            <span className="truncate">{m.label}</span>
                                        </div>
                                        <span className="text-[9px] font-mono text-ae-muted shrink-0">{m.size}</span>
                                    </div>
                                )
                            })}
                            <div className="h-px bg-ae-border my-1" />
                            <div
                                className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer text-2xs text-ae-muted hover:text-white"
                                onClick={() => { setShowShortcutsModal(true); setCaptionsMenuOpen(false); }}
                            >
                                Download & Pre-cache AI Models...
                            </div>
                        </div>
                    </>
                )}
            </div>

            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${windowMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setWindowMenuOpen(!windowMenuOpen); setFileMenuOpen(false); setCompMenuOpen(false); setCaptionsMenuOpen(false); setHistoryMenuOpen(false); }}
                >
                    Window
                </span>
                {windowMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setWindowMenuOpen(false)} />
                        <div className="absolute top-full left-0 mt-1 w-56 bg-ae-panel border border-ae-border rounded shadow-xl z-50 py-1 flex flex-col">
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer"
                                onClick={() => { setShowTabCustomizerModal(true); setWindowMenuOpen(false) }}>
                                Customize Tab Styles & Layout...
                            </div>
                            <div className="h-px bg-ae-border my-1" />
                            <div className="px-3 pt-1 pb-0.5 text-[9px] uppercase tracking-wider text-ae-muted flex items-center gap-1.5">
                                <Rows3 size={10} /> Timeline Row Height
                            </div>
                            {TRACK_ROW_HEIGHT_PRESETS.map(preset => (
                                <div key={preset.height}
                                    className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer flex items-center justify-between"
                                    onClick={() => { setTrackRowHeight(preset.height); setWindowMenuOpen(false) }}>
                                    <span>{preset.label}</span>
                                    {trackRowHeight === preset.height && <Check size={12} />}
                                </div>
                            ))}
                            <div className="h-px bg-ae-border my-1" />
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer"
                                onClick={() => { resetWorkspaceLayout(); setWindowMenuOpen(false); setStatusMessage('Workspace layout reset.') }}>
                                Reset Workspace Layout
                            </div>
                        </div>
                    </>
                )}
            </div>

            <div className="relative flex items-center gap-1 border-l border-ae-border/40 pl-2 ml-1">
                <button
                    onClick={() => useStore.getState().undo()}
                    disabled={past.length === 0}
                    className="p-1 rounded text-ae-muted hover:text-white hover:bg-ae-hover disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                    title="Undo (Ctrl+Z)"
                >
                    <Undo2 size={12} />
                </button>
                <button
                    onClick={() => useStore.getState().redo()}
                    disabled={future.length === 0}
                    className="p-1 rounded text-ae-muted hover:text-white hover:bg-ae-hover disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                    title="Redo (Ctrl+Y)"
                >
                    <Redo2 size={12} />
                </button>
                <span
                    className={`px-1.5 py-0.5 rounded cursor-pointer flex items-center gap-1 text-2xs text-ae-muted hover:text-white transition-colors ${historyMenuOpen ? 'bg-ae-hover text-white' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setHistoryMenuOpen(!historyMenuOpen); setFileMenuOpen(false); setCompMenuOpen(false); setWindowMenuOpen(false); setCaptionsMenuOpen(false); }}
                    title="View Labeled History Steps"
                >
                    <History size={11} />
                    <span className="text-[10px] font-mono font-medium">{past.length}</span>
                </span>

                {historyMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setHistoryMenuOpen(false)} />
                        <div className="absolute top-full left-0 mt-1 w-64 bg-ae-panel border border-ae-border rounded shadow-xl z-50 py-1 flex flex-col max-h-80 overflow-y-auto text-2xs custom-scrollbar">
                            <div className="px-3 py-1 font-semibold text-ae-muted border-b border-ae-border flex items-center justify-between">
                                <span>Recent History</span>
                                <span className="text-[9px] font-mono text-ae-muted/70">{past.length} step(s)</span>
                            </div>
                            {past.length === 0 ? (
                                <div className="px-3 py-2 text-ae-muted italic text-[11px]">No history steps yet</div>
                            ) : (
                                past.slice().reverse().map((entry, revIdx) => {
                                    const indexInPast = past.length - 1 - revIdx;
                                    const label = typeof entry === 'object' ? (entry.label || 'Edit') : 'Edit';
                                    const timeStr = typeof entry === 'object' && entry.timestamp
                                        ? new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                                        : '';
                                    return (
                                        <div
                                            key={revIdx}
                                            className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer flex items-center justify-between transition-colors border-b border-ae-border/30 last:border-0"
                                            onClick={() => {
                                                setHistoryMenuOpen(false);
                                                jumpToHistoryIndex(indexInPast);
                                            }}
                                        >
                                            <span className="font-medium truncate">{label}</span>
                                            {timeStr && <span className="text-[9px] opacity-60 ml-2 font-mono shrink-0">{timeStr}</span>}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </>
                )}
            </div>

            <div className="flex-1" />

            {projectId && (
                <span className="text-ae-accent px-3 border-r border-ae-border/40 mr-2 truncate max-w-[200px]">
                    {projectName}
                    <span className="text-ae-muted text-[9px] ml-1 opacity-60">• saved</span>
                </span>
            )}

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
                <Settings size={12} className="text-ae-muted group-hover:text-ae-text transition-colors" />
                <span className="text-ae-muted group-hover:text-ae-text transition-colors">Settings</span>
            </button>

            <span className="text-ae-muted/50 px-3 border-l border-ae-border/30 ml-1 hidden sm:flex items-center gap-1.5">
                <img src="/logo.svg" alt="" className="w-3.5 h-3.5" draggable={false} />
                EasyEditor v{__APP_VERSION__}
            </span>
        </header>
    )
}