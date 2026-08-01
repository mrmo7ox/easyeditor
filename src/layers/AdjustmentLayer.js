import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'

/**
 * Creates an Adjustment Layer track.
 *
 * An adjustment layer applies its effects to all layers rendered BELOW it.
 * It has no media clip — it spans the full composition duration by default.
 * Visually rendered as a semi-transparent yellow bar in the timeline.
 *
 * @param {object} comp  — The active composition object
 * @returns {object}     — A track object ready to prepend to comp.tracks
 */
export function createAdjustmentLayer(comp) {
    const id = 't' + Date.now()
    return {
        id,
        name: 'Adjustment Layer',
        type: LAYER_TYPES.ADJUSTMENT,
        color: LAYER_META[LAYER_TYPES.ADJUSTMENT].color,
        visible: true,
        locked: false,
        expanded: false,
        motionBlur: false,
        blendMode: 'source-over',
        parentId: null,
        masks: [],
        // Adjustment layers have a single full-duration clip (no media asset)
        clips: [{
            id: 'c' + Date.now(),
            assetId: null,
            start: 0,
            duration: comp?.duration ?? 10,
            isAdjustment: true,
        }],
        transform: makeDefaultTransform(comp?.width, comp?.height),
        // Extra adjustment-layer specific props
        effects: {
            opacity: 100,     // master opacity of the adjustment
            blendAbove: true, // affects layers below this one
        },
    }
}
