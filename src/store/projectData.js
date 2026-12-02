import { generateId } from '../utils.js';
import { findKeyframeIndexAtTime } from '../utils/interpolation.js';
import { formatLayerIds, parseLayerIds, PARTICLE_SOURCES_CONTROL_ID } from '../engine/particleSources.js';
import { effectFitsLayer } from '../effects/effectCompatibility.js';
import { getEffectControls } from '../effects/effectControls.js';
import { DEFAULT_ANCHOR_POINT } from '../hooks/resolveTrackTransform.js';
import { THREE_D_PROPERTY_DEFAULTS, hasThreeDControls } from '../engine/layer3d.js';
import { CAMERA_LENS_DEFAULTS } from '../layers/CameraLayer.js';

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

const renameTransformKeys = (track, prefixFrom, prefixTo) => {
    Object.keys(track.transform || {}).forEach(key => {
        if (!key.startsWith(prefixFrom)) return;
        track.transform[prefixTo + key.slice(prefixFrom.length)] = track.transform[key];
        delete track.transform[key];
    });
};

export const cloneTrackWithNewIds = (source) => {
    const copy = JSON.parse(JSON.stringify(source));
    copy.id = generateId('t');
    copy.name = `${source.name} copy`;
    copy.expanded = false;
    copy.clips = (copy.clips || []).map(clip => ({ ...clip, id: generateId('c') }));
    (copy.effects || []).forEach(effect => {
        const instanceId = generateId('fx_');
        renameTransformKeys(copy, `effect_${effect.instanceId}_`, `effect_${instanceId}_`);
        effect.instanceId = instanceId;
    });
    (copy.masks || []).forEach(mask => {
        const maskId = generateId('mask_');
        renameTransformKeys(copy, `mask_${mask.id}_`, `mask_${maskId}_`);
        mask.id = maskId;
    });
    regenerateTrackKeyframeIds(copy);
    return copy;
};

export const buildEffectClipboard = (track, instanceIds = null) => {
    const wanted = instanceIds ? new Set(instanceIds.map(String)) : null;
    const effects = (track?.effects || []).filter(effect => !wanted || wanted.has(String(effect.instanceId)));
    const effectTransformProps = {};
    effects.forEach(effect => {
        const prefix = `effect_${String(effect.instanceId)}_`;
        const params = {};
        Object.keys(track.transform || {}).forEach(key => {
            if (key.startsWith(prefix)) params[key.slice(prefix.length)] = JSON.parse(JSON.stringify(track.transform[key]));
        });
        effectTransformProps[String(effect.instanceId)] = params;
    });
    return { effects: JSON.parse(JSON.stringify(effects)), effectTransformProps };
};

export const applyEffectClipboard = (track, clipboard) => {
    const fitting = (clipboard?.effects || []).filter(effect => effectFitsLayer(effect.id, track.type));
    const transform = { ...(track.transform || {}) };
    const pastedTransform = {};
    const pastedEffects = fitting.map(effect => {
        const instanceId = generateId('fx_');
        Object.entries(clipboard.effectTransformProps?.[String(effect.instanceId)] || {}).forEach(([paramName, value]) => {
            pastedTransform[`effect_${instanceId}_${paramName}`] = JSON.parse(JSON.stringify(value));
        });
        return { ...JSON.parse(JSON.stringify(effect)), instanceId };
    });
    regenerateTrackKeyframeIds({ transform: pastedTransform });
    return {
        track: { ...track, effects: [...(track.effects || []), ...pastedEffects], transform: { ...transform, ...pastedTransform } },
        pasted: pastedEffects,
        skipped: (clipboard?.effects || []).length - fitting.length,
    };
};

const freshProperty = (value) => ({ value: Array.isArray(value) ? [...value] : value, keyframes: [] });

export const getTransformDefaults = (track, comp) => ({
    anchorPoint: DEFAULT_ANCHOR_POINT,
    position: [(comp?.width || 1920) / 2, (comp?.height || 1080) / 2],
    scale: [100, 100],
    rotation: 0,
    opacity: 100,
    ...(hasThreeDControls(track) ? THREE_D_PROPERTY_DEFAULTS : {}),
    ...(track?.type === 'camera' ? CAMERA_LENS_DEFAULTS : {}),
});

export const resetTrackTransform = (track, comp) => {
    const transform = { ...(track.transform || {}) };
    Object.entries(getTransformDefaults(track, comp)).forEach(([key, value]) => {
        transform[key] = freshProperty(value);
    });
    return { ...track, transform };
};

export const resetTrackEffects = (track, instanceIds = null) => {
    const wanted = instanceIds ? new Set(instanceIds.map(String)) : null;
    const transform = { ...(track.transform || {}) };
    (track.effects || []).forEach(effect => {
        if (wanted && !wanted.has(String(effect.instanceId))) return;
        getEffectControls(effect).forEach(control => {
            transform[`effect_${effect.instanceId}_${control.id}`] = freshProperty(control.default !== undefined ? control.default : 0);
        });
    });
    return { ...track, transform };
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

export const compositionContains = (assets, rootCompId, targetCompId, seen = new Set()) => {
    if (rootCompId === targetCompId) return true;
    if (seen.has(rootCompId)) return false;
    seen.add(rootCompId);
    const root = assets.find(a => a.id === rootCompId && a.type === 'composition');
    return (root?.tracks || []).some(track => (track.clips || []).some(clip =>
        clip.assetId && assets.some(a => a.id === clip.assetId && a.type === 'composition') && compositionContains(assets, clip.assetId, targetCompId, seen)
    ));
};

const referencesMissingAsset = (track, assets) => (track.clips || []).some(clip =>
    clip.assetId && !assets.some(a => a.id === clip.assetId)
);

const nestsTargetComposition = (track, assets, targetCompId) => (track.clips || []).some(clip =>
    clip.assetId && assets.some(a => a.id === clip.assetId && a.type === 'composition') && compositionContains(assets, clip.assetId, targetCompId)
);

const remapParticleSources = (track, mapLayerIds) => {
    (track.effects || []).forEach(effect => {
        if (effect.id !== 'particles') return;
        const prop = track.transform?.[`effect_${effect.instanceId}_${PARTICLE_SOURCES_CONTROL_ID}`];
        if (!isPlainObject(prop)) return;
        const remap = (value) => formatLayerIds(mapLayerIds(parseLayerIds(value)));
        if (typeof prop.value === 'string') prop.value = remap(prop.value);
        (prop.keyframes || []).forEach(keyframe => {
            if (typeof keyframe.value === 'string') keyframe.value = remap(keyframe.value);
        });
    });
};

export const prepareLayersForPaste = (sourceTracks, targetComp, assets) => {
    const allowed = sourceTracks.filter(track => !referencesMissingAsset(track, assets) && !nestsTargetComposition(track, assets, targetComp.id));
    const targetIds = new Set((targetComp.tracks || []).map(t => t.id));
    const copiesBySourceId = new Map(allowed.map(source => {
        const copy = cloneTrackWithNewIds(source);
        copy.name = source.name;
        return [source.id, copy];
    }));
    const mapLayerId = (id) => copiesBySourceId.get(id)?.id ?? (targetIds.has(id) ? id : null);
    const layers = [...copiesBySourceId.values()];
    layers.forEach(copy => {
        copy.parentId = copy.parentId ? mapLayerId(copy.parentId) : null;
        remapParticleSources(copy, ids => ids.map(mapLayerId).filter(Boolean));
    });
    return { layers, skipped: sourceTracks.length - allowed.length };
};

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
