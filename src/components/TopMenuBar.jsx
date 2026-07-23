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

    const [fileMenuOpen, setFileMenuOpen] = useState(false)
    const [compMenuOpen, setCompMenuOpen] = useState(false)
    const fileInputRef = useRef(null)

    const handleExport = () => {
        setFileMenuOpen(false);
        const state = useStore.getState();
        const exportData = {
            id: state.projectId,
            name: state.projectName,
            data: {
                assets: state.assets.map(a => {
                    const { file, url, ...rest } = a;
                    return rest;
                }),
                openCompositions: state.openCompositions,
                activeCompositionId: state.activeCompositionId,
                workArea: state.workArea,
                zoom: state.zoom
            }
        };

        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${state.projectName.replace(/\s+/g, '_')}_Backup.json`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusMessage('Project Exported successfully.');
    }

    const handleImport = (e) => {
        setFileMenuOpen(false);
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const projectData = JSON.parse(ev.target.result);
                if (projectData.data) {
                    if (projectData.data.assets && projectData.data.assets.length > 0) {
                        alert("Note: Imported JSON projects do not contain media files (videos/images) to keep the file size small. You may need to manually re-import or re-link media assets.");
                    }
                    loadProjectState(projectData);
                    setStatusMessage(`Imported Project: ${projectData.name}`);
                }
            } catch (err) {
                console.error(err);
                alert("Failed to parse project file.");
            }
        };
        reader.readAsText(file);
        e.target.value = '';
    }

    const handleCloseProject = () => {
        setFileMenuOpen(false);
        resetProjectState(null, 'Untitled Project');
    }

    return (
        <header className="h-7 bg-ae-surface border-b border-ae-border flex items-center px-2 text-2xs shrink-0 relative">
            <input
                type="file"
                accept=".json"
                ref={fileInputRef}
                className="hidden"
                onChange={handleImport}
            />

            {/* FILE MENU */}
            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${fileMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setFileMenuOpen(!fileMenuOpen); setCompMenuOpen(false); }}
                >
                    File
                </span>
                {fileMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setFileMenuOpen(false)}></div>
                        <div className="absolute top-full left-0 mt-1 w-48 bg-ae-panel border border-ae-border rounded shadow-xl z-50 py-1 flex flex-col">
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                                Import Project (.json)
                            </div>
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={handleExport}>
                                Export Project (.json)
                            </div>
                            <div className="h-px bg-ae-border my-1"></div>
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer" onClick={handleCloseProject}>
                                Close Project
                            </div>
                        </div>
                    </>
                )}
            </div>

            <span onClick={() => setShowShortcutsModal(true)} className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-pointer">Edit Shortcuts</span>

            {/* COMPOSITION MENU */}
            <div className="relative">
                <span
                    className={`px-2 py-0.5 rounded cursor-pointer ${compMenuOpen ? 'bg-ae-hover' : 'hover:bg-ae-hover'}`}
                    onClick={() => { setCompMenuOpen(!compMenuOpen); setFileMenuOpen(false); }}
                >
                    Composition
                </span>
                {compMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setCompMenuOpen(false)}></div>
                        <div className="absolute top-full left-0 mt-1 w-56 bg-ae-panel border border-ae-border rounded shadow-xl z-50 py-1 flex flex-col">
                            <div className="px-3 py-1.5 hover:bg-ae-blue hover:text-white cursor-pointer"
                                onClick={() => { setShowCompModal(true); setCompMenuOpen(false); }}>
                                New Composition...
                            </div>
                            <div className={`px-3 py-1.5 ${activeCompositionId ? 'hover:bg-ae-blue hover:text-white cursor-pointer' : 'text-ae-muted opacity-50 cursor-not-allowed'}`}
                                onClick={() => {
                                    if (activeCompositionId) { setEditingCompId(activeCompositionId); setCompMenuOpen(false); }
                                }}>
                                Composition Settings...
                            </div>
                        </div>
                    </>
                )}
            </div>

            <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Layer</span>
            <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Effect</span>
            <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Animation</span>
            <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">View</span>
            <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Window</span>
            <span className="px-2 py-0.5 hover:bg-ae-hover rounded cursor-default">Help</span>
            <div className="flex-1"></div>

            {projectId && (
                <span className="text-ae-accent px-4 border-r border-ae-border/50 mr-4">
                    {projectName} <span className="text-ae-muted text-[10px] ml-1">(Auto-saving...)</span>
                </span>
            )}
            <span className="text-ae-muted px-2">Motion Studio v2.0 (React)</span>
        </header>
    )
}