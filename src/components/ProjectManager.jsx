import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import useStore from '../store/useStore';
import { generateProjectId, getRecentProjects, loadProjectFromLocal, deleteProject } from '../store/storage';

export default function ProjectManager() {
    const projectId = useStore(state => state.projectId);
    const loadProjectState = useStore(state => state.loadProjectState);
    const resetProjectState = useStore(state => state.resetProjectState);
    const setStatusMessage = useStore(state => state.setStatusMessage);

    const [recentProjects, setRecentProjects] = useState([]);
    const [loading, setLoading] = useState(true);

    const refreshRecent = () => {
        setLoading(true);
        getRecentProjects().then(projects => {
            setRecentProjects(projects);
            setLoading(false);
        }).catch(err => {
            console.error("Failed to load recent projects", err);
            setLoading(false);
        });
    };

    useEffect(() => {
        if (!projectId) {
            refreshRecent();
        }
    }, [projectId]);

    const handleNewProject = () => {
        const newId = generateProjectId();
        resetProjectState(newId, 'Untitled Project');
        setStatusMessage('Started a new project');
    };

    const handleLoadProject = async (id) => {
        try {
            const project = await loadProjectFromLocal(id);
            if (project) {
                loadProjectState(project);
                setStatusMessage(`Loaded project: ${project.name}`);
            } else {
                setStatusMessage('Failed to load project.');
            }
        } catch (err) {
            console.error(err);
            setStatusMessage('Error loading project.');
        }
    };

    const showConfirm = useStore(state => state.showConfirm);
    const addToast = useStore(state => state.addToast);

    const handleDeleteProject = async (e, id) => {
        e.stopPropagation();
        showConfirm({
            title: 'Delete Project',
            message: 'Are you sure you want to delete this project? This action cannot be undone.',
            confirmText: 'Delete',
            cancelText: 'Cancel',
            variant: 'danger',
            onConfirm: async () => {
                try {
                    await deleteProject(id);
                    addToast('Project deleted successfully.', 'info', 'Project Deleted');
                } catch (err) {
                    console.error('Failed to delete project:', err);
                    addToast('Could not delete the project from local storage.', 'error', 'Delete Failed');
                } finally {
                    refreshRecent();
                }
            }
        });
    };

    if (projectId) return null; // Hide manager when a project is loaded

    return (
        <div className="fixed inset-0 bg-ae-bg z-[1000] flex items-center justify-center select-none">
            <div className="bg-ae-panel border border-ae-border rounded-lg w-[600px] h-[400px] shadow-2xl flex flex-col overflow-hidden">
                <div className="h-12 border-b border-ae-border flex items-center px-6">
                    <h1 className="text-sm font-semibold text-ae-text">Welcome to Motion Studio</h1>
                </div>

                <div className="flex-1 flex flex-row h-full min-h-0">
                    <div className="w-1/3 border-r border-ae-border bg-ae-surface/50 p-6 flex flex-col gap-4">
                        <button 
                            className="bg-ae-blue hover:brightness-110 text-white font-semibold py-2 px-4 rounded transition-all shadow-sm"
                            onClick={handleNewProject}
                        >
                            New Project
                        </button>
                        
                        <div className="text-xs text-ae-muted mt-4">
                            Or open a project file:
                        </div>
                        {/* Import button goes here if needed, but TopMenuBar can handle it later. */}
                    </div>

                    <div className="flex-1 p-6 flex flex-col min-h-0">
                        <h2 className="text-xs font-semibold text-ae-text mb-4">Recent Projects</h2>
                        
                        <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-2">
                            {loading ? (
                                <div className="text-xs text-ae-muted">Loading...</div>
                            ) : recentProjects.length === 0 ? (
                                <div className="text-xs text-ae-muted">No recent projects found.</div>
                            ) : (
                                recentProjects.map(p => (
                                    <div 
                                        key={p.id} 
                                        className="bg-ae-track border border-ae-border hover:border-ae-accent rounded p-3 cursor-pointer group flex items-center justify-between transition-colors"
                                        onClick={() => handleLoadProject(p.id)}
                                    >
                                        <div className="flex flex-col">
                                            <span className="text-sm text-ae-text group-hover:text-ae-blue">{p.name}</span>
                                            <span className="text-2xs text-ae-muted">{new Date(p.lastModified).toLocaleString()}</span>
                                        </div>
                                        <button 
                                            className="text-ae-muted hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity p-2"
                                            title="Delete Project"
                                            onClick={(e) => handleDeleteProject(e, p.id)}
                                        >
                                            <X size={14} />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
