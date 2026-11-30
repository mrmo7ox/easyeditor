import { get, set, keys, del } from 'idb-keyval';

const desktopBridge = typeof window !== 'undefined' ? window.easyEditorDesktop : undefined;

export const isDesktopStorage = Boolean(desktopBridge);

export const generateProjectId = () => 'proj_' + Date.now() + Math.random().toString(36).slice(2, 6);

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

const restoreAssetUrls = (assets) => assets.map(asset => {
    if (asset.file instanceof File || asset.file instanceof Blob) {
        if (asset.url && asset.url.startsWith('blob:')) {
            try { URL.revokeObjectURL(asset.url); } catch {  }
        }
        asset.url = URL.createObjectURL(asset.file);
        if (asset.type === 'image' && (!asset.thumbnailUrl || asset.thumbnailUrl.startsWith('blob:'))) {
            asset.thumbnailUrl = asset.url;
        }
    }
    return asset;
});

const toIndexedDbKey = (projectId) => typeof projectId === 'string' && projectId.startsWith('project_') ? projectId : `project_${projectId}`;

const saveProjectToIndexedDb = async (projectId, projectName, stateData) => {
    const key = toIndexedDbKey(projectId);
    await set(key, {
        id: projectId,
        key,
        name: projectName,
        lastModified: Date.now(),
        data: sanitizeForStorage(stateData)
    });
};

const loadProjectFromIndexedDb = async (projectId) => {
    let project = await get(toIndexedDbKey(projectId));
    if (!project) {
        project = await get(projectId);
    }
    if (!project || !project.data) return null;

    const data = project.data;
    if (data.assets) {
        data.assets = restoreAssetUrls(data.assets);
    }
    return { ...project, data };
};

const getRecentProjectsFromIndexedDb = async () => {
    const allKeys = await keys();
    const projectKeys = allKeys.filter(k => typeof k === 'string' && (k.startsWith('project_') || k.startsWith('proj_')));

    const projects = [];
    for (const key of projectKeys) {
        const p = await get(key);
        if (p) {
            projects.push({
                id: p.id || key,
                key,
                name: p.name || 'Untitled Project',
                lastModified: p.lastModified || Date.now()
            });
        }
    }
    return projects.sort((a, b) => b.lastModified - a.lastModified);
};

const deleteProjectFromIndexedDb = async (projectId) => {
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

const MEDIA_EXTENSION_BY_MIME = {
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/ogg': 'ogg',
    'audio/aac': 'aac',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg'
};

const writtenDesktopMedia = new Set();
let desktopQueue = Promise.resolve();

const enqueueDesktopTask = (task) => {
    const result = desktopQueue.then(task, task);
    desktopQueue = result.catch(() => undefined);
    return result;
};

const desktopMediaKey = (projectId, mediaFile, size) => `${projectId}/${mediaFile}/${size}`;

const forgetDesktopMedia = (projectId) => {
    const prefix = `${projectId}/`;
    for (const key of [...writtenDesktopMedia]) {
        if (key.startsWith(prefix)) writtenDesktopMedia.delete(key);
    }
};

const mediaBaseName = (assetId) => String(assetId ?? 'asset').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'asset';

const mediaExtension = (file) => {
    const fromName = typeof file.name === 'string' ? file.name.match(/\.([A-Za-z0-9]{1,10})$/) : null;
    if (fromName) return fromName[1].toLowerCase();
    return MEDIA_EXTENSION_BY_MIME[file.type] || 'bin';
};

const describeMediaFile = (file, mediaFile) => ({
    mediaFile,
    name: typeof file.name === 'string' && file.name ? file.name : mediaFile,
    type: file.type || '',
    size: file.size,
    lastModified: Number.isFinite(file.lastModified) ? file.lastModified : Date.now()
});

const persistAssetMedia = async (projectId, asset) => {
    if (!asset || !(asset.file instanceof Blob)) return asset;
    const file = asset.file;
    const mediaFile = `${mediaBaseName(asset.id)}.${mediaExtension(file)}`;
    const key = desktopMediaKey(projectId, mediaFile, file.size);
    if (!writtenDesktopMedia.has(key)) {
        const alreadyOnDisk = await desktopBridge.hasMedia(projectId, mediaFile, file.size);
        if (!alreadyOnDisk) {
            await desktopBridge.writeMedia(projectId, mediaFile, await file.arrayBuffer());
        }
        writtenDesktopMedia.add(key);
    }
    return { ...asset, file: describeMediaFile(file, mediaFile) };
};

const restoreAssetFile = async (projectId, asset) => {
    const ref = asset?.file;
    if (!ref || typeof ref.mediaFile !== 'string') return asset;
    const bytes = await desktopBridge.readMedia(projectId, ref.mediaFile);
    if (!bytes) return { ...asset, file: null };
    const file = new File([bytes], ref.name || ref.mediaFile, {
        type: ref.type || '',
        lastModified: Number.isFinite(ref.lastModified) ? ref.lastModified : Date.now()
    });
    writtenDesktopMedia.add(desktopMediaKey(projectId, ref.mediaFile, file.size));
    return { ...asset, file };
};

const saveProjectToDisk = (projectId, projectName, stateData) => enqueueDesktopTask(async () => {
    const data = sanitizeForStorage(stateData);
    if (Array.isArray(data.assets)) {
        data.assets = await Promise.all(data.assets.map(asset => persistAssetMedia(projectId, asset)));
    }
    const payload = {
        id: projectId,
        key: projectId,
        name: projectName,
        lastModified: Date.now(),
        lastWriter: 'app',
        data
    };
    await desktopBridge.saveProject(projectId, JSON.stringify(payload));
});

const loadProjectFromDisk = (projectId) => enqueueDesktopTask(async () => {
    const json = await desktopBridge.loadProject(projectId);
    if (!json) return null;
    const project = JSON.parse(json);
    if (!project || !project.data) return null;

    forgetDesktopMedia(projectId);
    const data = project.data;
    if (Array.isArray(data.assets)) {
        const assets = await Promise.all(data.assets.map(asset => restoreAssetFile(projectId, asset)));
        data.assets = restoreAssetUrls(assets);
    }
    return { ...project, id: projectId, data };
});

const getRecentProjectsFromDisk = () => desktopBridge.listProjects();

const deleteProjectFromDisk = (projectId) => {
    if (!projectId) return Promise.resolve();
    return enqueueDesktopTask(async () => {
        await desktopBridge.deleteProject(projectId);
        forgetDesktopMedia(projectId);
    });
};

export const saveProjectToLocal = desktopBridge ? saveProjectToDisk : saveProjectToIndexedDb;

export const loadProjectFromLocal = desktopBridge ? loadProjectFromDisk : loadProjectFromIndexedDb;

export const getRecentProjects = desktopBridge ? getRecentProjectsFromDisk : getRecentProjectsFromIndexedDb;

export const deleteProject = desktopBridge ? deleteProjectFromDisk : deleteProjectFromIndexedDb;

export const getProjectSaveLocation = async (projectId) => desktopBridge && projectId ? desktopBridge.getProjectLocation(projectId) : null;

export const openProjectsFolder = () => desktopBridge ? desktopBridge.openProjectsFolder() : Promise.resolve();

export const watchOpenProject = (projectId) => desktopBridge ? desktopBridge.watchProject(projectId || null) : Promise.resolve();

export const onExternalProjectChange = (callback) => desktopBridge ? desktopBridge.onExternalProjectChange(callback) : () => {};

export const takeOpenProjectRequest = () => desktopBridge ? desktopBridge.takeOpenProjectRequest() : Promise.resolve(null);

export const onOpenProjectRequest = (callback) => desktopBridge ? desktopBridge.onOpenProjectRequest(callback) : () => {};

export const youtubeBridge = desktopBridge?.youtube ?? null;

export const agentRenderBridge = desktopBridge?.agentRender ?? null;
