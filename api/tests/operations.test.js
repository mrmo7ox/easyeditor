import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { writePsdBuffer } from 'ag-psd'
import { createRepository } from '../core/repository.js'
import { runOperation, listOperations } from '../core/operations.js'
import { buildMetadataTags, normalizeExportMetadata } from '../../src/engine/exportMetadata.js'
import { setIsobmffCreationTime } from '../../src/engine/isobmffTimestamps.js'
import { writeObjModel } from './fixtures/makeObjModel.js'
import { createCamera, createProjector } from '../../src/engine/layer3d.js'
import { createParticleField } from '../../src/engine/particles.js'
import { collectParticleSourceIds } from '../../src/engine/particleSources.js'

let tempRoot
let services
let mediaDir

const run = (name, input) => runOperation(name, input, services)

const rejects = async (name, input, code, pattern) => {
  await assert.rejects(() => run(name, input), (err) => {
    assert.equal(err.code, code)
    if (pattern) assert.match(err.message, pattern)
    return true
  })
}

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true })
    return true
  } catch {
    return false
  }
})()

before(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'easyeditor-api-test-'))
  mediaDir = path.join(tempRoot, 'source-media')
  await fs.mkdir(mediaDir)
  services = { repo: createRepository(path.join(tempRoot, 'Projects')), renderOutputDir: path.join(tempRoot, 'Renders') }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAEklEQVR4nGP4z8DwHwYYGBgYAEyQBf/eJ2ujAAAAAElFTkSuQmCC', 'base64')
  await fs.writeFile(path.join(mediaDir, 'pixel.png'), png)
  if (hasFfmpeg) {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '2', '-pix_fmt', 'yuv420p', path.join(mediaDir, 'clip.mp4')], { windowsHide: true })
  }
})

after(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true })
})

test('every operation has a unique name and an object schema', () => {
  const operations = listOperations()
  assert.equal(new Set(operations.map(op => op.name)).size, operations.length)
  operations.forEach(op => assert.equal(op.inputSchema.type, 'object', op.name))
})

test('full editing flow writes a project the app can read', async () => {
  const created = await run('create_project', { name: 'Agent Test' })
  const { projectId, compositionId } = created
  assert.ok(compositionId)

  const title = await run('add_text_layer', { projectId, text: 'Hello agents', textOptions: { fontSize: 120, fillColor: '#ffcc00' }, start: 0.5, duration: 4 })
  assert.equal(title.type, 'text')
  assert.equal(title.clips[0].start, 0.5)

  const background = await run('add_solid_layer', { projectId, color: '#202040', index: 1 })
  const shape = await run('add_shape_layer', { projectId, paths: [{ type: 'rect', width: 300, height: 120, roundness: 20 }, { type: 'ellipse', x: 200, rx: 40 }], fill: '#ff0066' })
  await run('add_null_layer', { projectId, name: 'Rig' })

  await run('set_keyframes', { projectId, layerId: title.id, property: 'position', keyframes: [{ time: 0.5, value: [960, 700], easing: 'ease-out' }, { time: 1.5, value: [960, 540] }] })
  const presets = await run('apply_animation_preset', { projectId, layerId: shape.id, preset: 'pop-in', duration: 0.8 })
  assert.deepEqual(presets.applied.map(a => a.property), ['scale', 'opacity'])

  const blur = await run('add_effect', { projectId, layerId: background.id, effectId: 'gaussian-blur', params: { radius: { keyframes: [{ time: 0, value: 30 }, { time: 2, value: 0 }] } } })
  await run('update_effect', { projectId, layerId: background.id, instanceId: blur.instanceId, params: { radius: { value: 12, time: 1 } } })
  const typewriter = await run('add_effect', { projectId, layerId: title.id, effectId: 'typewriter' })
  assert.ok(typewriter.instanceId)

  const mask = await run('add_mask', { projectId, layerId: background.id, type: 'ellipse', rx: 400, ry: 300 })
  await run('set_keyframes', { projectId, layerId: background.id, property: `mask_${mask.maskId}_expansion`, keyframes: [{ time: 0, value: 50 }, { time: 1, value: 120 }] })
  const roundedMask = await run('add_mask', { projectId, layerId: background.id, type: 'rect', width: 400, height: 200, roundness: 24 })
  await run('update_mask', { projectId, layerId: background.id, maskId: roundedMask.maskId, roundness: 40 })
  await run('set_keyframes', { projectId, layerId: background.id, property: `mask_${roundedMask.maskId}_roundness`, keyframes: [{ time: 0, value: 0 }, { time: 1, value: 60 }] })
  const maskedLayer = await run('get_layer', { projectId, layerId: background.id })
  assert.equal(maskedLayer.properties[`mask_${roundedMask.maskId}_roundness`].keyframes.length, 2)
  assert.equal(maskedLayer.properties[`mask_${mask.maskId}_roundness`], undefined)

  const copy = await run('duplicate_layer', { projectId, layerId: background.id })
  assert.notEqual(copy.effects[0].instanceId, blur.instanceId)
  assert.notEqual(copy.masks[0].id, mask.maskId)

  await run('update_layer', { projectId, layerId: title.id, parentId: (await run('get_project', { projectId })).compositions[0].layers.find(l => l.type === 'null').id, textOptions: { text: 'Renamed text' } })
  await run('add_marker', { projectId, time: 2, label: 'Beat' })

  const layer = await run('get_layer', { projectId, layerId: title.id })
  assert.equal(layer.textOptions.text, 'Renamed text')
  assert.equal(layer.properties.position.keyframes.length, 2)
  assert.equal(layer.properties.fontSize.value, 120)
  const copyLayer = await run('get_layer', { projectId, layerId: copy.id })
  assert.ok(copyLayer.properties[`effect_${copy.effects[0].instanceId}_radius`].keyframes.length >= 2)

  const raw = JSON.parse(await fs.readFile(path.join(services.repo.location(projectId), 'project.json'), 'utf8'))
  assert.equal(raw.lastWriter, 'agent-api')
  assert.equal(raw.data.activeCompositionId, compositionId)
  const comp = raw.data.assets.find(a => a.id === compositionId)
  assert.equal(comp.tracks.length, 5)
  const ids = comp.tracks.flatMap(t => [t.id, ...t.clips.map(c => c.id)])
  assert.equal(new Set(ids).size, ids.length)
  const effectTrack = comp.tracks.find(t => t.id === background.id)
  assert.ok(effectTrack.transform[`effect_${blur.instanceId}_radius`].keyframes.some(k => k.time === 1 && k.value === 12))
})

test('media import copies the file and places a layer', async () => {
  const { projectId } = await run('create_project', { name: 'Media Test' })
  const image = await run('import_media', { projectId, filePath: path.join(mediaDir, 'pixel.png'), addLayer: true, start: 1 })
  assert.equal(image.asset.type, 'image')
  assert.equal(image.asset.width, 2)
  assert.equal(image.asset.height, 3)
  assert.equal(image.layer.clips[0].start, 1)
  const stored = path.join(services.repo.location(projectId), 'media', image.asset.mediaFile)
  assert.equal((await fs.stat(stored)).size, (await fs.stat(path.join(mediaDir, 'pixel.png'))).size)

  if (hasFfmpeg) {
    const video = await run('import_media', { projectId, filePath: path.join(mediaDir, 'clip.mp4') })
    assert.equal(video.asset.type, 'video')
    assert.ok(Math.abs(video.asset.duration - 2) < 0.1)
    const layer = await run('add_media_layer', { projectId, assetId: video.asset.id, start: 9 })
    assert.ok(Math.abs(layer.clips[0].duration - 1) < 1e-9, 'clip is clamped to the composition end')
    await run('delete_asset', { projectId, assetId: video.asset.id })
    const after = await run('get_project', { projectId })
    assert.ok(!after.compositions[0].layers.some(l => l.id === layer.id))
  }
})

const solidPixels = (width, height, [r, g, b]) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i)
  return { width, height, data }
}

const cornerKnot = (x, y) => ({ linked: false, points: [x, y, x, y, x, y] })

test('import_psd builds an editable composition', async () => {
  const { projectId } = await run('create_project', { name: 'PSD Test' })
  const psdPath = path.join(mediaDir, 'layers.psd')
  await fs.writeFile(psdPath, writePsdBuffer({
    width: 64,
    height: 48,
    imageData: solidPixels(64, 48, [128, 128, 128]),
    children: [
      { name: 'Paper', left: 0, top: 0, right: 64, bottom: 48, imageData: solidPixels(64, 48, [255, 255, 255]) },
      { name: 'Art', opacity: 0.5, children: [{ name: 'Dot', left: 8, top: 8, right: 24, bottom: 24, blendMode: 'screen', imageData: solidPixels(16, 16, [255, 0, 0]) }] },
      {
        name: 'Badge', left: 30, top: 10, right: 50, bottom: 30, imageData: solidPixels(20, 20, [0, 128, 255]),
        vectorFill: { type: 'color', color: { r: 0, g: 128, b: 255 } },
        vectorMask: { paths: [{ open: false, fillRule: 'non-zero', knots: [cornerKnot(30, 10), cornerKnot(50, 10), cornerKnot(50, 30), cornerKnot(30, 30)] }] }
      },
      {
        name: 'Caption', left: 4, top: 34, right: 60, bottom: 46, imageData: solidPixels(56, 12, [0, 0, 0]),
        text: { text: 'Hi there', transform: [1, 0, 0, 1, 4, 44], style: { font: { name: 'ArialMT' }, fontSize: 10, fillColor: { r: 255, g: 0, b: 0 } } }
      }
    ]
  }))

  const imported = await run('import_psd', { projectId, filePath: psdPath, duration: 4 })
  assert.equal(imported.composition.width, 64)
  assert.equal(imported.composition.height, 48)
  assert.equal(imported.nestedCompositions.length, 1)
  assert.equal(imported.summary.text, 1)
  assert.equal(imported.summary.shapes, 1)
  assert.equal(imported.summary.images, 2)

  const raw = await services.repo.read(projectId)
  const root = raw.data.assets.find(a => a.id === imported.composition.id)
  assert.equal(raw.data.activeCompositionId, root.id)
  assert.deepEqual(root.tracks.map(t => t.type), ['text', 'shape', 'composition', 'image'])
  const [caption, badge, art] = root.tracks
  assert.equal(caption.textOptions.text, 'Hi there')
  assert.equal(caption.textOptions.fontFamily, 'Arial')
  assert.equal(caption.textOptions.fillColor, '#ff0000')
  assert.deepEqual(badge.transform.position.value, [40, 20])
  assert.equal(badge.clips[0].paths[0].points.length, 4)
  assert.equal(art.transform.opacity.value, 50)
  const nested = raw.data.assets.find(a => a.id === art.clips[0].assetId)
  assert.equal(nested.tracks[0].blendMode, 'screen')
  assert.deepEqual(nested.tracks[0].transform.position.value, [16, 16])
  const dotAsset = raw.data.assets.find(a => a.id === nested.tracks[0].clips[0].assetId)
  const png = await fs.readFile(path.join(services.repo.location(projectId), 'media', dotAsset.file.mediaFile))
  assert.equal(png.toString('ascii', 1, 4), 'PNG')
  assert.equal(png.readUInt32BE(16), 16)

  const merged = await run('import_psd', { projectId, filePath: psdPath, mode: 'merged' })
  assert.equal(merged.asset.type, 'image')
  assert.equal(merged.asset.width, 64)

  await rejects('import_psd', { projectId, filePath: path.join(mediaDir, 'pixel.png') }, 'invalid_input', /psd/)
})

test('compositions nest without cycles', async () => {
  const { projectId, compositionId } = await run('create_project', { name: 'Nesting' })
  const inner = await run('create_composition', { projectId, composition: { name: 'Inner', duration: 3, makeActive: false } })
  const precomp = await run('add_media_layer', { projectId, assetId: inner.id })
  const reverb = await run('add_effect', { projectId, layerId: precomp.id, effectId: 'audio-reverb' })
  assert.equal(reverb.effectId, 'audio-reverb')
  await rejects('add_media_layer', { projectId, compositionId: inner.id, assetId: compositionId }, 'invalid_input', /cycle/)
  await rejects('add_media_layer', { projectId, compositionId: inner.id, assetId: inner.id }, 'invalid_input', /cycle/)
})

test('invalid input is rejected with clear errors', async () => {
  const { projectId } = await run('create_project', { name: 'Errors' })
  const text = await run('add_text_layer', { projectId, text: 'x' })
  const solid = await run('add_solid_layer', { projectId })
  await rejects('get_project', { projectId: '../etc' }, 'invalid_input')
  await rejects('get_project', { projectId: 'proj_missing' }, 'not_found')
  await rejects('add_text_layer', { projectId, text: 'x', bogus: 1 }, 'invalid_input', /not a known field/)
  await rejects('add_solid_layer', { projectId, color: 'red' }, 'invalid_input')
  await rejects('set_property', { projectId, layerId: text.id, property: 'position', value: 5 }, 'invalid_input', /array of 2/)
  await rejects('set_property', { projectId, layerId: text.id, property: 'nope', value: 5 }, 'invalid_input', /no property/)
  await rejects('add_effect', { projectId, layerId: solid.id, effectId: 'typewriter' }, 'invalid_input', /text layers/)
  await rejects('add_effect', { projectId, layerId: solid.id, effectId: 'audio-reverb' }, 'invalid_input', /audio/)
  await rejects('add_effect', { projectId, layerId: solid.id, effectId: 'gaussian-blur', params: { nope: 1 } }, 'invalid_input', /no control/)
  await rejects('update_layer', { projectId, layerId: text.id, parentId: text.id }, 'invalid_input', /own parent/)
  await run('update_layer', { projectId, layerId: solid.id, parentId: text.id })
  await rejects('update_layer', { projectId, layerId: text.id, parentId: solid.id }, 'invalid_input', /cycle/)
  await rejects('import_media', { projectId, filePath: 'relative.png' }, 'invalid_input', /absolute/)
  await rejects('import_media', { projectId, filePath: path.join(mediaDir, 'missing.png') }, 'invalid_input', /not found/)
  await rejects('delete_project', { projectId, confirm: false }, 'invalid_input')
  await rejects('unknown_op', {}, 'unknown_operation')
  await rejects('set_keyframes', { projectId, layerId: text.id, property: 'opacity', keyframes: [JSON.parse('{"time":0,"value":1,"__proto__":{"polluted":true}}')] }, 'invalid_input')
  assert.equal({}.polluted, undefined)

  await run('set_keyframes', { projectId, layerId: text.id, property: 'opacity', keyframes: [{ time: 0, value: 0 }, { time: 1, value: 100 }] })
  await rejects('set_property', { projectId, layerId: text.id, property: 'opacity', value: 50 }, 'invalid_input', /animated/)
  const cleared = await run('clear_keyframes', { projectId, layerId: text.id, property: 'opacity', holdTime: 0.5 })
  assert.equal(cleared.keyframes.length, 0)
  assert.ok(Math.abs(cleared.value - 50) < 1e-6)
})

test('delete_layer unparents children and delete_project removes files', async () => {
  const { projectId } = await run('create_project', { name: 'Delete' })
  const parent = await run('add_null_layer', { projectId })
  const child = await run('add_solid_layer', { projectId, parentId: parent.id })
  assert.equal(child.parentId, parent.id)
  await run('delete_layer', { projectId, layerId: parent.id })
  const layer = await run('get_layer', { projectId, layerId: child.id })
  assert.equal(layer.parentId, null)
  await run('delete_project', { projectId, confirm: true })
  await rejects('get_project', { projectId }, 'not_found')
})

test('concurrent mutations of one project are serialized', async () => {
  const { projectId } = await run('create_project', { name: 'Concurrency' })
  await Promise.all(Array.from({ length: 12 }, (_, i) => run('add_text_layer', { projectId, text: `Layer ${i}` })))
  const project = await run('get_project', { projectId })
  assert.equal(project.compositions[0].layers.length, 12)
})

test('3D layers, generators and extended blend modes round-trip', async () => {
  const { projectId } = await run('create_project', { name: '3D' })
  const solid = await run('add_solid_layer', { projectId, color: '#ffffff', threeD: true, rotationX: 25, positionZ: 300, blendMode: 'lighter' })
  assert.equal(solid.threeD, true)
  assert.equal(solid.blendMode, 'lighter')
  const layer = await run('get_layer', { projectId, layerId: solid.id })
  assert.equal(layer.properties.rotationX.value, 25)
  assert.equal(layer.properties.positionZ.value, 300)
  assert.equal(layer.properties.rotationY.value, 0)

  await run('set_keyframes', { projectId, layerId: solid.id, property: 'rotationY', keyframes: [{ time: 0, value: -40 }, { time: 1, value: 0, easing: 'ease-out' }] })
  for (const effectId of ['particles', 'light-leak', 'shake', 'radial-blur', 'turbulent-displace']) {
    const added = await run('add_effect', { projectId, layerId: solid.id, effectId })
    assert.ok(added.instanceId)
  }
  const layerParticles = await run('add_effect', { projectId, layerId: solid.id, effectId: 'particles', params: { shape: 'file', size: 60 } })
  const particleLayer = await run('get_layer', { projectId, layerId: solid.id })
  assert.equal(particleLayer.properties[`effect_${layerParticles.instanceId}_shape`].value, 'file')
  const text = await run('add_text_layer', { projectId, text: 'DECODE' })
  await run('add_effect', { projectId, layerId: text.id, effectId: 'scramble-text' })
  await run('add_effect', { projectId, layerId: text.id, effectId: 'color-sweep' })

  const plain = await run('update_layer', { projectId, layerId: text.id, threeD: false })
  assert.equal(plain.threeD, false)
  await rejects('update_layer', { projectId, layerId: text.id, blendMode: 'not-a-mode' }, 'invalid_input')
})

test('export metadata builds phone and standard tags and validates input', async () => {
  const now = new Date('2026-06-14T18:32:05Z')
  const phone = normalizeExportMetadata({ profile: 'phone', deviceId: 'iphone-15-pro', title: '  Sunset  ', keywords: 'beach, sunset', latitude: 34.0209, longitude: -6.8416, altitude: 12 })
  const phoneTags = buildMetadataTags(phone, 'mov', now)
  assert.equal(phoneTags.metadataFormat, 'mdta')
  assert.equal(phoneTags.tags.raw['com.apple.quicktime.make'], 'Apple')
  assert.equal(phoneTags.tags.raw['com.apple.quicktime.model'], 'iPhone 15 Pro')
  assert.equal(phoneTags.tags.raw['com.apple.quicktime.software'], '17.6.1')
  assert.equal(phoneTags.tags.raw['com.apple.quicktime.title'], 'Sunset')
  assert.equal(phoneTags.tags.raw['com.apple.quicktime.location.ISO6709'], '+34.0209-006.8416+012.000/')
  assert.match(phoneTags.tags.raw['com.apple.quicktime.creationdate'], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{4}$/)
  assert.equal(phoneTags.tags.raw['com.apple.quicktime.description'], undefined)

  const webmTags = buildMetadataTags(phone, 'webm', now)
  assert.equal(webmTags.metadataFormat, null)
  assert.equal(webmTags.tags.title, 'Sunset')
  assert.equal(webmTags.tags.raw.KEYWORDS, 'beach, sunset')

  const standard = buildMetadataTags(normalizeExportMetadata({ author: 'Studio', copyright: '2026 Studio', creationDate: '2026-01-02T03:04:05Z' }), 'mp4', now)
  assert.equal(standard.metadataFormat, 'mdir')
  assert.equal(standard.tags.artist, 'Studio')
  assert.equal(standard.tags.raw.cprt, '2026 Studio')
  assert.equal(buildMetadataTags(normalizeExportMetadata({ description: 'About' }), 'mp4', now).tags.raw.desc, 'About')
  assert.equal(standard.tags.date.toISOString(), '2026-01-02T03:04:05.000Z')
  assert.equal(buildMetadataTags(null, 'mp4'), null)

  const custom = normalizeExportMetadata({ profile: 'phone', deviceId: 'custom', make: 'Google', model: 'Pixel 9', latitude: 200 })
  assert.equal(custom.make, 'Google')
  assert.equal(custom.latitude, null)

  const { projectId } = await run('create_project', { name: 'Metadata' })
  await rejects('export_video', { projectId, metadata: { profile: 'drone' } }, 'invalid_input', /profile/)
  await rejects('export_video', { projectId, metadata: { latitude: 120 } }, 'invalid_input', /latitude/)
  await rejects('export_video', { projectId, metadata: { creationDate: 'yesterday' } }, 'invalid_input', /creationDate/)
  await rejects('export_video', { projectId, metadata: { secret: 1 } }, 'invalid_input', /not a known field/)
})

test('setIsobmffCreationTime rewrites mvhd, tkhd and mdhd timestamps', () => {
  const box = (type, payload) => {
    const out = Buffer.alloc(8 + payload.length)
    out.writeUInt32BE(out.length, 0)
    out.write(type, 4, 'latin1')
    payload.copy(out, 8)
    return out
  }
  const fullBox = (type, version) => {
    const payload = Buffer.alloc(version === 1 ? 4 + 16 + 8 : 4 + 8 + 8)
    payload.writeUInt8(version, 0)
    return box(type, payload)
  }
  const file = Buffer.concat([
    box('ftyp', Buffer.from('qt  \0\0\0\0', 'latin1')),
    box('mdat', Buffer.alloc(16, 7)),
    box('moov', Buffer.concat([fullBox('mvhd', 0), box('trak', Buffer.concat([fullBox('tkhd', 1), box('mdia', fullBox('mdhd', 0))]))]))
  ])
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  setIsobmffCreationTime(buffer, new Date('2026-06-14T17:32:00Z'))
  const expected = Math.floor(Date.parse('2026-06-14T17:32:00Z') / 1000) + 2082844800
  const view = Buffer.from(buffer)
  const find = (type) => view.indexOf(Buffer.from(type, 'latin1')) + 4
  assert.equal(view.readUInt32BE(find('mvhd') + 4), expected)
  assert.equal(view.readUInt32BE(find('mvhd') + 8), expected)
  assert.equal(Number(view.readBigUInt64BE(find('tkhd') + 4)), expected)
  assert.equal(view.readUInt32BE(find('mdhd') + 4), expected)
  assert.ok(view.subarray(find('mdat'), find('mdat') + 16).every(byte => byte === 7))
})

test('import_model brings in an OBJ with its material and texture and the layer can be controlled', async () => {
  const modelDir = path.join(tempRoot, 'model-source')
  const objPath = await writeObjModel(modelDir, { segments: 24, sides: 8 })
  const { projectId } = await run('create_project', { name: 'Models' })
  const imported = await run('import_model', { projectId, filePath: objPath, addLayer: true, model: { material: 'gold' } })
  assert.equal(imported.asset.type, 'model')
  assert.equal(imported.asset.model.vertices, 24 * 8)
  assert.equal(imported.asset.model.faces, 24 * 8)
  assert.equal(imported.summary.textures, 1)
  assert.deepEqual(imported.summary.warnings, [])
  assert.equal(imported.textureAssetIds.length, 1)
  assert.equal(imported.asset.model.materials[0].textureAssetId, imported.textureAssetIds[0])
  assert.equal(imported.layer.type, 'model')
  assert.equal(imported.layer.modelOptions.material, 'gold')

  const layerId = imported.layer.id
  await run('set_keyframes', { projectId, layerId, property: 'modelRotationY', keyframes: [{ time: 0, value: 0 }, { time: 2, value: 360 }] })
  await run('set_property', { projectId, layerId, property: 'lightAzimuth', value: -30 })
  const updated = await run('update_layer', { projectId, layerId, model: { material: 'metal', color: '#3366FF', wireframe: true } })
  assert.deepEqual(updated.modelOptions, { material: 'metal', color: '#3366ff', wireframe: true, flatShading: false })

  const layer = await run('get_layer', { projectId, layerId })
  assert.equal(layer.properties.modelRotationY.keyframes.length, 2)
  assert.equal(layer.properties.lightAzimuth.value, -30)
  assert.equal(layer.properties.modelZoom.value, 100)

  const second = await run('add_model_layer', { projectId, assetId: imported.asset.id, model: { material: 'chrome' } })
  assert.equal(second.modelOptions.material, 'chrome')
  await rejects('add_model_layer', { projectId, assetId: imported.textureAssetIds[0] }, 'invalid_input', /not a 3D model/)
  await rejects('update_layer', { projectId, layerId: (await run('add_solid_layer', { projectId })).id, model: { material: 'gold' } }, 'invalid_input', /not a 3D model/)
  await rejects('update_layer', { projectId, layerId, model: { material: 'velvet' } }, 'invalid_input', /material/)
  await rejects('import_model', { projectId, filePath: path.join(modelDir, 'knot.mtl') }, 'invalid_input', /\.obj/)

  const bare = path.join(tempRoot, 'bare-model')
  await fs.mkdir(bare, { recursive: true })
  await fs.writeFile(path.join(bare, 'tri.obj'), 'mtllib missing.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
  const plain = await run('import_model', { projectId, filePath: path.join(bare, 'tri.obj') })
  assert.equal(plain.summary.materials, 0)
  assert.match(plain.summary.warnings[0], /missing\.mtl/)
  await fs.writeFile(path.join(bare, 'empty.obj'), '# nothing\n')
  await rejects('import_model', { projectId, filePath: path.join(bare, 'empty.obj') }, 'invalid_input', /no faces/)

  const project = await services.repo.read(projectId)
  const asset = project.data.assets.find(a => a.id === imported.asset.id)
  const mediaPath = path.join(services.repo.rootDir, projectId, 'media', asset.file.mediaFile)
  assert.ok((await fs.stat(mediaPath)).size > 0)
})

test('OBJ and MTL parsing handles options, missing data and texture lookup', async () => {
  const { inspectObjText, parseMtlText, findCompanionFile } = await import('../../src/models/objModel.js')
  const info = inspectObjText('mtllib a.mtl\nv -1 -2 -3\nv 4 5 6\nv 0 0 0\nvt 0 0\nf 1 2 3\nusemtl Red\n')
  assert.deepEqual(info.bounds, { min: [-1, -2, -3], max: [4, 5, 6] })
  assert.equal(info.hasNormals, false)
  assert.deepEqual(info.libraries, ['a.mtl'])
  assert.deepEqual(info.materialNames, ['Red'])
  const [red, glass] = parseMtlText('newmtl Red\nKd 1 0 0\nKe 0 0 0\nmap_Kd -o 0.5 0.5 0 -bm 1 tex\\Red Paint.jpg\nnewmtl Glass\nTr 0.75\nNs 0\n')
  assert.equal(red.color, '#ff0000')
  assert.equal(red.emissive, null)
  assert.equal(red.map, 'tex\\Red Paint.jpg')
  assert.equal(glass.opacity, 0.25)
  assert.equal(glass.roughness, 1)
  assert.equal(findCompanionFile(red.map, [{ name: 'other.png' }, { name: 'red paint.JPG' }]).name, 'red paint.JPG')
  assert.equal(findCompanionFile('nope.png', [{ name: 'other.png' }]), null)
})

test('set_anchor_point moves the anchor and keeps the layer in place', async () => {
  const { projectId } = await run('create_project', { name: 'Anchor Test' })
  const shape = await run('add_shape_layer', { projectId, paths: [{ type: 'rect', width: 400, height: 200 }], fill: '#ffffff' })
  await run('update_layer', { projectId, layerId: shape.id, rotation: 90, scale: [50, 50] })

  const corner = await run('set_anchor_point', { projectId, layerId: shape.id, preset: 'top-left' })
  assert.deepEqual(corner.anchorPoint.value, [-200, -100])
  assert.deepEqual(corner.position.value.map(Math.round), [1010, 440])

  const exact = await run('set_anchor_point', { projectId, layerId: shape.id, anchor: [0, 0] })
  assert.deepEqual(exact.anchorPoint.value, [0, 0])
  assert.deepEqual(exact.position.value.map(Math.round), [960, 540])

  await run('set_keyframes', { projectId, layerId: shape.id, property: 'position', keyframes: [{ time: 0, value: [960, 540] }, { time: 1, value: [1200, 540] }] })
  const modified = await run('set_anchor_point', { projectId, layerId: shape.id, preset: 'bottom-right', keyframeMode: 'modify' })
  assert.equal(modified.position.keyframes.length, 2)
  assert.deepEqual(modified.position.keyframes.map(k => k.value.map(Math.round)), [[910, 640], [1150, 640]])
  assert.deepEqual(modified.anchorPoint.value, [200, 100])

  const inserted = await run('set_anchor_point', { projectId, layerId: shape.id, preset: 'center', time: 0.5 })
  assert.equal(inserted.position.keyframes.length, 3)
  assert.deepEqual(inserted.anchorPoint.value, [0, 0])

  const camera = await run('add_camera_layer', { projectId })
  const cameraLayer = await run('get_layer', { projectId, layerId: camera.id })
  assert.equal(cameraLayer.properties.positionZ.value, 0)
  assert.equal(cameraLayer.properties.rotationY.value, 0)
  await rejects('set_anchor_point', { projectId, layerId: camera.id, preset: 'center' }, 'invalid_input', /no anchor point/)
  await rejects('set_anchor_point', { projectId, layerId: shape.id }, 'invalid_input', /preset/)

  const solid = await run('add_solid_layer', { projectId, color: '#123456' })
  await run('set_property', { projectId, layerId: solid.id, property: 'anchorPoint', value: [10, 20] })
  const solidLayer = await run('get_layer', { projectId, layerId: solid.id })
  assert.deepEqual(solidLayer.properties.anchorPoint.value, [10, 20])
})

test('camera moves 3D layers with parallax, dolly and tilt', () => {
  const comp = { width: 1000, height: 1000 }
  const focal = 1000
  const camera = (offset, rotation = [0, 0, 0], scale = 1) => ({ offset, rotation, scale })
  const near = { position: [500, 500], positionZ: 0, scale: [100, 100], anchorPoint: [0, 0] }
  const far = { ...near, positionZ: 1000 }
  const centerOf = (layer, cam) => createProjector(layer, comp, focal, cam)(0, 0)

  assert.deepEqual(centerOf(near, null), [500, 500])
  assert.deepEqual(centerOf(near, camera([100, 0, 0])), [400, 500])
  assert.deepEqual(centerOf(far, camera([100, 0, 0])), [450, 500])

  const edge = (cam) => createProjector(near, comp, focal, cam)(100, 0)[0] - 500
  assert.equal(edge(camera([0, 0, 0])), 100)
  assert.equal(edge(camera([0, 0, 500])), 200)
  assert.equal(edge(camera([0, 0, 0], [0, 0, 0], 2)), 200)

  const tilted = createProjector(near, comp, focal, camera([0, 0, 0], [Math.PI / 18, 0, 0]))(0, 100)
  assert.ok(Math.abs(tilted[1] - 600) > 1)
})

test('camera view matrix and its inverse cancel out', () => {
  const camera = createCamera({ width: 1000, height: 800 }, { position: [620, 380], rotation: 30, zoom: 150, fov: 50 })
  const apply = (m, [x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]
  assert.deepEqual(apply(camera.matrix, [620, 380]).map(v => Math.round(v * 1e6) / 1e6), [500, 400])
  const roundTrip = apply(camera.inverseMatrix, apply(camera.matrix, [123, 456]))
  assert.deepEqual(roundTrip.map(v => Math.round(v * 1e6) / 1e6), [123, 456])
})

test('particle field moves in 3D with parallax, depth and fly-through looping', () => {
  const bounds = { width: 1000, height: 1000 }
  const base = { size: 10 }
  const flat = createParticleField(base, bounds)
  assert.deepEqual(flat({ x: 120, y: -40, wraps: true }, 0.5), { x: 120, y: -40, scale: 1, distance: flat({ x: 0, y: 0, wraps: true }, 0.5).distance, fade: 1 })

  const near = createParticleField({ ...base, positionX: 100, fieldDepth: 2000 }, bounds)({ x: 0, y: 0, wraps: false }, 0.25)
  const far = createParticleField({ ...base, positionX: 100, fieldDepth: 2000 }, bounds)({ x: 0, y: 0, wraps: false }, 0.75)
  assert.ok(near.x > far.x)
  assert.ok(near.scale > 1 && far.scale < 1)

  const pushedBack = createParticleField({ ...base, positionZ: 1000 }, bounds)({ x: 200, y: 0, wraps: false }, 0.5)
  assert.ok(pushedBack.x < 200 && pushedBack.scale < 1)

  const loop = (positionZ) => createParticleField({ ...base, fieldDepth: 3000, loopDepth: true, positionZ }, bounds)({ x: 50, y: 0, wraps: false }, 0.3)
  assert.ok(loop(-400).scale > loop(0).scale)
  assert.deepEqual(loop(0), loop(-3000))

  const orbit = createParticleField({ ...base, rotationY: 90 }, bounds)({ x: 200, y: 0, wraps: false }, 0.5)
  assert.ok(Math.abs(orbit.x) < 1e-6)
})

test('particles can use other layers as sources', async () => {
  const { projectId } = await run('create_project', { name: 'Particle sources' })
  const logo = await run('add_text_layer', { projectId, text: 'A', visible: false })
  const star = await run('add_solid_layer', { projectId, color: '#ffcc00', width: 100, height: 100 })
  const field = await run('add_solid_layer', { projectId, color: '#000000' })
  const camera = await run('add_camera_layer', { projectId })
  const particles = await run('add_effect', { projectId, layerId: field.id, effectId: 'particles', params: { shape: 'file', sources: `${logo.id},${star.id}`, fieldDepth: 4000, loopDepth: 1, positionZ: { keyframes: [{ time: 0, value: 0 }, { time: 5, value: -8000 }] } } })
  const layer = await run('get_layer', { projectId, layerId: field.id })
  assert.equal(layer.properties[`effect_${particles.instanceId}_sources`].value, `${logo.id},${star.id}`)
  assert.equal(layer.properties[`effect_${particles.instanceId}_positionZ`].keyframes.length, 2)

  await rejects('update_effect', { projectId, layerId: field.id, instanceId: particles.instanceId, params: { sources: field.id } }, 'invalid_input', /not another visual layer/)
  await rejects('update_effect', { projectId, layerId: field.id, instanceId: particles.instanceId, params: { sources: camera.id } }, 'invalid_input', /not another visual layer/)
  await rejects('update_effect', { projectId, layerId: field.id, instanceId: particles.instanceId, params: { sources: 'missing_layer' } }, 'invalid_input', /not another visual layer/)

  const project = await run('get_project', { projectId, detailed: true })
  const tracks = project.compositions[0].layers.map(l => ({ id: l.id, effects: l.effects, transform: l.properties }))
  assert.deepEqual([...collectParticleSourceIds(tracks, 0)].sort(), [logo.id, star.id].sort())
})

test('copy_layers pastes one or many layers into the same or another composition', async () => {
  const { projectId, compositionId } = await run('create_project', { name: 'Copy paste' })
  const parent = await run('add_null_layer', { projectId, name: 'Rig' })
  const child = await run('add_text_layer', { projectId, text: 'Hello', parentId: parent.id })
  await run('set_keyframes', { projectId, layerId: child.id, property: 'opacity', keyframes: [{ time: 0, value: 0 }, { time: 1, value: 100 }] })
  const glow = await run('add_effect', { projectId, layerId: child.id, effectId: 'outer-glow' })
  const emitter = await run('add_solid_layer', { projectId, color: '#000000' })
  await run('add_effect', { projectId, layerId: emitter.id, effectId: 'particles', params: { shape: 'file', sources: child.id } })

  const same = await run('copy_layers', { projectId, layerIds: [child.id] })
  assert.equal(same.layers.length, 1)
  assert.notEqual(same.layers[0].id, child.id)
  assert.equal(same.layers[0].name, 'Hello')
  assert.equal(same.layers[0].parentId, parent.id)

  const other = await run('create_composition', { projectId, composition: { name: 'Second', makeActive: false } })
  const pasted = await run('copy_layers', { projectId, layerIds: [parent.id, child.id, emitter.id], fromCompositionId: compositionId, toCompositionId: other.id })
  assert.equal(pasted.compositionId, other.id)
  assert.equal(pasted.layers.length, 3)
  const byName = (name) => pasted.layers.find(layer => layer.name === name)
  const [rig, text, solid] = [byName('Rig'), byName('Hello'), byName('Solid')]
  assert.deepEqual(pasted.layers.map(layer => layer.name), ['Solid', 'Hello', 'Rig'])
  assert.equal(text.parentId, rig.id)
  const textLayer = await run('get_layer', { projectId, compositionId: other.id, layerId: text.id })
  assert.equal(textLayer.properties.opacity.keyframes.length, 2)
  assert.equal(textLayer.effects.length, 1)
  assert.notEqual(textLayer.effects[0].instanceId, glow.instanceId)
  const solidLayer = await run('get_layer', { projectId, compositionId: other.id, layerId: solid.id })
  const sourcesKey = Object.keys(solidLayer.properties).find(key => key.endsWith('_sources'))
  assert.equal(solidLayer.properties[sourcesKey].value, text.id)

  const loneChild = await run('copy_layers', { projectId, layerIds: [child.id], toCompositionId: other.id })
  assert.equal(loneChild.layers[0].parentId, null)

  const nested = await run('add_media_layer', { projectId, compositionId: other.id, assetId: compositionId })
  await rejects('copy_layers', { projectId, layerIds: [nested.id], fromCompositionId: other.id, toCompositionId: compositionId }, 'invalid_input', /nest this composition/)
  await rejects('copy_layers', { projectId, layerIds: ['nope'] }, 'not_found')
})

test('copy_effects copies one or all effects onto layers in any composition', async () => {
  const { projectId, compositionId } = await run('create_project', { name: 'Copy effects' })
  const source = await run('add_text_layer', { projectId, text: 'Source' })
  const blur = await run('add_effect', { projectId, layerId: source.id, effectId: 'gaussian-blur', params: { radius: { keyframes: [{ time: 0, value: 0 }, { time: 1, value: 30 }] } } })
  await run('add_effect', { projectId, layerId: source.id, effectId: 'outer-glow' })
  await run('add_effect', { projectId, layerId: source.id, effectId: 'typewriter' })
  const solid = await run('add_solid_layer', { projectId, color: '#ffffff' })
  const text = await run('add_text_layer', { projectId, text: 'Target' })

  const single = await run('copy_effects', { projectId, fromLayerId: source.id, instanceIds: [blur.instanceId], toLayerIds: [solid.id] })
  assert.equal(single.layers[0].effects.length, 1)
  assert.equal(single.layers[0].effects[0].effectId, 'gaussian-blur')
  const copiedId = single.layers[0].effects[0].instanceId
  assert.notEqual(copiedId, blur.instanceId)
  const solidLayer = await run('get_layer', { projectId, layerId: solid.id })
  assert.equal(solidLayer.properties[`effect_${copiedId}_radius`].keyframes.length, 2)

  const all = await run('copy_effects', { projectId, fromLayerId: source.id, toLayerIds: [solid.id, text.id] })
  const [onSolid, onText] = all.layers
  assert.deepEqual(onSolid.effects.map(e => e.effectId), ['gaussian-blur', 'outer-glow'])
  assert.equal(onSolid.skipped, 1)
  assert.deepEqual(onText.effects.map(e => e.effectId), ['gaussian-blur', 'outer-glow', 'typewriter'])
  assert.equal(onText.skipped, 0)

  const other = await run('create_composition', { projectId, composition: { name: 'Other', makeActive: false } })
  const remote = await run('add_solid_layer', { projectId, compositionId: other.id, color: '#000000' })
  const across = await run('copy_effects', { projectId, fromLayerId: source.id, fromCompositionId: compositionId, toCompositionId: other.id, toLayerIds: [remote.id] })
  assert.equal(across.compositionId, other.id)
  assert.equal(across.layers[0].effects.length, 2)

  const typewriterOnly = (await run('get_layer', { projectId, layerId: source.id })).effects.find(e => e.id === 'typewriter')
  await rejects('copy_effects', { projectId, fromLayerId: source.id, instanceIds: [typewriterOnly.instanceId], toLayerIds: [solid.id] }, 'invalid_input', /None of those effects work/)
  await rejects('copy_effects', { projectId, fromLayerId: solid.id, instanceIds: ['missing'], toLayerIds: [text.id] }, 'not_found')
})

test('particles follow the comp camera for fly-through moves', () => {
  const comp = { width: 1000, height: 1000 }
  const bounds = { width: 1000, height: 1000 }
  const focal = 1000
  const field = (cameraTransform, extra = {}) => createParticleField({ size: 10, fieldDepth: 4000, ...extra, camera: createCamera(comp, { position: [500, 500], fov: 50, zoom: 100, ...cameraTransform }), cameraFocal: focal }, bounds)
  const point = { x: 100, y: 0, wraps: false }

  const still = field({})(point, 0.5)
  const dollied = field({ positionZ: 500 })(point, 0.5)
  assert.ok(dollied.scale > still.scale)
  assert.ok(dollied.x > still.x)

  const nearMove = field({ position: [700, 500] })(point, 0.3).x - field({})(point, 0.3).x
  const farMove = field({ position: [700, 500] })(point, 0.9).x - field({})(point, 0.9).x
  assert.ok(nearMove < farMove)
  assert.ok(nearMove < 0 && farMove < 0)

  const looped = (z) => field({ positionZ: z }, { loopDepth: true })(point, 0.4)
  assert.ok(looped(100000).distance > 0)
  assert.deepEqual(looped(100000), looped(100000 - 4000))

  const turned = field({ rotationY: 20 })(point, 0.5)
  assert.ok(Math.abs(turned.x - still.x) > 1)
})

test('reset_layer restores transform and effect defaults', async () => {
  const { projectId } = await run('create_project', { name: 'Reset' })
  const solid = await run('add_solid_layer', { projectId, color: '#ffffff', threeD: true, positionZ: 400, rotation: 30, scale: [50, 80], opacity: 40 })
  await run('set_keyframes', { projectId, layerId: solid.id, property: 'position', keyframes: [{ time: 0, value: [0, 0] }, { time: 1, value: [500, 500] }] })
  await run('set_property', { projectId, layerId: solid.id, property: 'volume', value: 30 })
  const blur = await run('add_effect', { projectId, layerId: solid.id, effectId: 'gaussian-blur', params: { radius: { keyframes: [{ time: 0, value: 5 }, { time: 1, value: 50 }] } } })
  const glow = await run('add_effect', { projectId, layerId: solid.id, effectId: 'outer-glow', params: { intensity: 10 } })

  await run('reset_layer', { projectId, layerId: solid.id, transform: true })
  let layer = await run('get_layer', { projectId, layerId: solid.id })
  assert.deepEqual(layer.properties.position.value, [960, 540])
  assert.equal(layer.properties.position.keyframes.length, 0)
  assert.deepEqual(layer.properties.scale.value, [100, 100])
  assert.equal(layer.properties.rotation.value, 0)
  assert.equal(layer.properties.opacity.value, 100)
  assert.equal(layer.properties.positionZ.value, 0)
  assert.equal(layer.properties.volume.value, 30)
  assert.equal(layer.properties[`effect_${blur.instanceId}_radius`].keyframes.length, 2)

  await run('reset_layer', { projectId, layerId: solid.id, effects: true, instanceIds: [blur.instanceId] })
  layer = await run('get_layer', { projectId, layerId: solid.id })
  assert.equal(layer.properties[`effect_${blur.instanceId}_radius`].keyframes.length, 0)
  assert.equal(layer.properties[`effect_${blur.instanceId}_radius`].value, 15)
  assert.equal(layer.properties[`effect_${glow.instanceId}_intensity`].value, 10)

  await run('reset_layer', { projectId, layerId: solid.id, effects: true })
  layer = await run('get_layer', { projectId, layerId: solid.id })
  assert.equal(layer.properties[`effect_${glow.instanceId}_intensity`].value, 80)

  const camera = await run('add_camera_layer', { projectId })
  await run('set_property', { projectId, layerId: camera.id, property: 'fov', value: 90 })
  await run('reset_layer', { projectId, layerId: camera.id, transform: true })
  assert.equal((await run('get_layer', { projectId, layerId: camera.id })).properties.fov.value, 50)

  await rejects('reset_layer', { projectId, layerId: solid.id }, 'invalid_input', /Choose what to reset/)
})

test('camera depth of field blurs 3D layers away from the focus distance', async () => {
  const { projectId } = await run('create_project', { name: 'Focus' })
  const camera = await run('add_camera_layer', { projectId })
  let props = (await run('get_layer', { projectId, layerId: camera.id })).properties
  assert.equal(props.depthOfField.value, 0)
  assert.equal(props.aperture.value, 25)
  assert.equal(props.focusDistance.value, 2059)

  const { createDepthOfField, getLayerDepthBlur } = await import('../../src/engine/cameraDepth.js')
  const { createCamera, getFocalLength } = await import('../../src/engine/layer3d.js')
  const comp = { width: 1920, height: 1080 }
  const transform = { position: [960, 540], fov: 50, zoom: 100, depthOfField: 1, focusDistance: 2059, aperture: 25 }
  const focal = getFocalLength(comp, transform)
  const view = createCamera(comp, transform)
  const dof = createDepthOfField(transform, focal)
  const blurAt = (positionZ) => getLayerDepthBlur(dof, { position: [960, 540], positionZ }, comp, focal, view)
  assert.equal(blurAt(0), 0)
  assert.ok(blurAt(2000) > blurAt(500))
  assert.ok(blurAt(-1500) > 10)
  assert.equal(createDepthOfField({ ...transform, depthOfField: 0 }, focal), null)

  await run('set_property', { projectId, layerId: camera.id, property: 'depthOfField', value: 1 })
  await run('set_keyframes', { projectId, layerId: camera.id, property: 'focusDistance', keyframes: [{ time: 0, value: 1000 }, { time: 2, value: 3000 }] })
  props = (await run('get_layer', { projectId, layerId: camera.id })).properties
  assert.equal(props.depthOfField.value, 1)
  assert.equal(props.focusDistance.keyframes.length, 2)
})
