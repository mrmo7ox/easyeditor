import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'

/**
 * Creates a Null Object layer track.
 *
 * A Null Object is an invisible helper layer used as a parent for other layers.
 * It has no visual output but its transform is inherited by child layers.
 * Shown as a grey dashed bar in the timeline.
 *
 * @param {object} comp  — The active composition object
 * @returns {object}     — A track object ready to prepend to comp.tracks
 */
export function createNullLayer(comp) {
    return {
        id: 't' + Date.now(),
        name: 'Null 1',
        type: LAYER_TYPES.NULL,
        color: LAYER_META[LAYER_TYPES.NULL].color,
        visible: true,   // visible in timeline; never renders pixels
        locked: false,
        expanded: false,
        motionBlur: false,
        blendMode: 'source-over',
        parentId: null,
        masks: [],
        // Null objects span the full comp duration (no actual asset)
        clips: [{
            id: 'c' + Date.now() + 1,
            assetId: null,
            start: 0,
            duration: comp?.duration ?? 10,
            isNull: true,
        }],
        transform: makeDefaultTransform(comp?.width, comp?.height),
    }
}
