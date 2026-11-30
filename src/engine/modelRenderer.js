import { MODEL_MATERIALS, normalizeModelOptions, readModelValues } from '../models/modelOptions'

const CAMERA_FOV = 30
const FIT_MARGIN = 1.04
const MAX_RENDER_DIMENSION = 4096
const KEY_LIGHT_STRENGTH = 2
const AMBIENT_STRENGTH = 0.5
const ENVIRONMENT_STRENGTH = 0.5
const MATERIAL_CACHE_LIMIT = 64

let libraryPromise = null
let studio = null
const models = new Map()
const materialSets = new Map()

const loadLibrary = () => {
    libraryPromise ||= Promise.all([
        import('three'),
        import('three/examples/jsm/loaders/OBJLoader.js'),
        import('three/examples/jsm/environments/RoomEnvironment.js'),
    ]).then(([THREE, { OBJLoader }, { RoomEnvironment }]) => ({ THREE, OBJLoader, RoomEnvironment }))
    return libraryPromise
}

function getStudio(lib) {
    if (studio && !studio.renderer.getContext().isContextLost()) return studio
    const { THREE, RoomEnvironment } = lib
    const canvas = document.createElement('canvas')
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(1)
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.NeutralToneMapping
    const pmrem = new THREE.PMREMGenerator(renderer)
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    const scene = new THREE.Scene()
    scene.environment = environment
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.01, 100)
    const keyLight = new THREE.DirectionalLight(0xffffff, 1)
    const ambient = new THREE.AmbientLight(0xffffff, 1)
    scene.add(keyLight, ambient)
    studio = { renderer, scene, camera, keyLight, ambient }
    return studio
}

const modelKey = (asset) => `${asset.id}|${asset.url}`

const textureAssetIds = (asset) => (asset.model?.materials || []).map(m => m.mapAssetId).filter(Boolean)

function loadTexture(lib, url) {
    return new Promise((resolve) => {
        new lib.THREE.TextureLoader().load(url, (texture) => {
            texture.colorSpace = lib.THREE.SRGBColorSpace
            resolve(texture)
        }, undefined, () => resolve(null))
    })
}

function normalizeObject(lib, object) {
    const { THREE } = lib
    let hasVertexColors = false
    object.traverse((child) => {
        if (!child.isMesh) return
        if (!child.geometry.getAttribute('normal')) child.geometry.computeVertexNormals()
        if (child.geometry.getAttribute('color')) hasVertexColors = true
    })
    const box = new THREE.Box3().setFromObject(object)
    const pivot = new THREE.Group()
    if (box.isEmpty()) {
        pivot.add(object)
        return { pivot, radius: 1, hasVertexColors }
    }
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const scale = 1 / Math.max(size.x, size.y, size.z, 1e-6)
    object.position.copy(center).multiplyScalar(-scale)
    object.scale.setScalar(scale)
    pivot.add(object)
    const radius = size.clone().multiplyScalar(scale / 2).length()
    return { pivot, radius: Math.max(radius, 1e-3), hasVertexColors }
}

async function loadModel(asset, assets) {
    const lib = await loadLibrary()
    const response = await fetch(asset.url)
    if (!response.ok) throw new Error(`Could not read the model file "${asset.name}"`)
    const object = new lib.OBJLoader().parse(await response.text())
    const { pivot, radius, hasVertexColors } = normalizeObject(lib, object)
    const textures = new Map()
    await Promise.all(textureAssetIds(asset).map(async (assetId) => {
        const textureAsset = assets.find(a => a.id === assetId)
        if (!textureAsset?.url) return
        const texture = await loadTexture(lib, textureAsset.url)
        if (texture) textures.set(assetId, texture)
    }))
    return { lib, pivot, radius, hasVertexColors, textures }
}

function requestModel(asset, assets) {
    const key = modelKey(asset)
    let entry = models.get(key)
    if (!entry) {
        entry = { status: 'loading', model: null, error: null, listeners: new Set() }
        entry.promise = loadModel(asset, assets).then((model) => {
            entry.status = 'ready'
            entry.model = model
        }, (err) => {
            entry.status = 'error'
            entry.error = err
            console.warn(`[modelRenderer] Could not load "${asset.name}"`, err)
        }).finally(() => {
            entry.listeners.forEach(listener => listener())
            entry.listeners.clear()
        })
        models.set(key, entry)
    }
    return entry
}

export function preloadModel(asset, assets) {
    return requestModel(asset, assets).promise
}

export function getReadyModel(asset, assets, onReady) {
    const entry = requestModel(asset, assets)
    if (entry.status === 'loading' && onReady) entry.listeners.add(onReady)
    return entry.status === 'ready' ? entry.model : null
}

function createSurfaceMaterial(THREE, preset, options, source, texture, vertexColors) {
    const usePreset = preset.id !== 'original'
    const params = {
        color: new THREE.Color(usePreset ? (preset.usesColor ? options.color : preset.color) : source?.color || options.color),
        metalness: usePreset ? preset.metalness : 0,
        roughness: usePreset ? preset.roughness : source?.roughness ?? 0.6,
        map: usePreset ? null : texture || null,
        wireframe: options.wireframe,
        flatShading: options.flatShading,
        side: THREE.DoubleSide,
        vertexColors: !usePreset && vertexColors,
    }
    if (!usePreset && source) {
        if (source.opacity < 1) Object.assign(params, { opacity: source.opacity, transparent: true })
        if (source.emissive) params.emissive = new THREE.Color(source.emissive)
    }
    if (preset.clearcoat) return new THREE.MeshPhysicalMaterial({ ...params, clearcoat: preset.clearcoat, clearcoatRoughness: 0.05 })
    return new THREE.MeshStandardMaterial(params)
}

function trimMaterialCache() {
    while (materialSets.size > MATERIAL_CACHE_LIMIT) {
        const [oldestKey, oldest] = materialSets.entries().next().value
        oldest.all.forEach(material => material.dispose())
        materialSets.delete(oldestKey)
    }
}

function getMaterialSet(model, asset, options) {
    const key = `${modelKey(asset)}|${options.material}|${options.color}|${options.wireframe}|${options.flatShading}|${JSON.stringify(asset.model?.materials || [])}`
    const cached = materialSets.get(key)
    if (cached) return cached
    const { THREE } = model.lib
    const preset = MODEL_MATERIALS.find(m => m.id === options.material) || MODEL_MATERIALS[0]
    const byName = new Map()
    const all = []
    if (preset.id === 'original') {
        (asset.model?.materials || []).forEach((source) => {
            const material = createSurfaceMaterial(THREE, preset, options, source, model.textures.get(source.mapAssetId), model.hasVertexColors)
            byName.set(source.name, material)
            all.push(material)
        })
    }
    const fallback = createSurfaceMaterial(THREE, preset, options, null, null, model.hasVertexColors)
    all.push(fallback)
    const set = { byName, fallback, all }
    materialSets.set(key, set)
    trimMaterialCache()
    return set
}

function assignMaterials(pivot, materialSet) {
    const pick = (original) => materialSet.byName.get(original?.name) || materialSet.fallback
    pivot.traverse((child) => {
        if (!child.isMesh) return
        child.userData.sourceMaterials ||= child.material
        const source = child.userData.sourceMaterials
        child.material = Array.isArray(source) ? source.map(pick) : pick(source)
    })
}

const toRadians = (degrees) => (degrees * Math.PI) / 180

function placeCamera(camera, radius, aspect) {
    const verticalHalf = toRadians(CAMERA_FOV / 2)
    const horizontalHalf = Math.atan(Math.tan(verticalHalf) * aspect)
    const distance = (radius * FIT_MARGIN) / Math.sin(Math.min(verticalHalf, horizontalHalf))
    camera.aspect = aspect
    camera.near = Math.max(0.001, distance - radius * 4)
    camera.far = distance + radius * 4
    camera.position.set(0, 0, distance)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
}

function placeLights(stage, values, radius) {
    const azimuth = toRadians(values.lightAzimuth)
    const elevation = toRadians(values.lightElevation)
    const reach = radius * 10
    stage.keyLight.position.set(Math.sin(azimuth) * Math.cos(elevation) * reach, Math.sin(elevation) * reach, Math.cos(azimuth) * Math.cos(elevation) * reach)
    stage.keyLight.intensity = values.lightIntensity * KEY_LIGHT_STRENGTH
    stage.ambient.intensity = values.ambient * AMBIENT_STRENGTH
    stage.scene.environmentIntensity = values.reflection * ENVIRONMENT_STRENGTH
}

export function drawModel(ctx, { model, asset, track, transform, localTime, width, height, pxScale }) {
    const scale = Math.min(pxScale, MAX_RENDER_DIMENSION / Math.max(width, height))
    const pixelWidth = Math.max(1, Math.round(width * scale))
    const pixelHeight = Math.max(1, Math.round(height * scale))
    const stage = getStudio(model.lib)
    const values = readModelValues(transform, localTime)
    const options = normalizeModelOptions(track.modelOptions)

    assignMaterials(model.pivot, getMaterialSet(model, asset, options))
    model.pivot.rotation.set(toRadians(values.rotationX), toRadians(values.rotationY), toRadians(values.rotationZ), 'YXZ')
    model.pivot.scale.setScalar(values.zoom)
    placeCamera(stage.camera, model.radius, pixelWidth / pixelHeight)
    placeLights(stage, values, model.radius)

    stage.scene.add(model.pivot)
    try {
        stage.renderer.setSize(pixelWidth, pixelHeight, false)
        stage.renderer.render(stage.scene, stage.camera)
    } finally {
        stage.scene.remove(model.pivot)
    }
    ctx.drawImage(stage.renderer.domElement, 0, 0, pixelWidth, pixelHeight, -width / 2, -height / 2, width, height)
}
