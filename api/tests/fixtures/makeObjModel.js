import { promises as fs } from 'node:fs'
import path from 'node:path'
import { encodePng } from '../../core/png.js'

function torusKnotMesh(segments, sides, radius, tube) {
  const point = (u) => {
    const p = 2, q = 3
    const r = radius * (2 + Math.cos(q * u)) / 3
    return [r * Math.cos(p * u), r * Math.sin(p * u), radius * Math.sin(q * u) / 3]
  }
  const sub = (a, b) => a.map((v, i) => v - b[i])
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map(v => v / l) }
  const lines = []
  for (let i = 0; i < segments; i++) {
    const u = (i / segments) * Math.PI * 2
    const center = point(u)
    const tangent = norm(sub(point(u + 0.01), center))
    const normal = norm(cross(tangent, [0, 0, 1]))
    const binormal = cross(tangent, normal)
    for (let j = 0; j < sides; j++) {
      const v = (j / sides) * Math.PI * 2
      const n = normal.map((c, k) => c * Math.cos(v) + binormal[k] * Math.sin(v))
      lines.push(`v ${center.map((c, k) => (c + n[k] * tube).toFixed(5)).join(' ')}`)
      lines.push(`vn ${n.map(c => c.toFixed(5)).join(' ')}`)
      lines.push(`vt ${(i / segments).toFixed(5)} ${(j / sides).toFixed(5)}`)
    }
  }
  const index = (i, j) => (i % segments) * sides + (j % sides) + 1
  lines.push('usemtl Painted')
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const a = index(i, j), b = index(i + 1, j), c = index(i + 1, j + 1), d = index(i, j + 1)
      lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c} ${d}/${d}/${d}`)
    }
  }
  return lines
}

function stripeTexture(size) {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const stripe = Math.floor((x / size) * 12) % 2 === 0
      const o = (y * size + x) * 4
      data.set(stripe ? [230, 60, 80, 255] : [250, 220, 90, 255], o)
    }
  }
  return encodePng({ width: size, height: size, data })
}

export async function writeObjModel(directory, { segments = 160, sides = 24, withTexture = true } = {}) {
  await fs.mkdir(path.join(directory, 'textures'), { recursive: true })
  const obj = ['# torus knot', 'mtllib knot.mtl', 'o Knot', ...torusKnotMesh(segments, sides, 1, 0.22)].join('\n')
  const mtl = ['newmtl Painted', 'Kd 1 1 1', 'Ns 60', 'd 1', withTexture ? 'map_Kd -s 1 1 1 textures/stripes.png' : ''].join('\n')
  await fs.writeFile(path.join(directory, 'knot.obj'), obj)
  await fs.writeFile(path.join(directory, 'knot.mtl'), mtl)
  if (withTexture) await fs.writeFile(path.join(directory, 'textures', 'stripes.png'), stripeTexture(64))
  return path.join(directory, 'knot.obj')
}
