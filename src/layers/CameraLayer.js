import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'
import { generateId } from '../utils.js'
import { withThreeDProperties } from '../engine/layer3d.js'
import { withCameraDepthProperties } from '../engine/cameraDepth.js'

export const CAMERA_LENS_DEFAULTS = { fov: 50, zoom: 100 }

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
        transform: withCameraDepthProperties(withThreeDProperties({
            ...makeDefaultTransform(comp?.width, comp?.height),
            fov:  { value: CAMERA_LENS_DEFAULTS.fov,  keyframes: [] },
            zoom: { value: CAMERA_LENS_DEFAULTS.zoom, keyframes: [] },
        }), comp),
    }
}
