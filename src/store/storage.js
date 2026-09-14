import { get, set, keys, del } from 'idb-keyval';

/**
 * Interface with IndexedDB to perfectly persist the Zustand store,
 * including native File objects!
 */

// Generate a random project ID if none exists
export const generateProjectId = () => 'proj_' + Date.now() + Math.random().toString(36).slice(2, 6);

// Recursively strip non-cloneable elements like functions before saving to IndexedDB
const sanitizeForStorage = (obj) => {
    if (obj === null || typeof obj !== 'object') return obj;
    if (obj instanceof File || obj instanceof Blob) return obj;
    if (Array.isArray(obj)) return obj.map(sanitizeForStorage);
    const clean = {};
    for (const key of Object.keys(obj)) {
        if (typeof obj[key] !== 'function') {
            clean[key] = sanitizeForStorage(obj[key]);
        }
    }
    return clean;
};

// Saves the entire project state to local IndexedDB
export const saveProjectToLocal = async (projectId, projectName, stateData) => {
    const key = typeof projectId === 'string' && projectId.startsWith('project_') ? projectId : `project_${projectId}`;
    const payload = {
        id: projectId,
        key: key,
        name: projectName,
        lastModified: Date.now(),
        data: sanitizeForStorage(stateData)
    };
    await set(key, payload);
};

// Loads a project and securely regenerates blob object URLs for all assets
export const loadProjectFromLocal = async (projectId) => {
    let key = typeof projectId === 'string' && projectId.startsWith('project_') ? projectId : `project_${projectId}`;
    let project = await get(key);
    if (!project) {
        project = await get(projectId);
    }
    if (!project || !project.data) return null;

    const data = project.data;
    
    // Regenerate object URLs for files since they die on page reload
    if (data.assets) {
        data.assets = data.assets.map(asset => {
            if (asset.file instanceof File || asset.file instanceof Blob) {
                if (asset.url && asset.url.startsWith('blob:')) {
                    try { URL.revokeObjectURL(asset.url); } catch { /* ignore */ }
                }
                asset.url = URL.createObjectURL(asset.file);
                // Image thumbnails reuse the main asset url (not a separate data URL like
                // video thumbnails), so they must be regenerated the same way or they stay
                // pointed at a dead blob url from the previous session.
                if (asset.type === 'image' && asset.thumbnailUrl && asset.thumbnailUrl.startsWith('blob:')) {
                    asset.thumbnailUrl = asset.url;
                }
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
    const projectKeys = allKeys.filter(k => typeof k === 'string' && (k.startsWith('project_') || k.startsWith('proj_')));
    
    const projects = [];
    for (const key of projectKeys) {
        const p = await get(key);
        if (p) {
            projects.push({
                id: p.id || key,
                key: key,
                name: p.name || 'Untitled Project',
                lastModified: p.lastModified || Date.now()
            });
        }
    }
    
    // Sort descending by last modified
    return projects.sort((a, b) => b.lastModified - a.lastModified);
};

// Deletes a project by removing all matching keys from IndexedDB
export const deleteProject = async (projectId) => {
    if (!projectId) return;
    const allKeys = await keys();
    for (const key of allKeys) {
        if (typeof key === 'string') {
            const cleanKey = key.replace(/^project_/, '');
            const cleanId = String(projectId).replace(/^project_/, '');
            if (key === projectId || cleanKey === cleanId) {
                await del(key);
            }
        }
    }
};
