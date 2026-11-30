import { createCompositionAsset } from '../layers/CompositionAsset.js'
import { createMediaLayer } from '../layers/MediaLayer.js'
import { createShapeLayer } from '../layers/ShapeLayer.js'
import { createTextLayer } from '../layers/TextLayer.js'
import { LAYER_EFFECTS } from '../effects/layer-effects.js'
import { createEffectInstance, seedEffectProperties } from '../store/projectData.js'
import { attachMask } from '../hooks/maskProperties.js'
import { generateId } from '../utils.js'

export const PSD_READ_OPTIONS = { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true }

export const PSD_IMPORT_DEFAULTS = {
    mode: 'composition',
    editableText: true,
    vectorShapes: true,
    layerStyles: true,
    includeHidden: true,
}

const BLEND_MODE_MAP = {
    'pass through': 'source-over',
    normal: 'source-over',
    darken: 'darken',
    multiply: 'multiply',
    'color burn': 'color-burn',
    lighten: 'lighten',
    screen: 'screen',
    'color dodge': 'color-dodge',
    'linear dodge': 'lighter',
    overlay: 'overlay',
    'soft light': 'soft-light',
    'hard light': 'hard-light',
    difference: 'difference',
    exclusion: 'exclusion',
}

const POINTS_PER_INCH = 72

const toHexByte = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')

export function psdColorToHex(color, fallback = '#000000') {
    if (!color) return fallback
    if ('r' in color) return `#${toHexByte(color.r)}${toHexByte(color.g)}${toHexByte(color.b)}`
    if ('fr' in color) return `#${toHexByte(color.fr * 255)}${toHexByte(color.fg * 255)}${toHexByte(color.fb * 255)}`
    if ('k' in color && !('c' in color)) {
        const gray = toHexByte(255 - color.k * 2.55)
        return `#${gray}${gray}${gray}`
    }
    return fallback
}

export function parsePostScriptFontName(name) {
    if (!name) return { fontFamily: 'Arial', fontWeight: 'normal' }
    const [familyPart, stylePart = ''] = name.split('-')
    const fontFamily = familyPart
        .replace(/(PS)?MT$/, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .trim() || 'Arial'
    const style = stylePart.toLowerCase()
    let fontWeight = 'normal'
    if (/black|heavy|extrabold|ultrabold/.test(style)) fontWeight = '900'
    else if (/bold/.test(style)) fontWeight = 'bold'
    else if (/light|thin|hairline/.test(style)) fontWeight = '300'
    return { fontFamily, fontWeight }
}

function toRgba8(pixels) {
    const { data, width, height } = pixels
    const out = new Uint8ClampedArray(width * height * 4)
    if (data instanceof Uint16Array) for (let i = 0; i < out.length; i++) out[i] = data[i] >> 8
    else if (data instanceof Float32Array) for (let i = 0; i < out.length; i++) out[i] = data[i] * 255
    else out.set(data.subarray(0, out.length))
    return out
}

function layerBounds(layer) {
    const left = layer.left || 0
    const top = layer.top || 0
    return { left, top, width: Math.max(0, (layer.right || 0) - left), height: Math.max(0, (layer.bottom || 0) - top) }
}

function pixelMaskFromLayerMask(mask) {
    if (!mask || mask.disabled || mask.fromVectorData || !mask.imageData) return null
    const bounds = layerBounds(mask)
    return { ...bounds, data: toRgba8(mask.imageData), channel: 0, defaultColor: mask.defaultColor ?? 0 }
}

function alphaMaskFromRaster(raster) {
    return { left: raster.left, top: raster.top, width: raster.width, height: raster.height, data: raster.data, channel: 3, defaultColor: 0 }
}

function applyAlphaMasks(raster, masks) {
    masks.forEach((mask) => {
        const { data } = raster
        for (let y = 0; y < raster.height; y++) {
            const my = raster.top + y - mask.top
            const rowInside = my >= 0 && my < mask.height
            for (let x = 0; x < raster.width; x++) {
                const mx = raster.left + x - mask.left
                const value = rowInside && mx >= 0 && mx < mask.width
                    ? mask.data[(my * mask.width + mx) * 4 + mask.channel]
                    : mask.defaultColor
                const i = (y * raster.width + x) * 4 + 3
                data[i] = (data[i] * value) / 255
            }
        }
    })
}

function rasterHasPixels(raster) {
    for (let i = 3; i < raster.data.length; i += 4) if (raster.data[i] > 0) return true
    return false
}

const roundCoordinate = (value) => Math.round(value * 1000) / 1000

function knotsToPoints(knots, originX, originY) {
    return knots.map(({ points }) => {
        const [inX, inY, x, y, outX, outY] = points.map(roundCoordinate)
        return {
            x: roundCoordinate(x - originX),
            y: roundCoordinate(y - originY),
            handleIn: { x: roundCoordinate(inX - x), y: roundCoordinate(inY - y) },
            handleOut: { x: roundCoordinate(outX - x), y: roundCoordinate(outY - y) },
        }
    })
}

function hasOnlyAdditivePaths(paths) {
    return paths.every((path, index) => index === 0 || !path.operation || path.operation === 'combine')
}

function unitsToPixels(units, pixelsPerInch) {
    if (!units) return 0
    return units.units === 'Points' ? (units.value * pixelsPerInch) / POINTS_PER_INCH : units.value
}

function findEffectDefinition(id) {
    return LAYER_EFFECTS.find((effect) => effect.id === id)
}

function addEffectWithParams(track, effectId, params) {
    const definition = findEffectDefinition(effectId)
    if (!definition) return
    const effect = createEffectInstance(definition)
    track.effects = [...(track.effects || []), effect]
    seedEffectProperties(track, effect)
    effect.controls.forEach((control) => {
        if (params[control.id] === undefined) return
        let value = params[control.id]
        if (typeof value === 'number') {
            if (control.min !== undefined) value = Math.max(control.min, value)
            if (control.max !== undefined) value = Math.min(control.max, value)
        }
        track.transform[`effect_${effect.instanceId}_${control.id}`].value = value
    })
}

function setClipToComposition(track, comp) {
    track.clips[0].start = 0
    track.clips[0].duration = comp.duration
}

function applyCommonLayerSettings(track, layer, comp, report) {
    track.name = layer.name || track.name
    track.visible = !layer.hidden
    track.transform.opacity = { value: Math.round((layer.opacity ?? 1) * 100), keyframes: [] }
    const blendMode = BLEND_MODE_MAP[layer.blendMode || 'normal']
    track.blendMode = blendMode || 'source-over'
    if (!blendMode) report.warn(`Blend mode "${layer.blendMode}" is not supported and was set to Normal (${layer.name}).`)
    setClipToComposition(track, comp)
}

class PsdConverter {
    constructor(psd, { fps, duration, options, createImageAsset, name }) {
        this.psd = psd
        this.fps = fps
        this.duration = duration
        this.options = { ...PSD_IMPORT_DEFAULTS }
        Object.entries(options || {}).forEach(([key, value]) => {
            if (value !== undefined) this.options[key] = value
        })
        this.createImageAsset = createImageAsset
        this.name = name
        this.compositions = []
        this.imageAssets = []
        this.fonts = new Set()
        this.counts = { images: 0, text: 0, shapes: 0, groups: 0, masks: 0, styles: 0, skipped: 0 }
        this.warnings = new Set()
        this.report = { warn: (message) => this.warnings.add(message) }
        this.globalAngle = psd.imageResources?.globalAngle ?? 120
        this.pixelsPerInch = psd.imageResources?.resolutionInfo?.horizontalResolution || POINTS_PER_INCH
    }

    newComposition(name) {
        const comp = createCompositionAsset({
            name,
            width: this.psd.width,
            height: this.psd.height,
            fps: this.fps,
            duration: this.duration,
        })
        this.compositions.push(comp)
        return comp
    }

    async convert() {
        const root = this.newComposition(this.name)
        await this.convertChildren(this.psd.children || [], root, [])
        if (root.tracks.length === 0 && this.psd.imageData) await this.convertRaster(this.flattenedLayer(), root, [])
        return {
            rootComposition: root,
            compositions: this.compositions,
            imageAssets: this.imageAssets,
            summary: { ...this.counts, fonts: [...this.fonts], warnings: [...this.warnings] },
        }
    }

    flattenedLayer() {
        return { name: 'Background', left: 0, top: 0, right: this.psd.width, bottom: this.psd.height, imageData: this.psd.imageData }
    }

    async convertChildren(children, comp, inheritedMasks) {
        let clipBase = null
        for (let index = 0; index < children.length; index++) {
            const layer = children[index]
            if (layer.hidden && !this.options.includeHidden) continue
            const masks = layer.clipping && clipBase ? [...inheritedMasks, clipBase] : inheritedMasks
            const result = await this.convertLayer(layer, comp, masks)
            if (layer.clipping) continue
            const clippedAbove = children[index + 1]?.clipping === true
            clipBase = clippedAbove ? this.clipBaseFor(layer, result) : null
        }
    }

    clipBaseFor(layer, result) {
        if (result?.raster) return alphaMaskFromRaster(result.raster)
        const bounds = layerBounds(layer)
        if (!layer.imageData || bounds.width === 0 || bounds.height === 0) return null
        return alphaMaskFromRaster({ ...bounds, data: toRgba8(layer.imageData) })
    }

    async convertLayer(layer, comp, inheritedMasks) {
        if (layer.children) return this.convertGroup(layer, comp, inheritedMasks)
        if (layer.adjustment) {
            this.counts.skipped++
            this.report.warn(`Adjustment layers are not converted (${layer.name}).`)
            return null
        }
        const canStayVector = inheritedMasks.length === 0 && !pixelMaskFromLayerMask(layer.mask)
        if (canStayVector && this.options.editableText && layer.text && this.isSimpleText(layer.text)) {
            return this.convertText(layer, comp)
        }
        if (canStayVector && this.options.vectorShapes && this.isConvertibleShape(layer)) {
            return this.convertShape(layer, comp)
        }
        return this.convertRaster(layer, comp, inheritedMasks)
    }

    async convertGroup(layer, comp, inheritedMasks) {
        const groupMask = pixelMaskFromLayerMask(layer.mask)
        const childMasks = groupMask ? [...inheritedMasks, groupMask] : inheritedMasks
        const groupComp = this.newComposition(layer.name || 'Group')
        await this.convertChildren(layer.children, groupComp, childMasks)
        const track = createMediaLayer(comp, groupComp)
        applyCommonLayerSettings(track, layer, comp, this.report)
        this.applyVectorMask(track, layer, comp.width / 2, comp.height / 2)
        this.applyLayerStyles(track, layer, 'group')
        comp.tracks.unshift(track)
        this.counts.groups++
        return null
    }

    isSimpleText(text) {
        const warp = text.warp?.style
        const onPath = text.textPath?.bezierCurve?.controlPoints?.length > 0
        return (!warp || warp === 'none') && text.orientation !== 'vertical' && !onPath
    }

    isConvertibleShape(layer) {
        const paths = layer.vectorMask?.paths
        if (!paths?.length || layer.vectorMask.invert) return false
        const fill = layer.vectorFill
        const fillIsSolid = fill?.type === 'color'
        const strokeIsSolid = layer.vectorStroke?.strokeEnabled && layer.vectorStroke.content?.type === 'color'
        const fillDisabled = layer.vectorStroke?.fillEnabled === false
        if (!(fillIsSolid || (fillDisabled && strokeIsSolid))) return false
        return hasOnlyAdditivePaths(paths)
    }

    async convertRaster(layer, comp, inheritedMasks) {
        const bounds = layerBounds(layer)
        if (!layer.imageData || bounds.width === 0 || bounds.height === 0) {
            if (layer.vectorFill && !layer.vectorMask) return this.convertFillLayer(layer, comp)
            this.counts.skipped++
            return null
        }
        const raster = { ...bounds, data: toRgba8(layer.imageData) }
        const ownMask = pixelMaskFromLayerMask(layer.mask)
        const masks = ownMask ? [...inheritedMasks, ownMask] : inheritedMasks
        applyAlphaMasks(raster, masks)
        if (masks.length > 0) this.counts.masks++
        if (!rasterHasPixels(raster)) {
            this.counts.skipped++
            return { raster }
        }
        const asset = await this.createImageAsset({
            name: `${layer.name || 'Layer'}.png`,
            width: raster.width,
            height: raster.height,
            data: raster.data,
        })
        this.imageAssets.push(asset)
        const track = createMediaLayer(comp, asset)
        applyCommonLayerSettings(track, layer, comp, this.report)
        track.transform.position.value = [raster.left + raster.width / 2, raster.top + raster.height / 2]
        if (!layer.vectorFill) this.applyVectorMask(track, layer, raster.left + raster.width / 2, raster.top + raster.height / 2)
        this.applyLayerStyles(track, layer, 'image')
        comp.tracks.unshift(track)
        this.counts.images++
        return { raster }
    }

    convertFillLayer(layer, comp) {
        if (layer.vectorFill.type !== 'color') {
            this.counts.skipped++
            this.report.warn(`Gradient and pattern fill layers are not converted (${layer.name}).`)
            return null
        }
        const { width, height } = comp
        const track = createShapeLayer(comp, layer.name, [{ id: generateId('shape_'), type: 'rect', x: 0, y: 0, width, height, roundness: 0 }], psdColorToHex(layer.vectorFill.color))
        applyCommonLayerSettings(track, layer, comp, this.report)
        this.applyLayerStyles(track, layer, 'shape')
        comp.tracks.unshift(track)
        this.counts.shapes++
        return null
    }

    convertShape(layer, comp) {
        const anchors = layer.vectorMask.paths.flatMap((path) => path.knots.map((knot) => knot.points.slice(2, 4).map(roundCoordinate)))
        const xs = anchors.map(([x]) => x)
        const ys = anchors.map(([, y]) => y)
        const centerX = (Math.min(...xs) + Math.max(...xs)) / 2
        const centerY = (Math.min(...ys) + Math.max(...ys)) / 2
        const paths = layer.vectorMask.paths
            .filter((path) => path.knots.length > 0)
            .map((path) => ({ id: generateId('shape_'), type: 'path', points: knotsToPoints(path.knots, centerX, centerY), closed: !path.open }))
        const stroke = layer.vectorStroke
        const fill = stroke?.fillEnabled === false || layer.vectorFill?.type !== 'color' ? 'none' : psdColorToHex(layer.vectorFill.color)
        const strokeEnabled = stroke?.strokeEnabled && stroke.content?.type === 'color'
        const track = createShapeLayer(
            comp,
            layer.name,
            paths,
            fill,
            strokeEnabled ? psdColorToHex(stroke.content.color) : null,
            strokeEnabled ? unitsToPixels(stroke.lineWidth, this.pixelsPerInch) : 0,
        )
        applyCommonLayerSettings(track, layer, comp, this.report)
        track.transform.position.value = [centerX, centerY]
        this.applyLayerStyles(track, layer, 'shape')
        comp.tracks.unshift(track)
        this.counts.shapes++
        return null
    }

    convertText(layer, comp) {
        const text = layer.text
        const style = text.style || text.styleRuns?.[0]?.style || {}
        const [xx = 1, xy = 0] = text.transform || []
        const scale = Math.hypot(xx, xy) || 1
        const fontSize = Math.max(1, (style.fontSize || 12) * scale)
        const { fontFamily, fontWeight } = parsePostScriptFontName(style.font?.name)
        this.fonts.add(fontFamily)
        const lineHeight = style.autoLeading === false && style.leading ? (style.leading * scale) / fontSize : 1.2
        const content = (text.text || '').replace(/\r\n?/g, '\n').replace(/\n$/, '')
        const track = createTextLayer(comp, content, {
            fontFamily,
            fontSize,
            fillColor: psdColorToHex(style.fillColor, '#000000'),
            tracking: ((style.tracking || 0) / 1000) * fontSize,
            lineHeight,
        })
        const justification = text.paragraphStyle?.justification || text.paragraphStyleRuns?.[0]?.style?.justification || 'left'
        track.textOptions.align = justification === 'center' || justification === 'right' ? justification : 'left'
        track.textOptions.fontWeight = style.fauxBold ? 'bold' : fontWeight
        if (style.strokeFlag && style.outlineWidth) {
            track.textOptions.strokeEnabled = true
            track.textOptions.strokeColor = psdColorToHex(style.strokeColor)
            track.textOptions.strokeWidth = style.outlineWidth * scale
            track.transform.strokeWidth.value = style.outlineWidth * scale
        }
        applyCommonLayerSettings(track, layer, comp, this.report)
        const bounds = layerBounds(layer)
        const hasBounds = bounds.width > 0 && bounds.height > 0
        const [, , , , tx = 0, ty = 0] = text.transform || []
        track.transform.position.value = hasBounds ? [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2] : [tx, ty]
        track.transform.rotation.value = (Math.atan2(xy, xx) * 180) / Math.PI
        this.applyLayerStyles(track, layer, 'text')
        comp.tracks.unshift(track)
        this.counts.text++
        return null
    }

    applyVectorMask(track, layer, originX, originY) {
        const vectorMask = layer.vectorMask
        if (!vectorMask?.paths?.length || vectorMask.disable) return
        if (vectorMask.invert || !hasOnlyAdditivePaths(vectorMask.paths)) {
            this.report.warn(`Inverted or subtracted vector masks are not converted (${layer.name}).`)
            return
        }
        vectorMask.paths.filter((path) => path.knots.length > 1).forEach((path) => {
            attachMask(track, {
                id: generateId('mask_'),
                type: 'path',
                color: '#ffcc00',
                points: knotsToPoints(path.knots, originX, originY),
                closed: true,
            })
        })
        this.counts.masks++
    }

    applyLayerStyles(track, layer, kind) {
        const effects = layer.effects
        if (!this.options.layerStyles || !effects || effects.disabled) return
        const shadow = effects.dropShadow?.find((entry) => entry.enabled !== false)
        if (shadow) {
            const angle = shadow.useGlobalLight === false ? (shadow.angle ?? 120) : this.globalAngle
            addEffectWithParams(track, 'drop-shadow', {
                color: psdColorToHex(shadow.color),
                opacity: Math.round((shadow.opacity ?? 0.75) * 100),
                angle: (((180 - angle) % 360) + 360) % 360,
                distance: unitsToPixels(shadow.distance, this.pixelsPerInch),
                blur: unitsToPixels(shadow.size, this.pixelsPerInch),
            })
            this.counts.styles++
        }
        const glow = effects.outerGlow
        if (glow && glow.enabled !== false) {
            addEffectWithParams(track, 'outer-glow', {
                color: psdColorToHex(glow.color, '#ffffff'),
                intensity: Math.round((glow.opacity ?? 0.75) * 100),
                radius: unitsToPixels(glow.size, this.pixelsPerInch),
                threshold: 0,
            })
            this.counts.styles++
        }
        const overlay = effects.solidFill?.find((entry) => entry.enabled !== false)
        const overlayIsOpaqueFill = overlay && (overlay.opacity ?? 1) >= 1 && (!overlay.blendMode || overlay.blendMode === 'normal')
        if (kind === 'shape' && overlayIsOpaqueFill && track.clips[0].fill !== 'none') {
            track.clips[0].fill = psdColorToHex(overlay.color)
            this.counts.styles++
        } else if (overlay) {
            addEffectWithParams(track, 'color-overlay', {
                color: psdColorToHex(overlay.color),
                opacity: Math.round((overlay.opacity ?? 1) * 100),
            })
            this.counts.styles++
        }
        const stroke = effects.stroke?.find((entry) => entry.enabled !== false)
        if (stroke) this.applyStrokeStyle(track, layer, kind, stroke)
        const unsupported = ['innerShadow', 'innerGlow', 'bevel', 'satin', 'gradientOverlay', 'patternOverlay']
            .filter((key) => {
                const value = effects[key]
                return Array.isArray(value) ? value.some((entry) => entry.enabled !== false) : value && value.enabled !== false
            })
        if (unsupported.length > 0) this.report.warn(`Some layer styles are not converted (${layer.name}: ${unsupported.join(', ')}).`)
    }

    applyStrokeStyle(track, layer, kind, stroke) {
        const color = psdColorToHex(stroke.color)
        const size = unitsToPixels(stroke.size, this.pixelsPerInch)
        const centeredWidth = stroke.position === 'center' ? size : size * 2
        if (stroke.fillType && stroke.fillType !== 'color') {
            this.report.warn(`Gradient and pattern strokes are not converted (${layer.name}).`)
            return
        }
        if (kind === 'text') {
            track.textOptions.strokeEnabled = true
            track.textOptions.strokeColor = color
            track.textOptions.strokeWidth = centeredWidth
            track.transform.strokeWidth.value = centeredWidth
        } else if (kind === 'shape' && !(track.clips[0].strokeWidth > 0)) {
            track.clips[0].stroke = color
            track.clips[0].strokeWidth = centeredWidth
        } else {
            this.report.warn(`Strokes on pixel layers and groups are not converted (${layer.name}).`)
            return
        }
        this.counts.styles++
    }
}

export function convertPsdToComposition(psd, settings) {
    return new PsdConverter(psd, settings).convert()
}

export function getPsdMergedImage(psd) {
    if (!psd.imageData) return null
    return { width: psd.width, height: psd.height, data: toRgba8(psd.imageData) }
}

export function psdBaseName(fileName) {
    return (fileName || 'Photoshop File').replace(/\.(psd|psb)$/i, '') || 'Photoshop File'
}
