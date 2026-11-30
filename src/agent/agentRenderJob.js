import useStore, { suspendAutosave } from '../store/useStore';
import { agentRenderBridge } from '../store/storage';
import { openStoredProject } from '../store/projectSession';
import RenderEngine from '../engine/RenderEngine';

const FRAME_SHUTTER_SAMPLES = 12;
const QUEUE_SETTING_KEYS = ['format', 'fps', 'resScale', 'qualityPreset', 'bitrate', 'exportAlpha', 'workArea', 'metadata'];

export const isAgentRenderWindow = () => !!agentRenderBridge && new URLSearchParams(window.location.search).get('agentRender') === '1';

function resolveComposition(job) {
    const { assets, activeCompositionId } = useStore.getState();
    const compId = job.compositionId || activeCompositionId;
    const comp = assets.find(a => a.id === compId && a.type === 'composition');
    if (!comp) throw new Error(`Composition "${compId}" was not found in the project`);
    return comp;
}

async function renderFrame(comp, job) {
    const time = Math.min(Math.max(0, job.time || 0), comp.duration || 0);
    useStore.setState({
        activeCompositionId: comp.id,
        currentTime: time,
        isPlaying: false,
        isExporting: true,
        exportAlpha: job.exportAlpha,
        exportResScale: job.resScale || 1,
        exportSuperSample: false,
        exportShutterSamples: FRAME_SHUTTER_SAMPLES
    });
    const canvas = document.createElement('canvas');
    const engine = new RenderEngine(canvas, () => useStore.getState(), { headless: true });
    try {
        await engine.loadFonts(comp.id);
        await engine.preloadMedia(comp.id);
        await engine.renderFrameForExport(time, comp.fps || 30);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Could not encode the frame as PNG');
        return { data: await blob.arrayBuffer(), meta: { width: canvas.width, height: canvas.height, frames: 1 } };
    } finally {
        engine.dispose();
        useStore.setState({ isExporting: false });
    }
}

const latestErrorToast = (state) => [...(state.toastNotifications || [])].reverse().find(t => t.type === 'error')?.message;

function waitForQueueItem(itemId) {
    let lastProgress = -1;
    return new Promise((resolve, reject) => {
        let unsubscribe = () => {};
        const check = (state) => {
            const item = state.renderQueue.find(q => q.id === itemId);
            if (!item) {
                unsubscribe();
                reject(new Error('The render queue item disappeared'));
                return;
            }
            const progress = Math.floor(item.progress || 0);
            if (progress !== lastProgress) {
                lastProgress = progress;
                agentRenderBridge.progress(progress);
            }
            if (item.status === 'done' && item.downloadUrl) {
                unsubscribe();
                resolve(item);
            } else if (item.status === 'failed') {
                unsubscribe();
                reject(new Error(latestErrorToast(state) || 'Render failed'));
            }
        };
        unsubscribe = useStore.subscribe(check);
        check(useStore.getState());
    });
}

async function renderVideo(comp, job) {
    const settings = { compId: comp.id };
    QUEUE_SETTING_KEYS.forEach(key => {
        if (job[key] !== null && job[key] !== undefined) settings[key] = job[key];
    });
    if (!settings.workArea) settings.workArea = [0, comp.duration];
    useStore.setState({ renderQueue: [] });
    useStore.getState().addToRenderQueue(settings);
    const item = useStore.getState().renderQueue[0];
    if (!item) throw new Error('Could not queue the render');
    useStore.getState().setStartRenderCommand(true);
    const finished = await waitForQueueItem(item.id);
    const response = await fetch(finished.downloadUrl);
    const data = await response.arrayBuffer();
    const fps = finished.fps || comp.fps || 30;
    const frames = Math.max(1, Math.ceil((finished.workArea[1] - finished.workArea[0]) * fps - 1e-6));
    const extension = (finished.downloadName || '').split('.').pop().toLowerCase();
    return { data, meta: { width: Math.round(comp.width * (finished.resScale || 1)), height: Math.round(comp.height * (finished.resScale || 1)), frames, extension } };
}

export async function runAgentRenderJob() {
    suspendAutosave();
    try {
        const job = await agentRenderBridge.getJob();
        const project = await openStoredProject(job.projectId);
        if (!project) throw new Error(`Project "${job.projectId}" was not found`);
        const comp = resolveComposition(job);
        const result = job.kind === 'frame' ? await renderFrame(comp, job) : await renderVideo(comp, job);
        await agentRenderBridge.complete(result.data, result.meta);
    } catch (err) {
        await agentRenderBridge.fail(err?.message || String(err));
    }
}
