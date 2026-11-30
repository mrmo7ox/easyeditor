import useStore from './useStore';
import { loadProjectFromLocal } from './storage';

export async function openStoredProject(projectId, { preserveView = false } = {}) {
    const project = await loadProjectFromLocal(projectId);
    if (!project) return null;
    const previous = useStore.getState();
    const previousCompId = previous.activeCompositionId;
    const previousTime = previous.currentTime;
    previous.loadProjectState(project);
    if (preserveView) {
        const loaded = useStore.getState();
        const compStillExists = loaded.assets.some(a => a.id === previousCompId && a.type === 'composition');
        if (compStillExists && loaded.activeCompositionId !== previousCompId) loaded.setActiveCompositionId(previousCompId);
        useStore.setState({ currentTime: previousTime });
    }
    return project;
}
