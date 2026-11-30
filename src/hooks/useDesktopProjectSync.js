import { useEffect } from 'react';
import useStore from '../store/useStore';
import { isDesktopStorage, onExternalProjectChange, onOpenProjectRequest, takeOpenProjectRequest, watchOpenProject } from '../store/storage';
import { openStoredProject } from '../store/projectSession';

const reportError = (title, message, err) => {
    console.error(`[ProjectSync] ${title}:`, err);
    useStore.getState().addToast(message, 'error', title);
};

async function reloadAfterExternalChange(projectId) {
    const state = useStore.getState();
    if (state.projectId !== projectId || state.isExporting) return;
    try {
        await openStoredProject(projectId, { preserveView: true });
        useStore.getState().addToast('An agent updated this project. The latest version is loaded and undo history was reset.', 'info', 'Project Updated');
    } catch (err) {
        reportError('Reload Failed', 'The project was changed by an agent but could not be reloaded.', err);
    }
}

async function openRequestedProject() {
    const projectId = await takeOpenProjectRequest();
    if (!projectId) return;
    try {
        const project = await openStoredProject(projectId);
        if (project) useStore.getState().setStatusMessage(`Loaded project: ${project.name}`);
        else useStore.getState().addToast(`Project "${projectId}" was not found.`, 'error', 'Open Failed');
    } catch (err) {
        reportError('Open Failed', 'The requested project could not be opened.', err);
    }
}

export default function useDesktopProjectSync() {
    const projectId = useStore(state => state.projectId);

    useEffect(() => {
        if (!isDesktopStorage) return;
        watchOpenProject(projectId).catch(err => console.warn('[ProjectSync] Could not watch project:', err));
    }, [projectId]);

    useEffect(() => {
        if (!isDesktopStorage) return undefined;
        const stopExternal = onExternalProjectChange(reloadAfterExternalChange);
        const stopOpen = onOpenProjectRequest(openRequestedProject);
        openRequestedProject();
        return () => {
            stopExternal();
            stopOpen();
        };
    }, []);
}
