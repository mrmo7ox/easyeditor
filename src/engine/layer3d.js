import { getAnchorPoint } from '../hooks/resolveTrackTransform.js';

export const THREE_D_PROPERTY_DEFAULTS = { positionZ: 0, rotationX: 0, rotationY: 0 };

const DEFAULT_FOV = 39.6;
const NEAR_PLANE_FRACTION = 0.05;
const MAX_WARP_DIMENSION = 8192;

export function isThreeDLayer(track) {
  return track?.threeD === true;
}

export function hasThreeDControls(track) {
  return isThreeDLayer(track) || track?.type === 'camera';
}

export function withThreeDProperties(transform = {}) {
  const next = { ...transform };
  Object.entries(THREE_D_PROPERTY_DEFAULTS).forEach(([key, value]) => {
    if (next[key] === undefined) next[key] = { value, keyframes: [] };
  });
  return next;
}

export function getFocalLength(comp, cameraTransform) {
  const fov = Number(cameraTransform?.fov);
  const angle = fov > 1 && fov < 179 ? fov : DEFAULT_FOV;
  return (comp.width || 1920) / 2 / Math.tan((angle * Math.PI) / 360);
}

function toRadians(value) {
  return ((Number(value) || 0) * Math.PI) / 180;
}

function rotateX([x, y, z], angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x, y * c - z * s, y * s + z * c];
}

function rotateY([x, y, z], angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x * c + z * s, y, -x * s + z * c];
}

function rotateZ([x, y, z], angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c, z];
}

function scalePair(transform) {
  const scale = Array.isArray(transform.scale) ? transform.scale : [transform.scale ?? 100, transform.scale ?? 100];
  return [scale[0] / 100, scale[1] / 100];
}

function placementMatrix(scale, angle, from, to) {
  const a = scale * Math.cos(angle);
  const b = scale * Math.sin(angle);
  return { a, b, c: -b, d: a, e: to[0] - a * from[0] + b * from[1], f: to[1] - b * from[0] - a * from[1] };
}

export function createCamera(comp, cameraTransform) {
  const cx = (comp.width || 1920) / 2;
  const cy = (comp.height || 1080) / 2;
  const [x, y] = cameraTransform.position ?? [cx, cy];
  const fov = Number(cameraTransform.fov) || 50;
  const scale = ((cameraTransform.zoom ?? 100) / 100) * (50 / fov);
  const rotation = Number(cameraTransform.rotation) || 0;
  return {
    matrix: placementMatrix(scale, -toRadians(rotation), [x, y], [cx, cy]),
    inverseMatrix: placementMatrix(1 / scale, toRadians(rotation), [cx, cy], [x, y]),
    offset: [x - cx, y - cy, Number(cameraTransform.positionZ) || 0],
    scale,
    rotation: [toRadians(cameraTransform.rotationX), toRadians(cameraTransform.rotationY), toRadians(rotation)],
  };
}

function toEyeSpace(point, camera, focal) {
  if (!camera) return [point[0], point[1], point[2] + focal];
  const [ox, oy, oz] = camera.offset;
  const [rx, ry, rz] = camera.rotation;
  const relative = [point[0] - ox, point[1] - oy, point[2] - oz + focal];
  return rotateX(rotateY(rotateZ(relative, -rz), -ry), -rx);
}

export function projectPoint(point, camera, focal) {
  const [x, y, depth] = toEyeSpace(point, camera, focal);
  if (depth < focal * NEAR_PLANE_FRACTION) return null;
  const scale = (focal / depth) * (camera?.scale ?? 1);
  return { x: x * scale, y: y * scale, scale, depth };
}

export function createProjector(transform, comp, focal, camera = null) {
  const cx = (comp.width || 1920) / 2;
  const cy = (comp.height || 1080) / 2;
  const px = transform.position?.[0] ?? cx;
  const py = transform.position?.[1] ?? cy;
  const pz = Number(transform.positionZ) || 0;
  const [sx, sy] = scalePair(transform);
  const [anchorX, anchorY] = getAnchorPoint(transform);
  const ax = toRadians(transform.rotationX), ay = toRadians(transform.rotationY), az = toRadians(transform.rotation);

  return (lx, ly) => {
    const local = rotateZ(rotateY(rotateX([(lx - anchorX) * sx, (ly - anchorY) * sy, 0], ax), ay), az);
    const projected = projectPoint([px - cx + local[0], py - cy + local[1], pz + local[2]], camera, focal);
    return projected ? [cx + projected.x, cy + projected.y] : null;
  };
}

export function estimateProjectedScale(transform, focal, camera = null) {
  const [sx, sy] = scalePair(transform);
  const cameraZ = camera?.offset[2] ?? 0;
  const depth = Math.max(focal * NEAR_PLANE_FRACTION, focal + (Number(transform.positionZ) || 0) - cameraZ);
  return Math.max(Math.abs(sx), Math.abs(sy)) * (focal / depth) * (camera?.scale ?? 1);
}

function squareToQuad(quad) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0;
  let h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) < 1e-12) return null;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
  }
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

const VERTEX_SHADER = `
attribute vec2 aUv;
uniform mat3 uH;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vec3 p = uH * vec3(aUv, 1.0);
  vUv = aUv;
  gl_Position = vec4(2.0 * p.x / uSize.x - p.z, p.z - 2.0 * p.y / uSize.y, 0.0, p.z);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D uTex;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(uTex, vUv);
}`;

function compileProgram(gl) {
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Shader compile failed');
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Program link failed');
  return program;
}

function createWarper() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const options = { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: true };
  const gl = canvas.getContext('webgl2', options) || canvas.getContext('webgl', options);
  if (!gl) return null;
  try {
    const program = compileProgram(gl);
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const aUv = gl.getAttribLocation(program, 'aUv');
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const isWebGL2 = typeof gl.generateMipmap === 'function' && typeof gl.texStorage2D === 'function';
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, isWebGL2 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    return {
      canvas,
      gl,
      isWebGL2,
      uH: gl.getUniformLocation(program, 'uH'),
      uSize: gl.getUniformLocation(program, 'uSize'),
      lost: false,
    };
  } catch (e) {
    console.warn('[layer3d] WebGL warp unavailable, using affine fallback', e);
    return null;
  }
}

let sharedWarper;

function getWarper() {
  if (sharedWarper === undefined || sharedWarper?.gl.isContextLost()) sharedWarper = createWarper();
  return sharedWarper;
}

function renderWarp(warper, source, quad, width, height) {
  const { canvas, gl } = warper;
  if (canvas.width < width) canvas.width = width;
  if (canvas.height < height) canvas.height = height;
  const h = squareToQuad(quad);
  if (!h) return false;
  gl.viewport(0, canvas.height - height, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  if (warper.isWebGL2) gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniformMatrix3fv(warper.uH, false, [h[0], h[3], h[6], h[1], h[4], h[7], h[2], h[5], h[8]]);
  gl.uniform2f(warper.uSize, width, height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return true;
}

function drawAffineTriangle(ctx, image, src, dst) {
  const [[u0, v0], [u1, v1], [u2, v2]] = src;
  const [[x0, y0], [x1, y1], [x2, y2]] = dst;
  const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
  if (Math.abs(det) < 1e-9) return;
  const a = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / det;
  const b = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / det;
  const c = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / det;
  const d = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / det;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.closePath();
  ctx.clip();
  ctx.setTransform(a, b, c, d, x0 - a * u0 - c * v0, y0 - b * u0 - d * v0);
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}

function quadBounds(quad, maxW, maxH) {
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(maxW, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(maxH, Math.ceil(Math.max(...ys)));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function drawWarpedImage(ctx, source, quad) {
  const bounds = quadBounds(quad, ctx.canvas.width, ctx.canvas.height);
  if (bounds.width <= 0 || bounds.height <= 0) return;
  const warper = bounds.width <= MAX_WARP_DIMENSION && bounds.height <= MAX_WARP_DIMENSION ? getWarper() : null;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (warper) {
    const local = quad.map(([x, y]) => [x - bounds.x, y - bounds.y]);
    if (renderWarp(warper, source, local, bounds.width, bounds.height)) {
      ctx.drawImage(warper.canvas, 0, 0, bounds.width, bounds.height, bounds.x, bounds.y, bounds.width, bounds.height);
    }
  } else {
    const w = source.width;
    const h = source.height;
    drawAffineTriangle(ctx, source, [[0, 0], [w, 0], [w, h]], [quad[0], quad[1], quad[2]]);
    drawAffineTriangle(ctx, source, [[0, 0], [w, h], [0, h]], [quad[0], quad[2], quad[3]]);
  }
  ctx.restore();
}
