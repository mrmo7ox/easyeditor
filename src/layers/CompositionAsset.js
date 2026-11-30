import { generateId } from '../utils.js'

export function createCompositionAsset({ name, width, height, fps = 30, duration = 10, bgColor = '#000000' }) {
    return {
        id: generateId('comp_'),
        type: 'composition',
        name,
        width,
        height,
        fps,
        duration,
        bgColor,
        shutterAngle: 180,
        shutterSamples: 8,
        motionBlurEnabled: false,
        workArea: [0, duration],
        markers: [],
        tracks: []
    }
}
