import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'
import { generateId } from '../utils.js'

export function createAdjustmentLayer(comp) {
    const id = generateId('t')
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
        clips: [{
            id: generateId('c'),
            assetId: null,
            start: 0,
            duration: comp?.duration ?? 10,
            isAdjustment: true,
        }],
        transform: makeDefaultTransform(comp?.width, comp?.height),
        effects: [],
        adjustmentOpacity: 100,
        blendAbove: true,
    }
}
