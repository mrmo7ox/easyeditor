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
        masks: [],
        transform: {
            ...makeDefaultTransform(comp.width, comp.height),
            fontSize: { value: options.fontSize || 100, keyframes: [] },
            tracking: { value: options.tracking || 0, keyframes: [] },
            lineHeight: { value: options.lineHeight || 1.2, keyframes: [] },
            strokeWidth: { value: options.strokeWidth || 0, keyframes: [] },
            textSkew: { value: 0, keyframes: [] },
            textSkewAxis: { value: 0, keyframes: [] },
            textBlur: { value: 0, keyframes: [] },

            // After Effects Range Selector (Range Line Sweeper)
            rangeStart: { value: 0, keyframes: [] },
            rangeEnd: { value: 100, keyframes: [] },
            rangeOffset: { value: 0, keyframes: [] },
            rangeSmoothness: { value: 100, keyframes: [] },

            // Character Animators
            charOffsetX: { value: 0, keyframes: [] },
            charOffsetY: { value: 0, keyframes: [] },
            charScale: { value: 1, keyframes: [] },
            charScaleX: { value: 1, keyframes: [] },
            charScaleY: { value: 1, keyframes: [] },
            charRotation: { value: 0, keyframes: [] },
            charOpacity: { value: 100, keyframes: [] },
        },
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
