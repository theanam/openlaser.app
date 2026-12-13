/**
 * Straightens the camera image onto the bed with WebGL: each pixel of a bed-sized texture looks up
 * its spot in the camera frame through the alignment's perspective map and lens distortion. Canvas 2D only does affine
 * transforms, so the perspective step happens here and the scene draws the result like an image.
 *
 * Output pixel (column c, row r) covers bed (c, r) / pxPerMm, so row 0 is bed y = 0. Drawn through
 * the bed → screen transform it lands the right way up on every origin corner.
 */
import { lensScale, lensToFrame } from 'libopenlaser/geometry';
import type { LensModel, Vec2 } from 'libopenlaser/geometry';

/** Grid cells per side for the Canvas 2D fallback; each cell is two affine-mapped triangles. */
const MESH = 16;
/** The fallback is slow on software rendering, so it re-renders at most this often. */
const FALLBACK_MS = 250;

/** Output resolution: fine enough to place art by eye, capped so big beds stay quick. */
export function warpSize(
  bedWidth: number,
  bedHeight: number,
): { width: number; height: number; pxPerMm: number } {
  const pxPerMm = Math.min(3, 2048 / Math.max(bedWidth, bedHeight, 1));
  return {
    width: Math.max(1, Math.round(bedWidth * pxPerMm)),
    height: Math.max(1, Math.round(bedHeight * pxPerMm)),
    pxPerMm,
  };
}

const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D frame;
uniform mat3 bedToLens;
uniform vec2 k;
uniform vec2 lensScale;
uniform vec2 outSize;
uniform float pxPerMm;
out vec4 color;
void main() {
  // Row 0 of the output (its top as read back) is bed y = 0.
  vec2 bed = vec2(gl_FragCoord.x, outSize.y - gl_FragCoord.y) / pxPerMm;
  vec3 p = bedToLens * vec3(bed, 1.0);
  if (p.z <= 0.0) { color = vec4(0.0); return; }
  vec2 lens = p.xy / p.z;
  float r2 = dot(lens, lens);
  lens *= 1.0 + k.x * r2 + k.y * r2 * r2;
  vec2 uv = lens / (2.0 * lensScale) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { color = vec4(0.0); return; }
  color = texture(frame, uv);
}`;

/**
 * Picks WebGL2 where the browser offers it, and a Canvas 2D mesh otherwise (Chrome turns WebGL off
 * on graphics chips it does not trust, common on older Linux laptops).
 */
export class CameraWarp {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private lastFallback = 0;

  constructor() {
    const glCanvas = document.createElement('canvas');
    const gl = glCanvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (gl && this.setup(gl)) {
      this.canvas = glCanvas;
      this.gl = gl;
    } else {
      // A canvas that handed out a WebGL context cannot give a 2D one, so the fallback gets its own.
      this.canvas = document.createElement('canvas');
      this.ctx2d = this.canvas.getContext('2d');
    }
  }

  /** Renders the current frame; false when nothing can draw or the frame is not ready. */
  render(
    source: CanvasImageSource & TexImageSource,
    model: LensModel,
    bedWidth: number,
    bedHeight: number,
    frame: { width: number; height: number },
  ): boolean {
    if (this.ctx2d) return this.renderMesh(this.ctx2d, source, model, bedWidth, bedHeight, frame);
    const gl = this.gl;
    if (!gl || !this.program) return false;
    const { width, height, pxPerMm } = warpSize(bedWidth, bedHeight);
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch {
      return false;
    }
    gl.useProgram(this.program);
    const h = model.h;
    const scale = lensScale(frame.width / frame.height);
    // Column-major for GLSL.
    gl.uniformMatrix3fv(this.uniform('bedToLens'), false, [
      h[0],
      h[3],
      h[6],
      h[1],
      h[4],
      h[7],
      h[2],
      h[5],
      h[8],
    ]);
    gl.uniform2f(this.uniform('k'), model.k1, model.k2);
    gl.uniform2f(this.uniform('lensScale'), scale.sx, scale.sy);
    gl.uniform2f(this.uniform('outSize'), width, height);
    gl.uniform1f(this.uniform('pxPerMm'), pxPerMm);
    gl.uniform1i(this.uniform('frame'), 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }

  /** Canvas 2D: each mesh triangle is drawn with the affine map that matches its three corners. */
  private renderMesh(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    model: LensModel,
    bedWidth: number,
    bedHeight: number,
    frame: { width: number; height: number },
  ): boolean {
    const now = performance.now();
    const { width, height, pxPerMm } = warpSize(bedWidth, bedHeight);
    const resized = this.canvas.width !== width || this.canvas.height !== height;
    if (!resized && now - this.lastFallback < FALLBACK_MS) return true;
    this.lastFallback = now;
    if (resized) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    // Output pixels and frame pixels of each grid node.
    const out: Vec2[][] = [];
    const img: Vec2[][] = [];
    for (let j = 0; j <= MESH; j++) {
      out.push([]);
      img.push([]);
      for (let i = 0; i <= MESH; i++) {
        const bed = { x: (bedWidth * i) / MESH, y: (bedHeight * j) / MESH };
        const uv = lensToFrame(model, frame.width / frame.height, bed);
        out[j].push({ x: bed.x * pxPerMm, y: bed.y * pxPerMm });
        img[j].push({ x: uv.x * frame.width, y: uv.y * frame.height });
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    for (let j = 0; j < MESH; j++) {
      for (let i = 0; i < MESH; i++) {
        const corners: [number, number][] = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ];
        for (const tri of [
          [0, 1, 2],
          [0, 2, 3],
        ]) {
          const d = tri.map((t) => out[corners[t][1]][corners[t][0]]);
          const s = tri.map((t) => img[corners[t][1]][corners[t][0]]);
          drawTriangle(ctx, source, s, d);
        }
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return true;
  }

  private uniform(name: string): WebGLUniformLocation | null {
    return this.gl && this.program ? this.gl.getUniformLocation(this.program, name) : null;
  }

  /** Compiles the shaders and sets up the quad and texture; false when WebGL cannot. */
  private setup(gl: WebGL2RenderingContext): boolean {
    const compile = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    if (!vs || !fs) return false;
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.program = program;
    return true;
  }
}

/**
 * Draws the part of `source` inside triangle `s` (frame px) onto triangle `d` (output px). The clip
 * is grown by half a pixel so neighbouring triangles leave no hairline gaps.
 */
function drawTriangle(ctx: CanvasRenderingContext2D, source: CanvasImageSource, s: Vec2[], d: Vec2[]): void {
  if (![...s, ...d].every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return;
  const [s0, s1, s2] = s;
  const [d0, d1, d2] = d;
  const det = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
  if (Math.abs(det) < 1e-9) return;
  // Affine map frame → output: [a c e; b d f].
  const a = ((d1.x - d0.x) * (s2.y - s0.y) - (d2.x - d0.x) * (s1.y - s0.y)) / det;
  const c = ((d2.x - d0.x) * (s1.x - s0.x) - (d1.x - d0.x) * (s2.x - s0.x)) / det;
  const b = ((d1.y - d0.y) * (s2.y - s0.y) - (d2.y - d0.y) * (s1.y - s0.y)) / det;
  const dd = ((d2.y - d0.y) * (s1.x - s0.x) - (d1.y - d0.y) * (s2.x - s0.x)) / det;
  const e = d0.x - a * s0.x - c * s0.y;
  const f = d0.y - b * s0.x - dd * s0.y;
  const cx = (d0.x + d1.x + d2.x) / 3;
  const cy = (d0.y + d1.y + d2.y) / 3;
  const grow = (p: Vec2) => {
    const len = Math.hypot(p.x - cx, p.y - cy) || 1;
    return { x: p.x + ((p.x - cx) / len) * 0.5, y: p.y + ((p.y - cy) / len) * 0.5 };
  };
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  const g = d.map(grow);
  ctx.moveTo(g[0].x, g[0].y);
  ctx.lineTo(g[1].x, g[1].y);
  ctx.lineTo(g[2].x, g[2].y);
  ctx.closePath();
  ctx.clip();
  ctx.setTransform(a, b, c, dd, e, f);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}
