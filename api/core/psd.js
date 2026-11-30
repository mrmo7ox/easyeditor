import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { generateId } from '../../src/utils.js'
import { readPsdData } from '../../src/psd/readPsdData.js'
import { convertPsdToComposition, getPsdMergedImage, psdBaseName } from '../../src/psd/psdComposition.js'
import { encodePng } from './png.js'
import { invalid } from './errors.js'
import { setActiveComposition, summarizeAsset, summarizeComposition } from './projectModel.js'

const MAX_PSD_BYTES = 2 * 1024 * 1024 * 1024
const PSD_EXTENSIONS = new Set(['psd', 'psb'])

async function readPsdFile(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw invalid('filePath must be an absolute path')
  const resolved = path.resolve(filePath)
  const extension = path.extname(resolved).slice(1).toLowerCase()
  if (!PSD_EXTENSIONS.has(extension)) throw invalid('Only .psd and .psb files can be imported with import_psd')
  let stat
  try {
    stat = await fs.stat(resolved)
  } catch {
    throw invalid(`File not found: ${resolved}`)
  }
  if (!stat.isFile()) throw invalid(`Not a regular file: ${resolved}`)
  if (stat.size === 0 || stat.size > MAX_PSD_BYTES) throw invalid('Photoshop files must be between 1 byte and 2 GB')
  try {
    return { resolved, psd: readPsdData(await fs.readFile(resolved)) }
  } catch (err) {
    throw invalid(`Could not read the Photoshop file: ${err?.message || 'unknown error'}`)
  }
}

function createImageAssetWriter(context, tempDir) {
  return async (image) => {
    const id = generateId('a_')
    const mediaFile = `${id}.png`
    const tempPath = path.join(tempDir, mediaFile)
    await fs.writeFile(tempPath, encodePng(image))
    const size = await context.importMediaFile(mediaFile, tempPath)
    return {
      id,
      name: image.name,
      type: 'image',
      duration: null,
      width: image.width,
      height: image.height,
      url: null,
      thumbnailUrl: null,
      file: { mediaFile, name: image.name, type: 'image/png', size, lastModified: Date.now() }
    }
  }
}

export async function importPsdIntoProject(project, context, input) {
  const { resolved, psd } = await readPsdFile(input.filePath)
  const name = input.name || psdBaseName(path.basename(resolved))
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'easyeditor-psd-'))
  try {
    const createImageAsset = createImageAssetWriter(context, tempDir)
    if (input.mode === 'merged') {
      const merged = getPsdMergedImage(psd)
      if (!merged) throw invalid('This Photoshop file has no merged image. Re-save it with "Maximize Compatibility" on, or use mode "composition".')
      const asset = await createImageAsset({ ...merged, name: `${name}.png` })
      project.data.assets.push(asset)
      return { asset: summarizeAsset(asset), composition: null, summary: null }
    }
    const result = await convertPsdToComposition(psd, {
      name,
      fps: input.fps ?? 30,
      duration: input.duration ?? 10,
      options: {
        editableText: input.editableText,
        vectorShapes: input.vectorShapes,
        layerStyles: input.layerStyles,
        includeHidden: input.includeHidden
      },
      createImageAsset
    })
    project.data.assets.push(...result.imageAssets, ...result.compositions)
    if (input.makeActive !== false) setActiveComposition(project.data, result.rootComposition.id)
    return {
      asset: null,
      composition: summarizeComposition(result.rootComposition),
      nestedCompositions: result.compositions.slice(1).map(comp => ({ id: comp.id, name: comp.name })),
      summary: result.summary
    }
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
}
