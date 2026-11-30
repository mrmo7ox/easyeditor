import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'
import { generateId } from '../utils.js'

export function createSolidLayer(comp, name = 'Solid', color = '#ffffff', width = 100, height = 100) {
    const meta = LAYER_META[LAYER_TYPES.SOLID]
    const id = generateId('track_')
    return {
        id,
        name: name || ('Solid ' + id.slice(6, 9)),
        type: LAYER_TYPES.SOLID,
        color: meta.color,
        visible: true,
        locked: false,
        motionBlur: false,
        blendMode: 'normal',
        transform: makeDefaultTransform(comp.width, comp.height),
        parentId: null,
        masks: [],
        clips: [{
            id: generateId('clip_'),
            assetId: null,
            start: 0,
            duration: comp.duration,
            inPoint: 0,
            isSolid: true,
            solidColor: color,
            solidWidth: width,
            solidHeight: height
        }]
    }
}
