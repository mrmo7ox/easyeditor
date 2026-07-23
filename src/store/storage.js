import { get, set, keys, del } from 'idb-keyval';

/**
 * Interface with IndexedDB to perfectly persist the Zustand store,
 * including native File objects!
 */

// Generate a random project ID if none exists
export const generateProjectId = () => 'proj_' + Date.now() + Math.random().toString(36).slice(2, 6);

// Saves the entire project state to local IndexedDB
export const saveProjectToLocal = async (projectId, projectName, stateData) => {
    const payload = {
        id: projectId,
        name: projectName,
        lastModified: Date.now(),
        data: stateData
    };
    await set(`project_${projectId}`, payload);
};

// Loads a project and securely regenerates blob object URLs for all assets
export const loadProjectFromLocal = async (projectId) => {
    const project = await get(`project_${projectId}`);
    if (!project || !project.data) return null;

    const data = project.data;
    
    // Regenerate object URLs for files since they die on page reload
    if (data.assets) {
        data.assets = data.assets.map(asset => {
            if (asset.file instanceof File || asset.file instanceof Blob) {
                // Clear the old dead URL and make a new one
                if (asset.url && asset.url.startsWith('blob:')) {
                    try { URL.revokeObjectURL(asset.url); } catch (e) { /* ignore */ }
                }
                asset.url = URL.createObjectURL(asset.file);
            }
            return asset;
        });
    }

    return {
        ...project,
        data
    };
};

// Gets metadata for all recent projects to display in the startup modal
export const getRecentProjects = async () => {
    const allKeys = await keys();
    const projectKeys = allKeys.filter(k => typeof k === 'string' && k.startsWith('project_'));
    
    const projects = [];
    for (const key of projectKeys) {
        const p = await get(key);
        if (p) {
            projects.push({
                id: p.id,
                name: p.name,
                lastModified: p.lastModified
            });
        }
    }
    
    // Sort descending by last modified
    return projects.sort((a, b) => b.lastModified - a.lastModified);
};

// Deletes a project
export const deleteProject = async (projectId) => {
    await del(`project_${projectId}`);
};
