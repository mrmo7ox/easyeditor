import { initializeCanvas, readPsd } from 'ag-psd'
import { PSD_READ_OPTIONS } from './psdComposition.js'

const createPixelData = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })

const canvasUnavailable = () => {
    throw new Error('This Photoshop file needs canvas rendering, which is not available here')
}

export function readPsdData(buffer) {
    if (typeof document === 'undefined') initializeCanvas(canvasUnavailable, createPixelData)
    return readPsd(buffer, PSD_READ_OPTIONS)
}
