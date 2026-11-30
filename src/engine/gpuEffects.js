const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAGMENT_HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uSource;
uniform ivec2 uSize;
out vec4 outColor;
ivec2 sourcePixel() {
  return ivec2(int(gl_FragCoord.x), uSize.y - 1 - int(gl_FragCoord.y));
}
bool inside(ivec2 p) {
  return p.x >= 0 && p.y >= 0 && p.x < uSize.x && p.y < uSize.y;
}
vec4 fetchClamped(ivec2 p) {
  return texelFetch(uSource, clamp(p, ivec2(0), uSize - 1), 0);
}
void emit(vec4 color) {
  outColor = vec4(color.rgb * color.a, color.a);
}
`;

const PROGRAM_SOURCES = {
  chromaticAberration: `
uniform ivec2 uRedShift;
uniform ivec2 uBlueShift;
void main() {
  ivec2 p = sourcePixel();
  vec4 base = texelFetch(uSource, p, 0);
  ivec2 rp = p - uRedShift;
  ivec2 bp = p - uBlueShift;
  vec4 red = inside(rp) ? texelFetch(uSource, rp, 0) : vec4(0.0);
  vec4 blue = inside(bp) ? texelFetch(uSource, bp, 0) : vec4(0.0);
  emit(vec4(red.r, base.g, blue.b, max(base.a, max(red.a, blue.a))));
}`,
  glitch: `
uniform sampler2D uRowShift;
void main() {
  ivec2 p = sourcePixel();
  int shift = int(texelFetch(uRowShift, ivec2(p.y, 0), 0).r);
  vec4 base = texelFetch(uSource, p, 0);
  vec4 red = fetchClamped(ivec2(p.x + shift, p.y));
  vec4 blue = fetchClamped(ivec2(p.x - shift, p.y));
  emit(vec4(red.r, base.g, blue.b, base.a));
}`,
  displace: `
uniform sampler2D uOffsets;
uniform float uStep;
void main() {
  ivec2 p = sourcePixel();
  vec2 g = vec2(p) / uStep;
  ivec2 cell = ivec2(floor(g));
  vec2 t = g - vec2(cell);
  vec2 o00 = texelFetch(uOffsets, cell, 0).rg;
  vec2 o10 = texelFetch(uOffsets, cell + ivec2(1, 0), 0).rg;
  vec2 o01 = texelFetch(uOffsets, cell + ivec2(0, 1), 0).rg;
  vec2 o11 = texelFetch(uOffsets, cell + ivec2(1, 1), 0).rg;
  vec2 offset = mix(mix(o00, o10, t.x), mix(o01, o11, t.x), t.y);
  emit(fetchClamped(ivec2(floor(vec2(p) + offset + 0.5))));
}`,
};

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'Shader compile failed');
  return shader;
}

function linkProgram(gl, vertexShader, fragmentSource) {
  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_HEADER + fragmentSource));
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'Program link failed');
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i);
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}

function createDataTexture(gl) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function createRunner() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  try {
    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const programs = {};
    Object.entries(PROGRAM_SOURCES).forEach(([name, source]) => {
      programs[name] = linkProgram(gl, vertexShader, source);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    return {
      canvas,
      gl,
      programs,
      maxSize: Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0], gl.getParameter(gl.MAX_VIEWPORT_DIMS)[1]),
      sourceTexture: createDataTexture(gl),
      dataTexture: createDataTexture(gl),
    };
  } catch (e) {
    console.warn('[gpuEffects] WebGL2 effects unavailable, using CPU fallback', e);
    return null;
  }
}

let sharedRunner;

function getRunner() {
  if (sharedRunner === undefined || sharedRunner?.gl.isContextLost()) sharedRunner = createRunner();
  return sharedRunner;
}

function uploadData(gl, texture, internalFormat, format, width, height, data) {
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, gl.FLOAT, data);
}

function runProgram(ctx, width, height, name, bindUniforms) {
  const runner = getRunner();
  if (!runner || width > runner.maxSize || height > runner.maxSize) return false;
  const { canvas, gl } = runner;
  try {
    if (canvas.width < width) canvas.width = width;
    if (canvas.height < height) canvas.height = height;
    const { program, uniforms } = runner.programs[name];
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, runner.sourceTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas);
    gl.uniform1i(uniforms.uSource, 0);
    gl.uniform2i(uniforms.uSize, width, height);
    bindUniforms(gl, uniforms, runner);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'copy';
    ctx.filter = 'none';
    ctx.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height);
    ctx.restore();
    return true;
  } catch (e) {
    console.warn('[gpuEffects] shader effect failed, using CPU fallback', e);
    sharedRunner = null;
    return false;
  }
}

export function gpuChromaticAberration(ctx, width, height, redX, redY, blueX, blueY) {
  return runProgram(ctx, width, height, 'chromaticAberration', (gl, uniforms) => {
    gl.uniform2i(uniforms.uRedShift, redX, redY);
    gl.uniform2i(uniforms.uBlueShift, blueX, blueY);
  });
}

export function gpuGlitch(ctx, width, height, rowShifts) {
  return runProgram(ctx, width, height, 'glitch', (gl, uniforms, runner) => {
    uploadData(gl, runner.dataTexture, gl.R32F, gl.RED, height, 1, rowShifts);
    gl.uniform1i(uniforms.uRowShift, 1);
  });
}

export function gpuDisplace(ctx, width, height, offsets, gridW, gridH, step) {
  return runProgram(ctx, width, height, 'displace', (gl, uniforms, runner) => {
    uploadData(gl, runner.dataTexture, gl.RG32F, gl.RG, gridW, gridH, offsets);
    gl.uniform1i(uniforms.uOffsets, 1);
    gl.uniform1f(uniforms.uStep, step);
  });
}
