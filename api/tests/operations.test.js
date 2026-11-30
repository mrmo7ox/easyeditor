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
  await run('add_media_layer', { projectId, assetId: inner.id })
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
