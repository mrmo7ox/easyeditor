import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { runOperation } from '../core/operations.js'
import { createServices } from '../core/services.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const { values: args } = parseArgs({ options: { hero: { type: 'string' }, tiles: { type: 'string' }, name: { type: 'string', default: 'Editing Pack V2 Recreation' } } })
const services = createServices()
const run = (name, input) => runOperation(name, input, services)

const W = 1920
const H = 1440
const FPS = 30
const DURATION = 15.8
const BUNNY_URL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
const HEAVY = 'Inter'
const BOTTOM = 100000

const { projectId } = await run('create_project', {
  name: args.name,
  composition: { name: 'Main', width: W, height: H, fps: FPS, duration: DURATION, bgColor: '#000000' }
})
const project = await run('get_project', { projectId })
const mainId = project.activeCompositionId

const keys = (layer, property, frames, compositionId = mainId) => run('set_keyframes', {
  projectId, compositionId, layerId: layer.id, property, mode: 'replace',
  keyframes: frames.map(([time, value, easing = 'ease-in-out']) => ({ time, value, easing }))
})

const effect = async (layer, effectId, params = {}, compositionId = mainId) => {
  const { instanceId } = await run('add_effect', { projectId, compositionId, layerId: layer.id, effectId })
  if (Object.keys(params).length) await run('update_effect', { projectId, compositionId, layerId: layer.id, instanceId, params })
  return {
    animate: (control, frames) => keys(layer, `effect_${instanceId}_${control}`, frames, compositionId)
  }
}

const text = (compositionId, value, options, layer = {}) => run('add_text_layer', {
  projectId, compositionId, text: value,
  textOptions: { fontFamily: HEAVY, fontWeight: '900', fillColor: '#111111', ...options },
  ...(compositionId === mainId ? { index: BOTTOM } : {}),
  ...layer
})

const solid = (compositionId, color, layer = {}) => run('add_solid_layer', { projectId, compositionId, color, ...(compositionId === mainId ? { index: BOTTOM } : {}), ...layer })

const comp = async (name, width, height, duration) => {
  const created = await run('create_composition', { projectId, composition: { name, width, height, fps: FPS, duration, makeActive: false } })
  return created.id
}

const importClip = (filePath, youtube) => filePath
  ? run('import_media', { projectId, filePath: path.resolve(filePath) })
  : run('import_youtube', { projectId, url: BUNNY_URL, mode: 'video', format: 'mp4', addLayer: false, ...youtube })

console.log(args.hero && args.tiles ? 'Importing local clips...' : 'Downloading Big Buck Bunny clips (CC BY 3.0, Blender Foundation)...')
const hero = await importClip(args.hero, { quality: 1080, start: 62, end: 68, name: 'bunny-hero.mp4' })
const tiles = await importClip(args.tiles, { quality: 480, start: 20, end: 500, name: 'bunny-tiles.mp4' })
const logo = await run('import_media', { projectId, filePath: path.join(here, '..', '..', 'public', 'logo.svg'), name: 'logo.svg' })

async function buildKeycap(letter) {
  const id = await comp(`Keycap ${letter}`, 240, 240, 1)
  await run('add_shape_layer', { projectId, compositionId: id, name: 'Base', paths: [{ type: 'rect', x: 0, y: 10, width: 214, height: 206, roundness: 34 }], fill: '#a3a3a3' })
  await run('add_shape_layer', { projectId, compositionId: id, name: 'Top', paths: [{ type: 'rect', x: 0, y: -8, width: 178, height: 164, roundness: 28 }], fill: '#f2f2f2' })
  await text(id, letter, { fontFamily: 'Playfair Display', fontWeight: '700', fontSize: 96, fillColor: '#2b2b2b' }, { position: [120, 112] })
  return id
}

async function buildWall() {
  const tileW = 720
  const tileH = 405
  const gap = 36
  const cols = 4
  const rows = 3
  const width = cols * tileW + (cols + 1) * gap
  const height = rows * tileH + (rows + 1) * gap
  const id = await comp('Video Wall', width, height, 7)
  await solid(id, '#050505', { name: 'Gutters', width, height })
  const tileScale = (tileW / (tiles.asset?.width || 854)) * 100
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const index = r * cols + c
      await run('add_media_layer', {
        projectId, compositionId: id, assetId: tiles.asset.id, name: `Tile ${index + 1}`,
        sourceOffset: 8 + index * 37, start: 0, duration: 7,
        position: [gap + tileW / 2 + c * (tileW + gap), gap + tileH / 2 + r * (tileH + gap)],
        scale: [tileScale, tileScale]
      })
    }
  }
  return id
}

async function buildTitle() {
  const id = await comp('Title', 1920, 720, 6)
  await text(id, '2', { fontSize: 230 }, { position: [960, 520] })
  await text(id, '“', { fontSize: 150, fillColor: '#e3141b' }, { position: [400, 340] })
  await text(id, '”', { fontSize: 150, fillColor: '#e3141b' }, { position: [1520, 340] })
  await text(id, 'EDITING PACK', { fontSize: 150 }, { position: [960, 350] })
  const top = await text(id, 'EASYEDITOR', { fontSize: 92, tracking: -2 }, { position: [960, 215], threeD: true, rotationX: -48 })
  await run('set_property', { projectId, compositionId: id, layerId: top.id, property: 'scale', value: [118, 100] })
  return id
}

const keycapIds = { W: await buildKeycap('W'), A: await buildKeycap('A'), N: await buildKeycap('N') }
const wallId = await buildWall()
const titleId = await buildTitle()

console.log('Building shot 7-9: end card...')
await text(mainId, 'Made with EasyEditor', { fontWeight: '700', fontSize: 34 }, { start: 12.6, duration: 3.15, position: [960, 1385] })
const logoLayer = await run('add_media_layer', { projectId, index: BOTTOM, assetId: logo.asset.id, start: 14.85, duration: 0.9, position: [960, 700], scale: [60, 60] })
await keys(logoLayer, 'scale', [[14.85, [45, 45], 'ease-out'], [15.1, [60, 60]]])

const list = await text(mainId, '- 3D Layers\n- Particles\n- Shakes\n- Turbulence\n- Light Leaks\n- Zoom Blur\n- Text Animations\n- Glitch FX\n- Blend Modes', { fontWeight: '700', fontSize: 54, lineHeight: 1.12, tracking: -1, align: 'left' }, { start: 12.75, duration: 2.1, position: [990, 1045] })
await effect(list, 'fade-in-char', { duration: 0.18, stagger: 0.006 })
const subtitle = await text(mainId, '(made in EasyEditor)', { fontWeight: '700', fontSize: 60, fillColor: '#e3141b', tracking: -1 }, { start: 12.65, duration: 2.2, position: [960, 735] })
await effect(subtitle, 'slide-in-char', { duration: 0.3, offsetY: 30, stagger: 0.012 })
const includes = await text(mainId, 'INCLUDES:', { fontSize: 84, tracking: -2 }, { start: 12.6, duration: 2.25, position: [960, 660] })
await effect(includes, 'slide-in-char', { duration: 0.3, offsetY: 40, stagger: 0.02 })

const title = await run('add_media_layer', { projectId, index: BOTTOM, assetId: titleId, start: 10.6, duration: 4.25, position: [960, 720], threeD: true })
await keys(title, 'scale', [[10.6, [10, 10], 'ease-out'], [11.45, [100, 100]], [12.3, [100, 100], 'ease-in-out'], [12.65, [72, 72]]])
await keys(title, 'rotationX', [[10.6, 35, 'ease-out'], [11.45, 0]])
await keys(title, 'position', [[12.3, [960, 720], 'ease-in-out'], [12.65, [960, 330]]])

const burst = await solid(mainId, '#ffffff', { name: 'File Burst', start: 10.45, duration: 4.4 })
await run('update_layer', { projectId, layerId: burst.id, motionBlur: true })
await effect(burst, 'particles', { mode: 'burst', shape: 'square', count: 120, size: 46, sizeVariation: 55, speed: 1700, spin: 260, tumble: 1, depth: 85, color: '#cfcfcf', color2Mix: 0, seed: 11 })
await solid(mainId, '#ffffff', { name: 'White', start: 10.45, duration: 5.3 })

console.log('Building shots 5-6: video wall...')
const flash = await run('add_adjustment_layer', { projectId, index: BOTTOM, name: 'Flashes', start: 3.95, duration: 6.5 })
const leak = await effect(flash, 'light-leak', { color: '#ff4a12', color2: '#ffe7b0', size: 95, speed: 2, seed: 4 })
await leak.animate('intensity', [
  [3.95, 80, 'ease-out'], [4.35, 0, 'linear'], [4.97, 0, 'linear'], [5.05, 55, 'ease-out'], [5.45, 0, 'linear'],
  [6.05, 0, 'linear'], [6.12, 60, 'ease-out'], [6.5, 0, 'linear'], [7.1, 0, 'linear'], [7.2, 40, 'ease-out'], [7.5, 0, 'linear'],
  [8.5, 0, 'linear'], [8.56, 80, 'ease-out'], [9.1, 0, 'linear'], [10.15, 0, 'ease-in'], [10.45, 100, 'linear']
])
const bright = await effect(flash, 'brightness-contrast', { brightness: 0, contrast: 8 })
await bright.animate('brightness', [[3.95, 40, 'ease-out'], [4.2, 0, 'linear'], [10.25, 0, 'ease-in'], [10.45, 140, 'linear']])

const whips = await run('add_adjustment_layer', { projectId, index: BOTTOM, name: 'Zoom Whips', start: 3.95, duration: 6.5 })
const zoom = await effect(whips, 'radial-blur', { type: 'zoom', amount: 0 })
await zoom.animate('amount', [
  [3.95, 55, 'ease-out'], [4.25, 0, 'linear'], [5.0, 0, 'linear'], [5.05, 30, 'ease-out'], [5.3, 0, 'linear'],
  [6.08, 0, 'linear'], [6.13, 35, 'ease-out'], [6.4, 0, 'linear'], [8.5, 0, 'linear'], [8.56, 40, 'ease-out'], [8.85, 0, 'linear'],
  [10.2, 0, 'ease-in'], [10.45, 90, 'linear']
])
await effect(whips, 'chromatic-aberration', { redShiftX: 4, blueShiftX: -4 })

const wallAngles = [
  [3.95, { position: [1150, 900], positionZ: -420, rotationX: 30, rotationY: -20, rotation: -9 }],
  [6.0, { position: [900, 660], positionZ: -250, rotationX: 28, rotationY: -16, rotation: -8 }],
  [8.5, { position: [1010, 560], positionZ: -120, rotationX: 26, rotationY: -12, rotation: -7 }],
  [8.55, { position: [700, 760], positionZ: -380, rotationX: 24, rotationY: 18, rotation: -5 }],
  [10.45, { position: [980, 420], positionZ: -150, rotationX: 22, rotationY: 24, rotation: -4 }]
]
const animateLikeWall = async (layer, offset = {}) => {
  for (const prop of ['position', 'positionZ', 'rotationX', 'rotationY', 'rotation']) {
    await keys(layer, prop, wallAngles.map(([time, values], i) => {
      const base = values[prop]
      const shift = offset[prop]
      const value = Array.isArray(base) ? [base[0] + (shift?.[0] || 0), base[1] + (shift?.[1] || 0)] : base + (shift || 0)
      return [time, value, i === 2 ? 'hold' : 'ease-in-out']
    }))
  }
}

const files = await text(mainId, '900+ FILES', { fontSize: 160, fillColor: '#ffffff', tracking: -3 }, { start: 8.55, duration: 1.9, threeD: true })
await run('set_property', { projectId, layerId: files.id, property: 'textSkew', value: -12 })
await effect(files, 'drop-shadow', { color: '#000000', opacity: 70, angle: 120, distance: 14, blur: 16 })
await animateLikeWall(files, { position: [200, -380], positionZ: -260 })
await keys(files, 'scale', [[8.55, [135, 135], 'ease-out'], [8.8, [100, 100]]])

const resources = await text(mainId, 'EDITING\nRESOURCES', { fontSize: 200, lineHeight: 0.88, fillColor: '#ffffff', tracking: -4 }, { start: 3.95, duration: 6.5, threeD: true })
await run('set_property', { projectId, layerId: resources.id, property: 'textSkew', value: -12 })
await effect(resources, 'drop-shadow', { color: '#000000', opacity: 70, angle: 120, distance: 16, blur: 18 })
await run('update_layer', { projectId, layerId: resources.id, motionBlur: true })
await animateLikeWall(resources, { position: [-160, -330], positionZ: -300 })
await keys(resources, 'scale', [[3.95, [170, 170], 'ease-out'], [4.3, [100, 100]], [8.5, [100, 100], 'hold'], [8.55, [92, 92]]])
await keys(resources, 'position', [
  [3.95, [1060, 600], 'ease-in-out'], [6.0, [930, 400], 'ease-in-out'], [8.5, [960, 300], 'hold'],
  [8.55, [640, 1040], 'ease-in-out'], [10.45, [880, 760]]
])

const wall = await run('add_media_layer', { projectId, index: BOTTOM, assetId: wallId, name: 'Video Wall', start: 3.95, duration: 6.5, threeD: true })
await run('update_layer', { projectId, layerId: wall.id, motionBlur: true })
await animateLikeWall(wall)
await effect(wall, 'shake', { amount: 12, rotation: 0.8, zoom: 2, frequency: 5, seed: 3 })
const turbs = await effect(wall, 'turbulent-displace', { amount: 0, size: 260, evolutionSpeed: 1.5, seed: 2 })
await turbs.animate('amount', [[4.95, 0, 'ease-out'], [5.1, 34, 'ease-in'], [5.5, 0, 'linear'], [6.05, 0, 'ease-out'], [6.2, 30, 'ease-in'], [6.6, 0, 'linear']])

console.log('Building shot 4: typography card...')
const glitch = await run('add_adjustment_layer', { projectId, index: BOTTOM, name: 'Glitch Beat', start: 3.42, duration: 0.17 })
await effect(glitch, 'crt-scanlines', { density: 4, opacity: 30, noise: 70 })
await effect(glitch, 'glitch-rgb', { offset: 16, frequency: 20, sliceNoise: 60 })

const pack = await text(mainId, 'EDITING PACK V2', { fontSize: 112, tracking: -3 }, { start: 2.95, duration: 1.0 })
await effect(pack, 'color-sweep', { fromColor: '#ff4d00', start: 0.22, duration: 0.06, stagger: 0 })
await effect(pack, 'scramble-text', { start: 0.47, duration: 0.16, stagger: 0, rate: 30, charset: 'alphanumeric' })
await keys(pack, 'scale', [[2.95, [112, 112], 'ease-out'], [3.1, [100, 100]]])

const editing = await text(mainId, 'EDITING', { fontSize: 112, fillColor: '#a0522d', tracking: -3 }, { start: 2.62, duration: 0.33 })
await effect(editing, 'fade-in-char', { duration: 0.12, stagger: 0.025 })
await effect(editing, 'color-sweep', { fromColor: '#f3b38a', start: 0, duration: 0.2, stagger: 0.03 })

const name = await text(mainId, 'EASYEDITOR', { fontSize: 112, tracking: -3 }, { start: 2.12, duration: 0.5 })
await effect(name, 'typewriter', { speed: 30, stagger: 0.03 })
await effect(name, 'color-sweep', { fromColor: '#e07b39', start: 0, duration: 0.28, stagger: 0.035 })

const card = await solid(mainId, '#ffffff', { name: 'Speck Card', width: 1520, height: 1440, start: 2.1, duration: 1.85 })
await effect(card, 'particles', { mode: 'drift', shape: 'dot', count: 340, size: 7, sizeVariation: 85, speed: 28, depth: 60, color: '#151515', color2: '#d9531e', color2Mix: 22, seed: 7, keepLayer: 1 })
await keys(card, 'scale', [[2.1, [108, 108], 'ease-out'], [2.3, [100, 100]]])

console.log('Building shots 1-3: keycaps, whip and hero...')
const watermark = await text(mainId, 'Big Buck Bunny (c) Blender Foundation | CC BY 3.0', { fontWeight: '700', fontSize: 28, fillColor: '#ffffff', shadowEnabled: true, shadowBlur: 6 }, { start: 1.2, duration: 0.9, position: [960, 1395] })
await run('update_layer', { projectId, layerId: watermark.id, opacity: 85 })

const heroScale = (H / (hero.asset?.height || 1080)) * 100
const heroLayer = await run('add_media_layer', { projectId, index: BOTTOM, assetId: hero.asset.id, name: 'Hero', start: 0.85, duration: 1.25, sourceOffset: 0.5 })
await run('update_layer', { projectId, layerId: heroLayer.id, motionBlur: true })
await keys(heroLayer, 'position', [[0.85, [3300, 820], 'ease-out'], [1.2, [960, 720]]])
await keys(heroLayer, 'rotation', [[0.85, 32, 'ease-out'], [1.2, 0]])
await keys(heroLayer, 'scale', [
  [0.85, [heroScale * 2.2, heroScale * 2.2], 'ease-out'], [1.2, [heroScale * 1.35, heroScale * 1.35], 'ease-out'],
  [1.6, [heroScale, heroScale], 'linear'], [1.95, [heroScale, heroScale], 'ease-in'], [2.1, [heroScale * 0.8, heroScale * 0.8]]
])
const smear = await effect(heroLayer, 'directional-blur', { angle: 0, length: 0 })
await smear.animate('length', [[0.85, 600, 'ease-out'], [1.15, 0]])
const heroZoom = await effect(heroLayer, 'radial-blur', { type: 'zoom', amount: 0 })
await heroZoom.animate('amount', [[1.15, 55, 'ease-out'], [1.5, 0]])
await effect(heroLayer, 'shake', { amount: 14, rotation: 1.2, zoom: 1.5, frequency: 9, seed: 5 })
await effect(heroLayer, 'chromatic-aberration', { redShiftX: 6, blueShiftX: -6 })

const keycapPlan = [
  ['W', { from: [620, -260], to: [760, 690], rotation: [-60, -8], rotationX: [140, 18], rotationY: [-120, -12], delay: 0 }],
  ['A', { from: [980, -320], to: [960, 702], rotation: [45, 4], rotationX: [-150, 6], rotationY: [100, 8], delay: 0.06 }],
  ['N', { from: [1320, -280], to: [1160, 684], rotation: [70, 7], rotationX: [120, -15], rotationY: [-90, 18], delay: 0.12 }]
]
for (const [letter, plan] of keycapPlan) {
  const layer = await run('add_media_layer', { projectId, index: BOTTOM, assetId: keycapIds[letter], name: `Key ${letter}`, start: 0, duration: 0.95, threeD: true })
  await run('update_layer', { projectId, layerId: layer.id, motionBlur: true })
  const land = 0.42 + plan.delay
  await keys(layer, 'position', [[plan.delay, plan.from, 'ease-out'], [land, plan.to, 'ease-in-out'], [0.95, [plan.to[0] * 0.9 + 96, plan.to[1] - 20]]])
  await keys(layer, 'positionZ', [[plan.delay, 500, 'ease-out'], [land, 0]])
  await keys(layer, 'rotation', [[plan.delay, plan.rotation[0], 'ease-out'], [land, plan.rotation[1]]])
  await keys(layer, 'rotationX', [[plan.delay, plan.rotationX[0], 'ease-out'], [land, plan.rotationX[1]]])
  await keys(layer, 'rotationY', [[plan.delay, plan.rotationY[0], 'ease-out'], [land, plan.rotationY[1]]])
  await keys(layer, 'scale', [[land, [100, 100], 'ease-in-out'], [0.95, [86, 86]]])
  await effect(layer, 'drop-shadow', { color: '#000000', opacity: 35, angle: 90, distance: 18, blur: 22 })
}
const whiteBg = await solid(mainId, '#f4f4f4', { name: 'Brighten', start: 0, duration: 0.95 })
await keys(whiteBg, 'opacity', [[0.45, 0, 'ease-in-out'], [0.72, 100]])
await solid(mainId, '#5c5c5c', { name: 'Grey', start: 0, duration: 0.95 })

console.log(JSON.stringify({ projectId, mainCompositionId: mainId }))
