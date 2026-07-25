import { LAYER_TYPES, LAYER_META, makeDefaultTransform } from './LayerTypes';

export const createTextLayer = (comp, text = 'New Text', options = {}) => {
    return {
        id: 't' + Date.now(),
        name: text.substring(0, 15) || 'Text Layer',
        type: LAYER_TYPES.TEXT,
        color: LAYER_META[LAYER_TYPES.TEXT].color,
        visible: true,
        locked: false,
        expanded: false,
        blendMode: 'source-over',
        motionBlur: false,
        transform: makeDefaultTransform(comp.width, comp.height),
        textOptions: {
            text: text,
            fontFamily: options.fontFamily || 'Arial',
            fontSize: options.fontSize || 100,
            fillColor: options.fillColor || '#ffffff',
            tracking: options.tracking || 0,
            lineHeight: options.lineHeight || 1.2,
        },
        effects: [],
        clips: [{
            id: 'c' + Date.now(),
            assetId: null,
            start: 0,
            duration: Math.min(10, comp.duration),
            isText: true
        }]
    };
};
