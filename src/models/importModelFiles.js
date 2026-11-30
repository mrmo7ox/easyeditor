import useStore from '../store/useStore'
import { generateId, getMediaMetadata, revokeMediaUrl } from '../utils'
import { buildModelAsset, describeModelImport, fileBaseName, findCompanionFile, inspectObjText, MAX_MODEL_BYTES, parseMtlText } from './objModel'

const IMAGE_FILE = /\.(png|jpe?g|gif|webp)$/i

export const isModelFile = (file) => /\.obj$/i.test(file?.name || '')

export const isModelCompanionFile = (file) => /\.mtl$/i.test(file?.name || '')

async function readMaterials(info, files) {
    const materials = []
    const libraries = info.libraries.length > 0 ? info.libraries : files.filter(isModelCompanionFile).map(f => f.name)
    for (const library of libraries) {
        const mtlFile = findCompanionFile(library, files.filter(isModelCompanionFile))
        if (mtlFile) materials.push(...parseMtlText(await mtlFile.text()))
    }
    return materials
}

async function createTextureAsset(file) {
    const metadata = await getMediaMetadata(file, 'image')
    if (!metadata.width) {
        revokeMediaUrl(metadata.url)
        return null
    }
    return {
        id: generateId('a_'),
        name: file.name,
        type: 'image',
        duration: null,
        width: metadata.width,
        height: metadata.height,
        url: metadata.url,
        thumbnailUrl: metadata.url,
        file,
    }
}

async function prepareOneModel(objFile, files, texturesByName, consumed) {
    if (objFile.size === 0 || objFile.size > MAX_MODEL_BYTES) throw new Error(`${objFile.name} must be between 1 byte and 512 MB`)
    const info = inspectObjText(await objFile.text())
    if (info.vertices === 0 || info.faces === 0) throw new Error(`${objFile.name} has no faces to draw`)

    const materials = await readMaterials(info, files)
    const textureAssets = []
    const missing = []
    for (const material of materials) {
        if (!material.map) continue
        const key = fileBaseName(material.map)
        if (!texturesByName.has(key)) {
            const textureFile = findCompanionFile(material.map, files.filter(f => IMAGE_FILE.test(f.name)))
            const asset = textureFile ? await createTextureAsset(textureFile) : null
            texturesByName.set(key, asset)
            if (asset) {
                textureAssets.push(asset)
                consumed.add(textureFile)
            }
        }
        const textureAsset = texturesByName.get(key)
        if (textureAsset) material.mapAssetId = textureAsset.id
        else missing.push(material.map.split(/[\\/]/).pop())
    }

    const url = URL.createObjectURL(objFile)
    const asset = buildModelAsset({ id: generateId('a_'), name: objFile.name, info, materials, url, file: objFile })
    return { assets: [...textureAssets, asset], summary: { name: objFile.name, ...describeModelImport(info, materials, [...new Set(missing)]) } }
}

export async function prepareModelImport(fileList) {
    const files = Array.from(fileList || [])
    const objFiles = files.filter(isModelFile)
    const consumed = new Set([...objFiles, ...files.filter(isModelCompanionFile)])
    const texturesByName = new Map()
    const assets = []
    const summaries = []
    const errors = []
    for (const objFile of objFiles) {
        try {
            const prepared = await prepareOneModel(objFile, files, texturesByName, consumed)
            assets.push(...prepared.assets)
            summaries.push(prepared.summary)
        } catch (err) {
            errors.push(err?.message || `Could not read ${objFile.name}`)
        }
    }
    return { assets, summaries, errors, consumed }
}

export function reportModelImport({ summaries, errors }) {
    const { addToast } = useStore.getState()
    summaries.forEach((summary) => {
        const textures = summary.textures > 0 ? `, ${summary.textures} texture${summary.textures === 1 ? '' : 's'}` : ''
        addToast(`${summary.faces.toLocaleString()} faces, ${summary.materials} material${summary.materials === 1 ? '' : 's'}${textures}`, 'success', `Imported ${summary.name}`)
        if (summary.warnings.length > 0) addToast(summary.warnings.join(' '), 'info', '3D model imported with warnings', 8000)
    })
    errors.forEach(message => addToast(message, 'error', '3D Model Import Failed'))
}

export async function importModelFiles(fileList) {
    const prepared = await prepareModelImport(fileList)
    if (prepared.assets.length > 0) {
        const store = useStore.getState()
        store.commitHistory('Import 3D Model')
        store.addAssets(prepared.assets, { skipHistory: true })
    }
    reportModelImport(prepared)
    return prepared
}
