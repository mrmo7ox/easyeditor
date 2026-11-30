import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'
import { generateId } from '../utils.js'

export function createCameraLayer(comp) {
    return {
        id: generateId('t'),
        name: 'Camera 1',
        type: LAYER_TYPES.CAMERA,
        color: LAYER_META[LAYER_TYPES.CAMERA].color,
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
            isCamera: true,
        }],
        transform: {
            ...makeDefaultTransform(comp?.width, comp?.height),
            fov:  { value: 50,  keyframes: [] },
            zoom: { value: 100, keyframes: [] },
        },
    }
}
