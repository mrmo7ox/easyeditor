import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes.js'
import { generateId } from '../utils.js'

export function createShapeLayer(comp, name = 'Shape Layer', paths = [], fill = '#ffffff', stroke = null, strokeWidth = 0) {
    const meta = LAYER_META[LAYER_TYPES.SHAPE]
    const id = generateId('track_')
    return {
        id,
        name: name || ('Shape ' + id.slice(6, 9)),
        type: LAYER_TYPES.SHAPE,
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
            isShape: true,
            paths: paths,
            fill: fill,
            stroke: stroke,
            strokeWidth: strokeWidth
        }]
    }
}
