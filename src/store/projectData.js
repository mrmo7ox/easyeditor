import { generateId } from '../utils.js';
import { findKeyframeIndexAtTime } from '../utils/interpolation.js';

export const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

export const forEachKeyframedProperty = (track, callback) => {
    [track?.transform, track?.textOptions].forEach(container => {
        if (!isPlainObject(container)) return;
        Object.values(container).forEach(prop => {
            if (prop && Array.isArray(prop.keyframes)) callback(prop);
        });
    });
};

export const regenerateTrackKeyframeIds = (track) => {
    forEachKeyframedProperty(track, prop => {
        prop.keyframes.forEach(kf => { kf.id = generateId('k'); });
    });
};

export const shiftTrackKeyframeTimes = (track, timeShift) => {
    forEachKeyframedProperty(track, prop => {
        prop.keyframes.forEach(kf => { kf.time += timeShift; });
        prop.keyframes.sort((a, b) => a.time - b.time);
    });
};

export const toPropertyObject = (oldProp, fallbackValue) => {
    if (isPlainObject(oldProp)) {
        return { ...oldProp, keyframes: [...(oldProp.keyframes || [])] };
    }
    return { value: oldProp ?? fallbackValue, keyframes: [] };
};

export const applyPropertyValueAtTime = (oldProp, value, time) => {
    const newProp = toPropertyObject(oldProp, value);
    const nextValue = Array.isArray(value) ? [...value] : value;
    const existingIdx = findKeyframeIndexAtTime(newProp.keyframes, time);
    if (existingIdx >= 0) {
        newProp.keyframes[existingIdx] = { ...newProp.keyframes[existingIdx], value: nextValue };
    } else if (newProp.keyframes.length > 0) {
        newProp.keyframes.push({ id: generateId('k'), time, value: nextValue, easing: 'linear' });
        newProp.keyframes.sort((a, b) => a.time - b.time);
    } else {
        newProp.value = nextValue;
    }
    return newProp;
};

export const clearOrphanedParents = (tracks, removedTrackIds) => removedTrackIds.size === 0
    ? tracks
    : tracks.map(t => removedTrackIds.has(t.parentId) ? { ...t, parentId: null } : t);

const isRemovableEmptyTrack = (track) => !track.locked && (!Array.isArray(track.clips) || track.clips.length === 0);

export const removeEmptyTracks = (tracks) => {
    const emptyIds = new Set(tracks.filter(isRemovableEmptyTrack).map(t => t.id));
    return { tracks: clearOrphanedParents(tracks.filter(t => !emptyIds.has(t.id)), emptyIds), removedIds: emptyIds };
};

export const removeAssetReferences = (asset, removedAssetId) => {
    if (asset.type !== 'composition' || !Array.isArray(asset.tracks)) return asset;
    const droppedTrackIds = new Set();
    let changed = false;
    const tracks = [];
    asset.tracks.forEach(track => {
        const clips = Array.isArray(track.clips) ? track.clips : [];
        if (!clips.some(c => c.assetId === removedAssetId)) {
            tracks.push(track);
            return;
        }
        changed = true;
        const remainingClips = clips.filter(c => c.assetId !== removedAssetId);
        if (remainingClips.length === 0) droppedTrackIds.add(track.id);
        else tracks.push({ ...track, clips: remainingClips });
    });
    if (!changed) return asset;
    return { ...asset, tracks: clearOrphanedParents(tracks, droppedTrackIds) };
};

export const createEffectInstance = (definition) => ({
    id: definition.id,
    name: definition.name,
    category: definition.category,
    instanceId: generateId('fx_'),
    controls: JSON.parse(JSON.stringify(definition.controls || [])),
});

export const seedEffectProperties = (track, effect) => {
    effect.controls.forEach(control => {
        track.transform[`effect_${effect.instanceId}_${control.id}`] = { value: control.default !== undefined ? control.default : 0, keyframes: [] };
    });
};
