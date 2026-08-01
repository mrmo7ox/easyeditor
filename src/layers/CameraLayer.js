import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'

/**
 * Creates a Camera layer track.
 *
 * The Camera defines the viewpoint of the composition. Its position/rotation
 * keyframes offset all other layers in 2.5D space. Only one active camera
 * is used at a time (the topmost visible camera track).
 *
 * @param {object} comp  — The active composition object
 * @returns {object}     — A track object ready to prepend to comp.tracks
 */
export function createCameraLayer(comp) {
    return {
        id: 't' + Date.now(),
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
            id: 'c' + Date.now() + 2,
            assetId: null,
            start: 0,
            duration: comp?.duration ?? 10,
            isCamera: true,
        }],
        // Camera transform — position is the camera position in scene space
        transform: {
            ...makeDefaultTransform(comp?.width, comp?.height),
            // Camera-specific: field of view (degrees) and zoom factor
            fov:  { value: 50,  keyframes: [] },
            zoom: { value: 100, keyframes: [] },
        },
    }
}
