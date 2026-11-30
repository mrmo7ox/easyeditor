import useStore from '../store/useStore'
import { generateId } from '../utils'
import { readPsdData } from './readPsdData'
import { convertPsdToComposition, getPsdMergedImage, psdBaseName } from './psdComposition'

export const isPsdFile = (file) => /\.(psd|psb)$/i.test(file?.name || '')

async function encodePngFile(image) {
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    const pixels = ctx.createImageData(image.width, image.height)
    pixels.data.set(image.data)
    ctx.putImageData(pixels, 0, 0)
    const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((result) => (result ? resolve(result) : reject(new Error(`Could not encode "${image.name}"`))), 'image/png')
    })
    canvas.width = 0
    canvas.height = 0
    return new File([blob], image.name, { type: 'image/png' })
}

async function createImageAsset(image) {
    const file = await encodePngFile(image)
    const url = URL.createObjectURL(file)
    return {
        id: generateId('a_'),
        name: image.name,
        type: 'image',
        duration: null,
        width: image.width,
        height: image.height,
        url,
        thumbnailUrl: url,
        file,
    }
}

export async function importPsdFile(file, options) {
    const psd = readPsdData(await file.arrayBuffer())
    const store = useStore.getState()
    const activeComp = store.getActiveComposition()
    const name = psdBaseName(file.name)

    if (options.mode === 'merged') {
        const merged = getPsdMergedImage(psd)
        if (!merged) throw new Error('This file has no merged image. Re-save it in Photoshop with "Maximize Compatibility" on, or import it as a composition.')
        const asset = await createImageAsset({ ...merged, name: `${name}.png` })
        store.commitHistory('Import Photoshop File')
        store.addAsset(asset, { skipHistory: true })
        return { asset, summary: null }
    }

    const result = await convertPsdToComposition(psd, {
        name,
        fps: activeComp?.fps || 30,
        duration: activeComp?.duration || 10,
        options,
        createImageAsset,
    })
    store.commitHistory('Import Photoshop File')
    ;[...result.imageAssets, ...result.compositions].forEach((asset) => store.addAsset(asset, { skipHistory: true }))
    store.setActiveCompositionId(result.rootComposition.id)
    return { composition: result.rootComposition, summary: result.summary }
}
