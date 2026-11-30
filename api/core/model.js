import { promises as fs } from 'node:fs'
import path from 'node:path'
import { generateId } from '../../src/utils.js'
import { buildModelAsset, describeModelImport, inspectObjText, MAX_MODEL_BYTES, parseMtlText } from '../../src/models/objModel.js'
import { invalid } from './errors.js'
import { importMediaIntoProject } from './media.js'

const MAX_MTL_BYTES = 8 * 1024 * 1024
const TEXTURE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

async function statFile(filePath) {
  try {
    const stat = await fs.stat(filePath)
    return stat.isFile() ? stat : null
  } catch {
    return null
  }
}

function isInside(directory, candidate) {
  const relative = path.relative(directory, candidate)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

async function findCompanion(directory, reference, extensions) {
  const cleaned = String(reference || '').replace(/\\/g, '/').trim()
  if (!cleaned) return null
  const extension = path.extname(cleaned).slice(1).toLowerCase()
  if (!extensions.has(extension)) return null
  const direct = path.resolve(directory, cleaned)
  const candidates = isInside(directory, direct) ? [direct] : []
  candidates.push(path.join(directory, path.basename(cleaned)))
  for (const candidate of candidates) {
    if (await statFile(candidate)) return candidate
  }
  return null
}

async function readMaterials(directory, libraries) {
  const materials = []
  for (const library of libraries) {
    const mtlPath = await findCompanion(directory, library, new Set(['mtl']))
    const stat = mtlPath ? await statFile(mtlPath) : null
    if (!stat || stat.size > MAX_MTL_BYTES) continue
    materials.push(...parseMtlText(await fs.readFile(mtlPath, 'utf8')))
  }
  return materials
}

async function importTextures(project, context, directory, materials) {
  const missing = []
  const importedByPath = new Map()
  for (const material of materials) {
    if (!material.map) continue
    const texturePath = await findCompanion(directory, material.map, TEXTURE_EXTENSIONS)
    if (!texturePath) {
      missing.push(path.basename(material.map))
      continue
    }
    if (!importedByPath.has(texturePath)) {
      const asset = await importMediaIntoProject(project, context, { filePath: texturePath })
      importedByPath.set(texturePath, asset.id)
    }
    material.mapAssetId = importedByPath.get(texturePath)
  }
  return { missing: [...new Set(missing)], textureAssetIds: [...importedByPath.values()] }
}

export async function importModelIntoProject(project, context, { filePath, name }) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw invalid('filePath must be an absolute path')
  const resolved = path.resolve(filePath)
  if (path.extname(resolved).toLowerCase() !== '.obj') throw invalid('filePath must point to a .obj file')
  const stat = await statFile(resolved)
  if (!stat) throw invalid(`File not found: ${resolved}`)
  if (stat.size === 0 || stat.size > MAX_MODEL_BYTES) throw invalid('Model files must be between 1 byte and 512 MB')

  const info = inspectObjText(await fs.readFile(resolved, 'utf8'))
  if (info.vertices === 0 || info.faces === 0) throw invalid('The .obj file has no faces to draw')

  const directory = path.dirname(resolved)
  const materials = await readMaterials(directory, info.libraries)
  const { missing, textureAssetIds } = await importTextures(project, context, directory, materials)

  const assetId = generateId('a_')
  const mediaFile = `${assetId}.obj`
  const copiedSize = await context.importMediaFile(mediaFile, resolved)
  const displayName = name || path.basename(resolved)
  const asset = buildModelAsset({
    id: assetId,
    name: displayName,
    info,
    materials,
    file: { mediaFile, name: displayName, type: 'model/obj', size: copiedSize, lastModified: Math.round(stat.mtimeMs) },
  })
  project.data.assets.push(asset)
  return { asset, textureAssetIds, summary: describeModelImport(info, materials, missing) }
}
