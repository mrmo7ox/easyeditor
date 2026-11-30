import { MODEL_LAYER_SIZE } from './modelOptions.js'

export const MODEL_FILE_EXTENSIONS = ['obj']
export const MAX_MODEL_BYTES = 512 * 1024 * 1024

const MAX_MATERIALS = 256

const restOfLine = (line, keyword) => line.slice(keyword.length).trim()

export function inspectObjText(text) {
    let vertices = 0
    let faces = 0
    let normals = 0
    let uvs = 0
    const libraries = []
    const materialNames = new Set()
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]

    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (line.startsWith('v ')) {
            const parts = line.split(/\s+/)
            for (let axis = 0; axis < 3; axis++) {
                const value = Number(parts[axis + 1])
                if (!Number.isFinite(value)) continue
                if (value < min[axis]) min[axis] = value
                if (value > max[axis]) max[axis] = value
            }
            vertices++
        } else if (line.startsWith('f ')) {
            faces++
        } else if (line.startsWith('vn ')) {
            normals++
        } else if (line.startsWith('vt ')) {
            uvs++
        } else if (line.startsWith('mtllib ')) {
            const name = restOfLine(line, 'mtllib')
            if (name && !libraries.includes(name)) libraries.push(name)
        } else if (line.startsWith('usemtl ')) {
            const name = restOfLine(line, 'usemtl')
            if (name) materialNames.add(name)
        }
    }

    const hasBounds = vertices > 0 && min.every(Number.isFinite)
    return {
        vertices,
        faces,
        hasNormals: normals > 0,
        hasUvs: uvs > 0,
        libraries,
        materialNames: [...materialNames].slice(0, MAX_MATERIALS),
        bounds: hasBounds ? { min, max } : null,
    }
}

const clamp01 = (value) => Math.min(1, Math.max(0, value))

const toHexChannel = (value) => Math.round(clamp01(value) * 255).toString(16).padStart(2, '0')

function parseColor(rest) {
    const [r, g, b] = rest.split(/\s+/).map(Number)
    if (![r, g, b].every(Number.isFinite)) return null
    return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`
}

function parseTextureReference(rest) {
    const tokens = rest.split(/\s+/)
    const optionArity = { '-blendu': 1, '-blendv': 1, '-bm': 1, '-boost': 1, '-cc': 1, '-clamp': 1, '-imfchan': 1, '-mm': 2, '-o': 3, '-s': 3, '-t': 3, '-texres': 1, '-type': 1 }
    let index = 0
    while (index < tokens.length && optionArity[tokens[index]] !== undefined) index += 1 + optionArity[tokens[index]]
    const name = tokens.slice(index).join(' ').trim()
    return name || null
}

const roughnessFromShininess = (ns) => clamp01(Math.sqrt(2 / (Math.max(0, ns) + 2)))

export function parseMtlText(text) {
    const materials = []
    let current = null
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#')) continue
        const keyword = line.split(/\s+/, 1)[0]
        const rest = restOfLine(line, keyword)
        if (keyword === 'newmtl') {
            if (materials.length >= MAX_MATERIALS) break
            current = { name: rest, color: '#cccccc', opacity: 1, roughness: 0.6, emissive: null, map: null, mapAssetId: null }
            materials.push(current)
            continue
        }
        if (!current) continue
        if (keyword === 'Kd') current.color = parseColor(rest) || current.color
        else if (keyword === 'Ke') current.emissive = parseColor(rest) === '#000000' ? null : parseColor(rest)
        else if (keyword === 'Ns' && Number.isFinite(Number(rest))) current.roughness = roughnessFromShininess(Number(rest))
        else if (keyword === 'd' && Number.isFinite(Number(rest))) current.opacity = clamp01(Number(rest))
        else if (keyword === 'Tr' && Number.isFinite(Number(rest))) current.opacity = clamp01(1 - Number(rest))
        else if (keyword === 'map_Kd') current.map = parseTextureReference(rest)
    }
    return materials
}

export const fileBaseName = (reference) => String(reference || '').split(/[\\/]/).pop().toLowerCase()

export function findCompanionFile(reference, candidates, getName = (c) => c.name) {
    const wanted = fileBaseName(reference)
    if (!wanted) return null
    return candidates.find(candidate => fileBaseName(getName(candidate)) === wanted) || null
}

export function buildModelAsset({ id, name, info, materials, url = null, thumbnailUrl = null, file }) {
    return {
        id,
        name,
        type: 'model',
        duration: null,
        width: MODEL_LAYER_SIZE,
        height: MODEL_LAYER_SIZE,
        url,
        thumbnailUrl,
        file,
        model: {
            format: 'obj',
            vertices: info.vertices,
            faces: info.faces,
            bounds: info.bounds,
            materials: materials.map(({ name: materialName, color, opacity, roughness, emissive, mapAssetId }) => ({
                name: materialName, color, opacity, roughness, emissive, mapAssetId: mapAssetId || null,
            })),
        },
    }
}

export function describeModelImport(info, materials, missingTextures) {
    const warnings = []
    if (info.libraries.length > 0 && materials.length === 0) warnings.push(`Material file ${info.libraries.join(', ')} was not found, so the model uses a plain material.`)
    if (missingTextures.length > 0) warnings.push(`Missing textures: ${missingTextures.join(', ')}. Select them together with the .obj file to include them.`)
    return { vertices: info.vertices, faces: info.faces, materials: materials.length, textures: materials.filter(m => m.mapAssetId).length, warnings }
}
