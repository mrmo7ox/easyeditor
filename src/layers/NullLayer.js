import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'
import { generateId } from '../utils.js'

export function createNullLayer(comp) {
    return {
        id: generateId('t'),
        name: 'Null 1',
        type: LAYER_TYPES.NULL,
        color: LAYER_META[LAYER_TYPES.NULL].color,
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
            isNull: true,
        }],
        transform: makeDefaultTransform(comp?.width, comp?.height),
    }
}
