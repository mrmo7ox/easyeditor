import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { LAYER_TYPES } from '../../src/layers/LayerTypes.js'
import { BLEND_MODE_IDS } from '../../src/utils/blendModes.js'
import { cameraStyleFileName, METADATA_TEXT_FIELDS, normalizeExportMetadata, PHONE_DEVICES } from '../../src/engine/exportMetadata.js'
import { AUDIO_BITRATES, AUDIO_FORMATS, VIDEO_FORMATS, VIDEO_HEIGHTS, YoutubeError, buildYoutubeFileName, downloadYoutube, probeYoutube } from '../../server/youtube.js'
import { LAYER_TYPE_DESCRIPTIONS, listLayerEffects, listTextAnimations, propertiesForLayerType } from './catalog.js'
import { ApiError, invalid } from './errors.js'
import { importMediaIntoProject, SUPPORTED_MEDIA_EXTENSIONS } from './media.js'
import { importPsdIntoProject } from './psd.js'
import { importModelIntoProject } from './model.js'
import { MODEL_MATERIALS } from '../../src/models/modelOptions.js'
import { ANIMATION_PRESET_NAMES, applyAnimationPreset, listAnimationPresets } from './presets.js'
import * as model from './projectModel.js'
import { prepareOutputPath, runRenderJob } from './render.js'
import { validate } from './schema.js'
import { API_GUIDE } from './guide.js'
import { ANCHOR_KEYFRAME_MODES, ANCHOR_PRESETS } from '../../src/hooks/anchorPoint.js'

const EASINGS = ['linear', 'hold', 'ease-in', 'ease-out', 'ease-in-out', 'bezier', 'bounce', 'elastic']

const S = {
  projectId: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,80}$', description: 'Project id from list_projects or create_project' },
  compositionId: { type: 'string', minLength: 1, maxLength: 120, description: 'Composition id. Defaults to the project\'s active composition.' },
  layerId: { type: 'string', minLength: 1, maxLength: 120, description: 'Layer (track) id from get_project' },
  name: { type: 'string', minLength: 1, maxLength: 200 },
  seconds: { type: 'number', minimum: 0, maximum: 86400 },
  positiveSeconds: { type: 'number', exclusiveMinimum: 0, maximum: 86400 },
  color: { type: 'string', pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$', description: 'Hex color like #ff8800' },
  vec2: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
  index: { type: 'integer', minimum: 0, description: 'Stack position, 0 = top layer' },
  dimension: { type: 'integer', minimum: 16, maximum: 8192 }
}

const propertyValue = { anyOf: [{ type: 'number' }, S.vec2, { type: 'string', maxLength: 200 }, { type: 'boolean' }] }

const keyframeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['time', 'value'],
  properties: {
    time: { ...S.seconds, description: 'Absolute composition time in seconds' },
    value: propertyValue,
    easing: { type: 'string', enum: EASINGS, default: 'linear', description: 'Easing from this keyframe to the next' },
    handleIn: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, additionalProperties: false },
    handleOut: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, additionalProperties: false }
  }
}

const effectParamValue = {
  anyOf: [
    propertyValue,
    { type: 'object', additionalProperties: false, required: ['keyframes'], properties: { keyframes: { type: 'array', items: keyframeSchema, minItems: 1, maxItems: 500 }, mode: { type: 'string', enum: ['replace', 'merge'] } } },
    { type: 'object', additionalProperties: false, required: ['value'], properties: { value: propertyValue, time: S.seconds } }
  ]
}

const exportMetadataSchema = {
  type: 'object',
  additionalProperties: false,
  description: 'File metadata written into the export. profile "phone" makes an MP4/MOV look like it was recorded on a phone (Apple QuickTime keys: make, model, software, creation date, GPS). WebM always gets standard tags.',
  properties: {
    profile: { type: 'string', enum: ['standard', 'phone'], default: 'standard' },
    ...Object.fromEntries(METADATA_TEXT_FIELDS.map(({ id, maxLength }) => [id, { type: 'string', maxLength }])),
    creationDate: { type: 'string', maxLength: 40, description: 'ISO date of the recording, e.g. 2026-06-14T18:32:00+02:00. Defaults to the time of the render.' },
    deviceId: { type: 'string', enum: [...PHONE_DEVICES.map(d => d.id), 'custom'], description: 'Phone preset. Use custom with make and model for any other device.' },
    make: { type: 'string', maxLength: 100 },
    model: { type: 'string', maxLength: 100 },
    software: { type: 'string', maxLength: 100, description: 'OS version string. Defaults to the version of the preset device.' },
    latitude: { type: 'number', minimum: -90, maximum: 90 },
    longitude: { type: 'number', minimum: -180, maximum: 180 },
    altitude: { type: 'number', minimum: -1000, maximum: 100000 },
    cameraFileName: { type: 'boolean', default: false, description: 'Name the default output IMG_1234.MOV like a phone. Ignored when outputPath is given.' }
  }
}

const effectParams = { type: 'object', additionalProperties: effectParamValue, description: 'Map of controlId -> value, {keyframes:[...]}, or {value, time}. See list_effects for control ids.' }

const textOptionsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    text: { type: 'string', maxLength: 5000 },
    fontFamily: { type: 'string', maxLength: 100 },
    fontSize: { type: 'number', minimum: 1, maximum: 2000 },
    fontWeight: { anyOf: [{ type: 'string', maxLength: 20 }, { type: 'number' }] },
    fillColor: S.color,
    tracking: { type: 'number' },
    lineHeight: { type: 'number', minimum: 0.1, maximum: 10 },
    strokeEnabled: { type: 'boolean' },
    strokeColor: S.color,
    strokeWidth: { type: 'number', minimum: 0, maximum: 200 },
    shadowEnabled: { type: 'boolean' },
    shadowColor: S.color,
    shadowBlur: { type: 'number', minimum: 0, maximum: 200 },
    textTransform: { type: 'string', enum: ['none', 'uppercase', 'lowercase', 'capitalize'] },
    align: { type: 'string', enum: ['left', 'center', 'right'], description: 'Alignment of multi-line text inside the layer' }
  }
}

const pointSchema = {
  type: 'object',
  required: ['x', 'y'],
  additionalProperties: false,
  properties: {
    x: { type: 'number' }, y: { type: 'number' },
    handleIn: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, additionalProperties: false },
    handleOut: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, additionalProperties: false }
  }
}

const shapePathSchema = {
  type: 'object',
  required: ['type'],
  additionalProperties: false,
  description: 'Coordinates are layer-local pixels; (0,0) is the layer position (anchor).',
  properties: {
    type: { type: 'string', enum: ['rect', 'ellipse', 'path'] },
    x: { type: 'number', description: 'Center x (rect/ellipse)' },
    y: { type: 'number', description: 'Center y (rect/ellipse)' },
    width: { type: 'number', minimum: 0 }, height: { type: 'number', minimum: 0 },
    roundness: { type: 'number', minimum: 0 },
    rx: { type: 'number', minimum: 0 }, ry: { type: 'number', minimum: 0 },
    points: { type: 'array', items: pointSchema, maxItems: 2000 },
    closed: { type: 'boolean' }
  }
}

const commonLayerFields = {
  name: S.name,
  index: S.index,
  start: { ...S.seconds, description: 'When the layer starts in the composition (seconds)' },
  duration: { ...S.positiveSeconds, description: 'How long the layer lasts (seconds)' },
  position: { ...S.vec2, description: '[x, y] in composition pixels (center is [width/2, height/2])' },
  scale: { ...S.vec2, description: '[x%, y%]' },
  rotation: { type: 'number', description: 'Degrees (Z rotation for 3D layers)' },
  opacity: { type: 'number', minimum: 0, maximum: 100 },
  threeD: { type: 'boolean', description: 'Make this a 3D layer so positionZ, rotationX and rotationY take effect with perspective' },
  positionZ: { type: 'number', description: '3D layers only: distance from the composition plane in pixels (positive is farther away)' },
  rotationX: { type: 'number', description: '3D layers only: tilt around the horizontal axis in degrees' },
  rotationY: { type: 'number', description: '3D layers only: turn around the vertical axis in degrees' },
  blendMode: { type: 'string', enum: BLEND_MODE_IDS, description: 'lighter is Add' },
  parentId: { anyOf: [S.layerId, { type: 'null' }], description: 'Parent layer id, or null to unparent' },
  visible: { type: 'boolean' }
}

const layerTarget = { projectId: S.projectId, compositionId: S.compositionId, layerId: S.layerId }

const modelOptionsSchema = {
  type: 'object',
  additionalProperties: false,
  description: 'How a 3D model layer is drawn. Animate rotation, spin, size and lighting with set_property / set_keyframes on the model properties (see list_layer_types).',
  properties: {
    material: { type: 'string', enum: MODEL_MATERIALS.map(m => m.id), description: MODEL_MATERIALS.map(m => `${m.id}: ${m.label}`).join('; ') },
    color: { ...S.color, description: 'Base color for the metal, glossy, plastic and clay materials' },
    wireframe: { type: 'boolean', description: 'Draw only the mesh edges' },
    flatShading: { type: 'boolean', description: 'Faceted low-poly look instead of smooth surfaces' }
  }
}

const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required })

const compositionSettings = (defaultName) => object({
  name: { ...S.name, default: defaultName },
  width: { ...S.dimension, default: 1920 },
  height: { ...S.dimension, default: 1080 },
  fps: { type: 'number', minimum: 1, maximum: 240, default: 30 },
  duration: { ...S.positiveSeconds, default: 10 },
  bgColor: { ...S.color, default: '#000000' },
  makeActive: { type: 'boolean', default: true, description: 'Open the composition in a timeline tab and make it active (false keeps it as a precomp asset only)' }
})

const PROJECT_COMPOSITION = compositionSettings('Main Comp')
const NEW_COMPOSITION = compositionSettings('Comp')

function withComp(services, input, mutate) {
  return services.repo.mutate(input.projectId, (project, context) => {
    const comp = model.getComposition(project.data, input.compositionId)
    return mutate(comp, project, context)
  })
}

function withLayer(services, input, mutate) {
  return withComp(services, input, (comp, project, context) => mutate(model.getLayer(comp, input.layerId), comp, project, context))
}

const youtubeError = (err) => err instanceof YoutubeError ? new ApiError('youtube_failed', err.message, 502) : err

const OPERATIONS = [
  {
    name: 'get_api_guide',
    description: 'Read this first. Explains the EasyEditor project model (compositions, layers, time, coordinates, properties, keyframes, effects) and the recommended workflow.',
    inputSchema: object({}),
    readOnly: true,
    run: () => ({ guide: API_GUIDE })
  },
  {
    name: 'list_effects',
    description: 'List every layer effect (video and audio) with its control ids, types, ranges and defaults.',
    inputSchema: object({ category: { type: 'string', maxLength: 60, description: 'Optional category filter, e.g. Blur, Color, Stylize, Audio' } }),
    readOnly: true,
    run: (input) => ({ effects: listLayerEffects().filter(e => !input.category || e.category.toLowerCase().includes(input.category.toLowerCase())) })
  },
  {
    name: 'list_text_animations',
    description: 'List per-character text animations (typewriter, fade/slide/scale in and out, wave, glitch...). Apply them to text layers with add_effect.',
    inputSchema: object({}),
    readOnly: true,
    run: () => ({ animations: listTextAnimations() })
  },
  {
    name: 'list_animation_presets',
    description: 'List keyframe animation presets (fade, slide, pop, spin, ken-burns) usable with apply_animation_preset.',
    inputSchema: object({}),
    readOnly: true,
    run: () => ({ presets: listAnimationPresets() })
  },
  {
    name: 'list_layer_types',
    description: 'List layer types, how to create each one and which animatable properties each has.',
    inputSchema: object({}),
    readOnly: true,
    run: () => ({ layerTypes: LAYER_TYPE_DESCRIPTIONS.map(entry => ({ ...entry, properties: propertiesForLayerType(entry.type) })) })
  },
  {
    name: 'list_projects',
    description: 'List saved EasyEditor projects, most recently modified first.',
    inputSchema: object({}),
    readOnly: true,
    run: async (_input, services) => ({ projectsRoot: services.repo.rootDir, projects: await services.repo.list() })
  },
  {
    name: 'create_project',
    description: 'Create a new project. By default it also creates a first composition (1920x1080, 30 fps, 10 s) and makes it active.',
    inputSchema: object({
      name: { ...S.name, default: 'Untitled Project' },
      composition: PROJECT_COMPOSITION,
      withComposition: { type: 'boolean', default: true }
    }),
    run: async (input, services) => {
      const { project, result } = await services.repo.create(input.name, (draft) => input.withComposition
        ? model.createComposition(draft.data, validate(PROJECT_COMPOSITION, input.composition || {}, 'composition'))
        : null)
      return { projectId: project.id, name: project.name, location: services.repo.location(project.id), compositionId: result?.id ?? null }
    }
  },
  {
    name: 'get_project',
    description: 'Read a project: assets, compositions and layers. Set detailed=true to include every property value and keyframe.',
    inputSchema: object({ projectId: S.projectId, detailed: { type: 'boolean', default: false } }, ['projectId']),
    readOnly: true,
    run: async (input, services) => model.summarizeProject(await services.repo.read(input.projectId), { detailed: input.detailed })
  },
  {
    name: 'get_layer',
    description: 'Read one layer with all its properties, keyframes, effects (with current parameter values) and masks.',
    inputSchema: object(layerTarget, ['projectId', 'layerId']),
    readOnly: true,
    run: async (input, services) => {
      const project = await services.repo.read(input.projectId)
      const comp = model.getComposition(project.data, input.compositionId)
      return model.summarizeLayer(model.getLayer(comp, input.layerId), { detailed: true })
    }
  },
  {
    name: 'rename_project',
    description: 'Rename a project.',
    inputSchema: object({ projectId: S.projectId, name: S.name }, ['projectId', 'name']),
    run: (input, services) => services.repo.mutate(input.projectId, (project) => {
      project.name = input.name
      return { projectId: project.id, name: project.name }
    })
  },
  {
    name: 'delete_project',
    description: 'Permanently delete a project and its media. Requires confirm: true.',
    inputSchema: object({ projectId: S.projectId, confirm: { type: 'boolean', const: true, description: 'Must be true' } }, ['projectId', 'confirm']),
    destructive: true,
    run: async (input, services) => {
      await services.repo.delete(input.projectId)
      return { deleted: input.projectId }
    }
  },
  {
    name: 'create_composition',
    description: 'Create a composition (a timeline with its own size, frame rate and duration).',
    inputSchema: object({
      projectId: S.projectId,
      composition: NEW_COMPOSITION
    }, ['projectId']),
    run: (input, services) => services.repo.mutate(input.projectId, (project) => {
      const settings = validate(NEW_COMPOSITION, input.composition || {}, 'composition')
      return model.summarizeComposition(model.createComposition(project.data, settings))
    })
  },
  {
    name: 'update_composition',
    description: 'Change composition settings (name, size, fps, duration, background, work area).',
    inputSchema: object({
      projectId: S.projectId, compositionId: S.compositionId,
      name: S.name, width: S.dimension, height: S.dimension,
      fps: { type: 'number', minimum: 1, maximum: 240 },
      duration: S.positiveSeconds, bgColor: S.color,
      workArea: { type: 'array', items: S.seconds, minItems: 2, maxItems: 2 },
      motionBlurEnabled: { type: 'boolean' }
    }, ['projectId']),
    run: (input, services) => services.repo.mutate(input.projectId, (project) => {
      const comp = model.getComposition(project.data, input.compositionId)
      return model.summarizeComposition(model.updateComposition(project.data, comp, input))
    })
  },
  {
    name: 'delete_composition',
    description: 'Delete a composition. Layers in other compositions that nest it are removed too.',
    inputSchema: object({ projectId: S.projectId, compositionId: S.compositionId }, ['projectId', 'compositionId']),
    destructive: true,
    run: (input, services) => services.repo.mutate(input.projectId, (project) => {
      model.deleteComposition(project.data, input.compositionId)
      return { deleted: input.compositionId, activeCompositionId: project.data.activeCompositionId }
    })
  },
  {
    name: 'set_active_composition',
    description: 'Make a composition the active one (what the app opens and what calls default to).',
    inputSchema: object({ projectId: S.projectId, compositionId: S.compositionId }, ['projectId', 'compositionId']),
    run: (input, services) => services.repo.mutate(input.projectId, (project) => ({ activeCompositionId: model.setActiveComposition(project.data, input.compositionId).id }))
  },
  {
    name: 'add_marker',
    description: 'Add a composition marker at a time.',
    inputSchema: object({ projectId: S.projectId, compositionId: S.compositionId, time: S.seconds, label: { type: 'string', maxLength: 200 } }, ['projectId', 'time']),
    run: (input, services) => withComp(services, input, (comp) => model.addMarker(comp, input))
  },
  {
    name: 'import_media',
    description: `Copy a local media file into the project as an asset. Supported: ${SUPPORTED_MEDIA_EXTENSIONS.join(', ')}. Optionally also place it as a layer.`,
    inputSchema: object({
      projectId: S.projectId,
      filePath: { type: 'string', minLength: 3, maxLength: 1024, description: 'Absolute path to the file on this computer' },
      name: S.name,
      addLayer: { type: 'boolean', default: false, description: 'Also add it as a layer in the composition' },
      compositionId: S.compositionId,
      start: S.seconds
    }, ['projectId', 'filePath']),
    run: (input, services) => services.repo.mutate(input.projectId, async (project, context) => {
      const asset = await importMediaIntoProject(project, context, input)
      const layer = input.addLayer
        ? model.addMediaLayer(project.data, model.getComposition(project.data, input.compositionId), { assetId: asset.id, start: input.start })
        : null
      return { asset: model.summarizeAsset(asset), layer: layer ? model.summarizeLayer(layer) : null }
    })
  },
  {
    name: 'import_psd',
    description: 'Import a Photoshop file (.psd or .psb). Mode "composition" (default) builds an editable composition: groups become nested compositions, pixel layers become image layers (layer masks and clipping masks are baked in), text becomes editable text layers, shape layers become vector shape layers, vector masks become path masks and supported layer styles become effects. Mode "merged" imports the flattened image as one image asset. Returns a summary with warnings for anything that could not be converted.',
    inputSchema: object({
      projectId: S.projectId,
      filePath: { type: 'string', minLength: 3, maxLength: 1024, description: 'Absolute path to the .psd or .psb file on this computer' },
      name: { ...S.name, description: 'Name for the composition (defaults to the file name)' },
      mode: { type: 'string', enum: ['composition', 'merged'], default: 'composition' },
      fps: { type: 'number', minimum: 1, maximum: 240, default: 30 },
      duration: { ...S.positiveSeconds, default: 10, description: 'Composition length in seconds' },
      editableText: { type: 'boolean', default: true, description: 'Convert text layers to editable text (false keeps them as pixels)' },
      vectorShapes: { type: 'boolean', default: true, description: 'Convert solid-color shape layers to vector shape layers (false keeps them as pixels)' },
      layerStyles: { type: 'boolean', default: true, description: 'Convert drop shadow, outer glow, color overlay and stroke styles to effects' },
      includeHidden: { type: 'boolean', default: true, description: 'Import hidden layers (switched off)' },
      makeActive: { type: 'boolean', default: true, description: 'Open the new composition in the editor' }
    }, ['projectId', 'filePath']),
    run: (input, services) => services.repo.mutate(input.projectId, (project, context) => importPsdIntoProject(project, context, input))
  },
  {
    name: 'delete_asset',
    description: 'Remove an asset from the project. Layers that use it are removed too.',
    inputSchema: object({ projectId: S.projectId, assetId: { type: 'string', minLength: 1, maxLength: 120 } }, ['projectId', 'assetId']),
    destructive: true,
    run: (input, services) => services.repo.mutate(input.projectId, (project) => {
      model.deleteAsset(project.data, input.assetId)
      return { deleted: input.assetId }
    })
  },
  {
    name: 'probe_youtube',
    description: 'Look up a YouTube video (title, duration, available qualities) before importing it. Requires yt-dlp on this computer.',
    inputSchema: object({ url: { type: 'string', minLength: 10, maxLength: 500 } }, ['url']),
    readOnly: true,
    run: async (input) => {
      try {
        return await probeYoutube(input.url)
      } catch (err) {
        throw youtubeError(err)
      }
    }
  },
  {
    name: 'import_youtube',
    description: 'Download a YouTube video (or only a time range of it) as video or audio, add it to the project assets and optionally place it on the timeline. Only use content you have the rights to.',
    inputSchema: object({
      projectId: S.projectId,
      url: { type: 'string', minLength: 10, maxLength: 500 },
      mode: { type: 'string', enum: ['video', 'audio'], default: 'video' },
      format: { type: 'string', enum: [...VIDEO_FORMATS, ...AUDIO_FORMATS], description: `video: ${VIDEO_FORMATS.join('/')}; audio: ${AUDIO_FORMATS.join('/')}. Defaults to mp4 or mp3.` },
      quality: { type: 'integer', description: `video: max height (${VIDEO_HEIGHTS.join(', ')}); audio: kbps (${AUDIO_BITRATES.join(', ')})` },
      start: { ...S.seconds, description: 'Clip start in the YouTube video (seconds)' },
      end: { ...S.positiveSeconds, description: 'Clip end in the YouTube video (seconds)' },
      name: S.name,
      addLayer: { type: 'boolean', default: true },
      compositionId: S.compositionId,
      layerStart: { ...S.seconds, description: 'Where the new layer starts in the composition' }
    }, ['projectId', 'url']),
    run: async (input, services) => {
      const format = input.format || (input.mode === 'audio' ? 'mp3' : 'mp4')
      const allowed = input.mode === 'audio' ? AUDIO_FORMATS : VIDEO_FORMATS
      if (!allowed.includes(format)) throw invalid(`format must be one of ${allowed.join(', ')} for ${input.mode}`)
      const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'easyeditor-youtube-'))
      try {
        let info
        let download
        try {
          info = await probeYoutube(input.url)
          download = await downloadYoutube({ url: info.url, mode: input.mode, format, quality: input.quality, start: input.start, end: input.end, outputDir: workDir })
        } catch (err) {
          throw youtubeError(err)
        }
        const fileName = buildYoutubeFileName(input.name || info.title, { mode: input.mode, format: download.extension, range: download.range })
        const namedPath = path.join(workDir, fileName)
        await fs.rename(download.filePath, namedPath)
        return await services.repo.mutate(input.projectId, async (project, context) => {
          const asset = await importMediaIntoProject(project, context, { filePath: namedPath, name: input.name || fileName })
          const layer = input.addLayer
            ? model.addMediaLayer(project.data, model.getComposition(project.data, input.compositionId), { assetId: asset.id, start: input.layerStart })
            : null
          return { source: { title: info.title, url: info.url, range: download.range }, asset: model.summarizeAsset(asset), layer: layer ? model.summarizeLayer(layer) : null }
        })
      } finally {
        await fs.rm(workDir, { recursive: true, force: true })
      }
    }
  },
  {
    name: 'import_model',
    description: 'Import a 3D model from a .obj file. Its .mtl material file (named by mtllib) and the textures it uses are picked up from the same folder; textures become image assets. Optionally also place it as a 3D model layer.',
    inputSchema: object({
      projectId: S.projectId,
      filePath: { type: 'string', minLength: 3, maxLength: 1024, description: 'Absolute path to the .obj file on this computer' },
      name: S.name,
      addLayer: { type: 'boolean', default: false, description: 'Also add it as a layer in the composition' },
      compositionId: S.compositionId,
      start: S.seconds,
      model: modelOptionsSchema
    }, ['projectId', 'filePath']),
    run: (input, services) => services.repo.mutate(input.projectId, async (project, context) => {
      const { asset, textureAssetIds, summary } = await importModelIntoProject(project, context, input)
      const layer = input.addLayer
        ? model.addModelLayer(project.data, model.getComposition(project.data, input.compositionId), { assetId: asset.id, start: input.start, model: input.model })
        : null
      return { asset: model.summarizeAsset(asset), textureAssetIds, summary, layer: layer ? model.summarizeLayer(layer) : null }
    })
  },
  {
    name: 'add_model_layer',
    description: 'Place an imported 3D model (from import_model) as a layer. The layer is a square box (1080 px) the model is fitted into; move, scale, mask and add effects to it like any layer.',
    inputSchema: object({
      ...layerTarget, layerId: undefined,
      assetId: { type: 'string', minLength: 1, maxLength: 120, description: 'Model asset id from import_model' },
      model: modelOptionsSchema,
      ...commonLayerFields
    }, ['projectId', 'assetId']),
    run: (input, services) => withComp(services, input, (comp, project) => model.summarizeLayer(model.addModelLayer(project.data, comp, input)))
  },
  {
    name: 'add_media_layer',
    description: 'Place an imported asset (video, image, audio, 3D model) or another composition (nested precomp) as a new layer.',
    inputSchema: object({
      ...layerTarget, layerId: undefined,
      assetId: { type: 'string', minLength: 1, maxLength: 120, description: 'Asset id or composition id' },
      sourceOffset: { ...S.seconds, description: 'Seconds to skip at the start of the source media' },
      volume: { type: 'number', minimum: 0, maximum: 400 },
      ...commonLayerFields
    }, ['projectId', 'assetId']),
    run: (input, services) => withComp(services, input, (comp, project) => model.summarizeLayer(model.addMediaLayer(project.data, comp, input)))
  },
  {
    name: 'add_text_layer',
    description: 'Add a text layer.',
    inputSchema: object({
      projectId: S.projectId, compositionId: S.compositionId,
      text: { type: 'string', minLength: 1, maxLength: 5000 },
      textOptions: { ...textOptionsSchema, description: 'Font and styling. fontFamily can be any installed font or one of: Inter, Lato, Montserrat, Open Sans, Oswald, Playfair Display, Poppins, Roboto' },
      ...commonLayerFields
    }, ['projectId', 'text']),
    run: (input, services) => withComp(services, input, (comp) => model.summarizeLayer(model.addTextLayer(comp, input)))
  },
  {
    name: 'add_solid_layer',
    description: 'Add a solid color layer (backgrounds, color blocks, mattes).',
    inputSchema: object({
      projectId: S.projectId, compositionId: S.compositionId,
      color: { ...S.color, default: '#ffffff' },
      width: S.dimension, height: S.dimension,
      ...commonLayerFields
    }, ['projectId']),
    run: (input, services) => withComp(services, input, (comp) => model.summarizeLayer(model.addSolidLayer(comp, input)))
  },
  {
    name: 'add_shape_layer',
    description: 'Add a vector shape layer made of rectangles, ellipses and bezier paths.',
    inputSchema: object({
      projectId: S.projectId, compositionId: S.compositionId,
      paths: { type: 'array', items: shapePathSchema, minItems: 1, maxItems: 200 },
      fill: { anyOf: [S.color, { type: 'string', const: 'none' }], default: '#ffffff' },
      stroke: { anyOf: [S.color, { type: 'null' }] },
      strokeWidth: { type: 'number', minimum: 0, maximum: 500 },
      ...commonLayerFields
    }, ['projectId', 'paths']),
    run: (input, services) => withComp(services, input, (comp) => model.summarizeLayer(model.addShapeLayer(comp, input)))
  },
  ...[
    [LAYER_TYPES.NULL, 'add_null_layer', 'Add an invisible null layer, useful as a parent to move several layers together.'],
    [LAYER_TYPES.ADJUSTMENT, 'add_adjustment_layer', 'Add an adjustment layer: its effects apply to every layer below it.'],
    [LAYER_TYPES.CAMERA, 'add_camera_layer', 'Add a camera layer for the layers below it. position, rotation and zoom move the view of every layer; positionZ, rotationX and rotationY dolly, tilt and pan around 3D layers with parallax.']
  ].map(([type, name, description]) => ({
    name,
    description,
    inputSchema: object({ projectId: S.projectId, compositionId: S.compositionId, ...commonLayerFields }, ['projectId']),
    run: (input, services) => withComp(services, input, (comp) => model.summarizeLayer(model.addHelperLayer(comp, type, input)))
  })),
  {
    name: 'update_layer',
    description: 'Change layer settings: name, timing (start/duration/sourceOffset), static transform values, blend mode, parent, visibility, text options, solid color, shape geometry/style or 3D model material.',
    inputSchema: object({
      ...layerTarget,
      ...commonLayerFields,
      index: undefined,
      clipId: { type: 'string', maxLength: 120, description: 'Which clip to retime (defaults to the first)' },
      sourceOffset: S.seconds,
      volume: { type: 'number', minimum: 0, maximum: 400 },
      locked: { type: 'boolean' }, solo: { type: 'boolean' }, motionBlur: { type: 'boolean' }, audioEnabled: { type: 'boolean' },
      textOptions: textOptionsSchema,
      model: modelOptionsSchema,
      solid: object({ color: S.color, width: S.dimension, height: S.dimension }),
      shape: object({
        paths: { type: 'array', items: shapePathSchema, maxItems: 200 },
        fill: { anyOf: [S.color, { type: 'string', const: 'none' }] },
        stroke: { anyOf: [S.color, { type: 'null' }] },
        strokeWidth: { type: 'number', minimum: 0, maximum: 500 }
      })
    }, ['projectId', 'layerId']),
    run: (input, services) => withComp(services, input, (comp) => model.summarizeLayer(model.updateLayer(comp, input.layerId, input)))
  },
  {
    name: 'set_anchor_point',
    description: 'Move the point a layer rotates and scales around without moving the layer on screen (like the Anchor Point panel). Use preset to snap it to a corner, an edge middle or the center of the visible layer (masks included), or anchor for an exact point in layer pixels relative to the layer center. keyframeMode decides what happens when position or anchorPoint are animated: insert adds keyframes at time, modify shifts every existing keyframe.',
    inputSchema: object({
      ...layerTarget,
      preset: { type: 'string', enum: Object.keys(ANCHOR_PRESETS) },
      anchor: { ...S.vec2, description: '[x, y] in layer pixels relative to the layer center ([0, 0] is the center)' },
      time: { ...S.seconds, description: 'Composition time used for the layer bounds and for inserted keyframes (default 0)' },
      keyframeMode: { type: 'string', enum: ANCHOR_KEYFRAME_MODES, default: 'insert' }
    }, ['projectId', 'layerId']),
    run: (input, services) => withComp(services, input, (comp, project) => model.setAnchorPoint(comp, project.data.assets, input.layerId, input))
  },
  {
    name: 'move_layer',
    description: 'Reorder a layer in the stack (0 = top).',
    inputSchema: object({ ...layerTarget, index: S.index }, ['projectId', 'layerId', 'index']),
    run: (input, services) => withComp(services, input, (comp) => {
      model.moveLayer(comp, input.layerId, input.index)
      return { order: comp.tracks.map(t => t.id) }
    })
  },
  {
    name: 'duplicate_layer',
    description: 'Duplicate a layer with its keyframes, effects and masks.',
    inputSchema: object(layerTarget, ['projectId', 'layerId']),
    run: (input, services) => withComp(services, input, (comp) => model.summarizeLayer(model.duplicateLayer(comp, input.layerId)))
  },
  {
    name: 'copy_layers',
    description: 'Copy one or more layers (with keyframes, effects, masks and parenting between them) into the same or another composition, like copy and paste in the editor. The copies keep their names and timing.',
    inputSchema: object({
      projectId: S.projectId,
      layerIds: { type: 'array', items: S.layerId, minItems: 1, maxItems: 200, description: 'Layers to copy, from the source composition' },
      fromCompositionId: { ...S.compositionId, description: 'Composition the layers are in. Defaults to the active composition.' },
      toCompositionId: { ...S.compositionId, description: 'Composition to paste into. Defaults to the source composition.' },
      index: { ...S.index, description: 'Stack position for the pasted block, 0 = top (default)' }
    }, ['projectId', 'layerIds']),
    run: (input, services) => services.repo.mutate(input.projectId, (project) => {
      const source = model.getComposition(project.data, input.fromCompositionId)
      const target = input.toCompositionId ? model.getComposition(project.data, input.toCompositionId) : source
      const { layers, skipped } = model.copyLayers(project.data, source, target, input.layerIds, input.index)
      return { compositionId: target.id, layers: layers.map(layer => model.summarizeLayer(layer)), skipped }
    })
  },
  {
    name: 'reset_layer',
    description: 'Reset a layer to its original values: transform (anchor point, position, scale, rotation, opacity, plus 3D and camera lens properties) and/or effects (every control back to its default). Reset properties lose their keyframes.',
    inputSchema: object({
      ...layerTarget,
      transform: { type: 'boolean', default: false, description: 'Reset the transform properties' },
      effects: { type: 'boolean', default: false, description: 'Reset effect controls to their defaults' },
      instanceIds: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 120 }, minItems: 1, maxItems: 100, description: 'Only reset these effect instances (with effects: true). Omit to reset every effect.' }
    }, ['projectId', 'layerId']),
    run: (input, services) => withComp(services, input, (comp) => model.summarizeLayer(model.resetLayer(comp, input.layerId, input)))
  },
  {
    name: 'delete_layer',
    description: 'Delete a layer. Its children become unparented.',
    inputSchema: object(layerTarget, ['projectId', 'layerId']),
    destructive: true,
    run: (input, services) => withComp(services, input, (comp) => {
      model.deleteLayer(comp, input.layerId)
      return { deleted: input.layerId }
    })
  },
  {
    name: 'set_property',
    description: 'Set a property value. Without "time" it sets the static value (fails if the property is animated). With "time" it updates or adds the keyframe at that time when animated. Property names: see get_layer (e.g. position, scale, rotation, opacity, fontSize, effect_<instanceId>_<controlId>, mask_<maskId>_x).',
    inputSchema: object({ ...layerTarget, property: { type: 'string', minLength: 1, maxLength: 200 }, value: propertyValue, time: S.seconds }, ['projectId', 'layerId', 'property', 'value']),
    run: (input, services) => withLayer(services, input, (track) => ({ property: input.property, ...model.setPropertyValue(track, input.property, input.value, input.time) }))
  },
  {
    name: 'set_keyframes',
    description: 'Animate a property with keyframes. mode "merge" (default) keeps existing keyframes at other times; "replace" discards them. Values: numbers, or [x, y] for position/scale.',
    inputSchema: object({
      ...layerTarget,
      property: { type: 'string', minLength: 1, maxLength: 200 },
      keyframes: { type: 'array', items: keyframeSchema, minItems: 1, maxItems: 1000 },
      mode: { type: 'string', enum: ['merge', 'replace'], default: 'merge' }
    }, ['projectId', 'layerId', 'property', 'keyframes']),
    run: (input, services) => withLayer(services, input, (track) => ({ property: input.property, ...model.setKeyframes(track, input.property, input.keyframes, input.mode) }))
  },
  {
    name: 'clear_keyframes',
    description: 'Remove all keyframes of a property and keep a static value (the value at holdTime, default the first keyframe).',
    inputSchema: object({ ...layerTarget, property: { type: 'string', minLength: 1, maxLength: 200 }, holdTime: S.seconds }, ['projectId', 'layerId', 'property']),
    run: (input, services) => withLayer(services, input, (track) => ({ property: input.property, ...model.clearKeyframes(track, input.property, input.holdTime) }))
  },
  {
    name: 'apply_animation_preset',
    description: `Generate keyframes from a preset: ${ANIMATION_PRESET_NAMES.join(', ')}. "in" presets start at the layer start (or "at"), "out" presets end at the layer end (or at "at"+duration).`,
    inputSchema: object({
      ...layerTarget,
      preset: { type: 'string', enum: ANIMATION_PRESET_NAMES },
      duration: { ...S.positiveSeconds, default: 0.6 },
      at: { ...S.seconds, description: 'Optional start time of the animation' },
      easing: { type: 'string', enum: EASINGS }
    }, ['projectId', 'layerId', 'preset']),
    run: (input, services) => withLayer(services, input, (track, comp) => ({ applied: applyAnimationPreset(track, comp, input) }))
  },
  {
    name: 'add_effect',
    description: 'Add an effect (from list_effects) or a text animation (from list_text_animations) to a layer, optionally with parameters. Returns the instanceId used for update_effect.',
    inputSchema: object({ ...layerTarget, effectId: { type: 'string', minLength: 1, maxLength: 100 }, params: effectParams, index: { type: 'integer', minimum: 0 } }, ['projectId', 'layerId', 'effectId']),
    run: (input, services) => withLayer(services, input, (track, comp) => {
      const effect = model.addEffect(track, input, comp)
      return { instanceId: String(effect.instanceId), effectId: effect.id, name: effect.name }
    })
  },
  {
    name: 'copy_effects',
    description: 'Copy effects (with their settings and keyframes) from one layer onto one or more layers, in the same or another composition. Effects that do not fit a target (text animations on non-text layers, audio effects on visual layers) are skipped.',
    inputSchema: object({
      projectId: S.projectId,
      fromLayerId: S.layerId,
      instanceIds: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 120 }, minItems: 1, maxItems: 100, description: 'Effect instanceIds to copy. Omit to copy every effect on the layer.' },
      toLayerIds: { type: 'array', items: S.layerId, minItems: 1, maxItems: 200 },
      fromCompositionId: { ...S.compositionId, description: 'Composition of the source layer. Defaults to the active composition.' },
      toCompositionId: { ...S.compositionId, description: 'Composition of the target layers. Defaults to the source composition.' }
    }, ['projectId', 'fromLayerId', 'toLayerIds']),
    run: (input, services) => services.repo.mutate(input.projectId, (project) => {
      const source = model.getComposition(project.data, input.fromCompositionId)
      const target = input.toCompositionId ? model.getComposition(project.data, input.toCompositionId) : source
      return { compositionId: target.id, layers: model.copyEffects(source, input.fromLayerId, input.instanceIds, target, input.toLayerIds) }
    })
  },
  {
    name: 'update_effect',
    description: 'Change effect parameters, static or animated.',
    inputSchema: object({ ...layerTarget, instanceId: { type: 'string', minLength: 1, maxLength: 120 }, params: effectParams }, ['projectId', 'layerId', 'instanceId', 'params']),
    run: (input, services) => withLayer(services, input, (track, comp) => {
      const effect = model.updateEffect(track, input.instanceId, input.params, comp)
      return { instanceId: String(effect.instanceId), effectId: effect.id }
    })
  },
  {
    name: 'remove_effect',
    description: 'Remove an effect instance from a layer.',
    inputSchema: object({ ...layerTarget, instanceId: { type: 'string', minLength: 1, maxLength: 120 } }, ['projectId', 'layerId', 'instanceId']),
    run: (input, services) => withLayer(services, input, (track) => {
      model.removeEffect(track, input.instanceId)
      return { removed: input.instanceId }
    })
  },
  {
    name: 'reorder_effects',
    description: 'Set the order effects are applied in (list every instanceId once).',
    inputSchema: object({ ...layerTarget, order: { type: 'array', items: { type: 'string', maxLength: 120 }, maxItems: 200 } }, ['projectId', 'layerId', 'order']),
    run: (input, services) => withLayer(services, input, (track) => ({ order: model.reorderEffects(track, input.order).map(e => String(e.instanceId)) }))
  },
  {
    name: 'add_mask',
    description: 'Add a mask (rect, ellipse or bezier path) that clips the layer. Coordinates are layer-local pixels. Mask position/size/expansion become animatable properties mask_<maskId>_x|y|width|height|expansion, and rect masks also get mask_<maskId>_roundness (corner radius in px).',
    inputSchema: object({ ...layerTarget, ...shapePathSchema.properties, color: S.color }, ['projectId', 'layerId', 'type']),
    run: (input, services) => withLayer(services, input, (track) => {
      const mask = model.addMask(track, input)
      return { maskId: mask.id, type: mask.type }
    })
  },
  {
    name: 'update_mask',
    description: 'Change a mask (static x, y, width, height, expansion, roundness or path points). roundness is the corner radius in px and applies to rect masks only. Animate with set_keyframes on mask_<maskId>_<key>.',
    inputSchema: object({
      ...layerTarget,
      maskId: { type: 'string', minLength: 1, maxLength: 120 },
      x: { type: 'number' }, y: { type: 'number' },
      width: { type: 'number', minimum: 0 }, height: { type: 'number', minimum: 0 },
      expansion: { type: 'number', minimum: 0, maximum: 1000 },
      roundness: { type: 'number', minimum: 0 },
      points: { type: 'array', items: pointSchema, maxItems: 2000 },
      closed: { type: 'boolean' }
    }, ['projectId', 'layerId', 'maskId']),
    run: (input, services) => withLayer(services, input, (track) => ({ maskId: model.updateMask(track, input.maskId, input).id }))
  },
  {
    name: 'remove_mask',
    description: 'Remove a mask from a layer.',
    inputSchema: object({ ...layerTarget, maskId: { type: 'string', minLength: 1, maxLength: 120 } }, ['projectId', 'layerId', 'maskId']),
    run: (input, services) => withLayer(services, input, (track) => {
      model.removeMask(track, input.maskId)
      return { removed: input.maskId }
    })
  },
  {
    name: 'render_frame',
    description: 'Render one frame of a composition to a PNG so you can check your work visually. Needs the built editor (npm run build). Returns the PNG path (and the image itself over MCP).',
    inputSchema: object({
      projectId: S.projectId, compositionId: S.compositionId,
      time: { ...S.seconds, default: 0 },
      outputPath: { type: 'string', maxLength: 1024, description: 'Absolute .png path. Defaults to the EasyEditor Renders folder.' },
      overwrite: { type: 'boolean', default: true },
      scale: { type: 'number', minimum: 0.1, maximum: 2, default: 0.5, description: 'Resolution scale (0.5 = half size)' }
    }, ['projectId']),
    readOnly: true,
    run: async (input, services, hooks) => {
      const project = await services.repo.read(input.projectId)
      const comp = model.getComposition(project.data, input.compositionId)
      const outputPath = await prepareOutputPath(input.outputPath || path.join(services.renderOutputDir, `${project.id}_${comp.id}_${String(input.time).replace('.', '_')}s.png`), ['png'], input.overwrite)
      const result = await runRenderJob({ kind: 'frame', projectId: project.id, projectsRoot: services.repo.rootDir, compositionId: comp.id, time: input.time, resScale: input.scale, outputPath }, { onProgress: hooks?.onProgress })
      return { outputPath: result.outputPath, width: result.width, height: result.height, time: input.time, compositionId: comp.id, imagePath: result.outputPath }
    }
  },
  {
    name: 'export_video',
    description: 'Export a composition to a video file using the same renderer as the app\'s Render Queue. Can take a while for long or large compositions.',
    inputSchema: object({
      projectId: S.projectId, compositionId: S.compositionId,
      outputPath: { type: 'string', maxLength: 1024, description: 'Absolute path ending in .mp4, .webm or .mov. Defaults to the EasyEditor Renders folder.' },
      format: { type: 'string', enum: ['mp4', 'webm', 'mov'], default: 'mp4' },
      overwrite: { type: 'boolean', default: false },
      fps: { type: 'number', minimum: 1, maximum: 120 },
      resScale: { type: 'number', minimum: 0.1, maximum: 2, default: 1 },
      quality: { type: 'string', enum: ['draft', 'standard', 'high'], default: 'standard' },
      bitrate: { type: 'integer', minimum: 100000, maximum: 200000000 },
      exportAlpha: { type: 'boolean', default: false, description: 'Transparent background (forces webm)' },
      start: { ...S.seconds, description: 'Range start (defaults to 0)' },
      end: { ...S.positiveSeconds, description: 'Range end (defaults to composition duration)' },
      metadata: exportMetadataSchema
    }, ['projectId']),
    readOnly: true,
    run: async (input, services, hooks) => {
      const project = await services.repo.read(input.projectId)
      const comp = model.getComposition(project.data, input.compositionId)
      const format = input.exportAlpha ? 'webm' : input.format
      const start = input.start ?? 0
      const end = Math.min(input.end ?? comp.duration, comp.duration)
      if (!(end > start)) throw invalid('end must be after start and within the composition duration')
      const metadata = input.metadata ? normalizeExportMetadata(input.metadata) : null
      if (input.metadata?.creationDate && !metadata.creationDate) throw invalid('metadata.creationDate is not a valid date')
      const defaultName = metadata?.cameraFileName
        ? cameraStyleFileName(format)
        : `${(comp.name || 'Comp').replace(/[^A-Za-z0-9_-]+/g, '_')}_${Date.now()}.${format}`
      const outputPath = await prepareOutputPath(input.outputPath || path.join(services.renderOutputDir, defaultName), [format], input.overwrite)
      const result = await runRenderJob({
        kind: 'video', projectId: project.id, projectsRoot: services.repo.rootDir, compositionId: comp.id, outputPath,
        format, fps: input.fps ?? comp.fps ?? 30, resScale: input.resScale, qualityPreset: input.quality,
        bitrate: input.bitrate ?? null, exportAlpha: input.exportAlpha, workArea: [start, end], metadata
      }, { onProgress: hooks?.onProgress })
      return { outputPath: result.outputPath, bytes: result.bytes, width: result.width, height: result.height, frames: result.frames, range: [start, end], metadata }
    }
  }
]

const OPERATION_MAP = new Map(OPERATIONS.map(op => [op.name, op]))

function stripUndefinedProperties(schema) {
  if (!schema || typeof schema !== 'object' || !schema.properties) return schema
  const properties = Object.fromEntries(Object.entries(schema.properties).filter(([, value]) => value !== undefined))
  return { ...schema, properties, required: (schema.required || []).filter(key => properties[key]) }
}

OPERATIONS.forEach(op => { op.inputSchema = stripUndefinedProperties(op.inputSchema) })

export function listOperations() {
  return OPERATIONS.map(op => ({
    name: op.name,
    description: op.description,
    inputSchema: op.inputSchema,
    readOnly: op.readOnly === true,
    destructive: op.destructive === true
  }))
}

export async function runOperation(name, rawInput, services, hooks) {
  const op = OPERATION_MAP.get(name)
  if (!op) throw new ApiError('unknown_operation', `Unknown operation "${name}". Call list operations to see what is available.`, 404)
  const input = validate(op.inputSchema, rawInput ?? {}, name)
  return op.run(input, services, hooks)
}
