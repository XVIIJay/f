// Applies a Look to a picture on the graphics card. backend/offcut/media/compose.py does the same for
// the finished video; its order of steps and its constants are repeated here.

import { LINES, linePattern, type Look } from "./look.ts";

const SOFT = 0.011; // blur radius, share of the height
const BACKDROP = 0.03;
const BACKDROP_LIGHT = 0.55;
const SHUTTER = 0.8; // how much of a frame's movement is seen as blur
const SPOT_DARK = 0.82;

const VERTEX = `#version 300 es
in vec2 p;
out vec2 uv;
uniform float flip;
void main() { uv = vec2(p.x, flip > 0.5 ? 1.0 - p.y : p.y); gl_Position = vec4(p * 2.0 - 1.0, 0, 1); }`;

const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D image;
uniform vec2 size;
`;

// Camera, motion blur and colour split.
const PLACE = `${HEAD}
uniform float zoom, turn, smear, split, steps;
uniform vec2 centre;
uniform vec3 was;
vec3 seen(vec2 q, float t) {
  float now = mix(was.x, zoom, t);
  float c = cos(turn) / now, s = sin(turn) / now;
  vec2 d = (q - 0.5) * size;
  return texture(image, mix(was.yz, centre, t) + vec2(c * d.x - s * d.y, s * d.x + c * d.y) / size).rgb;
}
// A fast move is seen as the average of the way it went.
float way(float i) { return steps > 0.0 ? 1.0 - ${SHUTTER} * (mod(i, steps) + 0.5) / steps : 1.0; }
vec3 moved(vec2 q) {
  if (smear * size.x < 2.0) {
    if (steps < 1.0) return seen(q, 1.0);
    vec3 all = vec3(0);
    for (float i = 0.0; i < steps; i++) all += seen(q, way(i));
    return all / steps;
  }
  vec3 sum = vec3(0);
  for (int i = 0; i < 48; i++)
    sum += seen(vec2(clamp(q.x + smear * ((float(i) + 0.5) / 48.0 - 0.5), 0.0, 1.0), q.y),
      way(float(i)));
  return sum / 48.0;
}
void main() {
  color = vec4(moved(uv), 1);
  if (split > 0.0) {
    color.r = moved(vec2(min(uv.x + split, 1.0), uv.y)).r;
    color.b = moved(vec2(max(uv.x - split, 0.0), uv.y)).b;
  }
}`;

// Part of the recording, drawn into its place with gl.viewport.
const PANE = `${HEAD}
uniform vec4 part;
uniform float light;
void main() { color = vec4(texture(image, part.xy + uv * part.zw).rgb * light, 1); }`;

const BLUR = `${HEAD}
uniform vec2 step;
void main() {
  vec3 sum = vec3(0);
  float all = 0.0;
  for (int i = -6; i <= 6; i++) {
    float w = exp(-float(i * i) / 8.0);
    sum += w * texture(image, uv + step * float(i)).rgb;
    all += w;
  }
  color = vec4(sum / all, 1);
}`;

const FINISH = `${HEAD}
uniform sampler2D soft;
uniform float blur, glow, colour, vignette, grain, lines, flash, dim, seed, shape, shown, tinted, dark;
uniform vec3 cover, tint, spot;
uniform float pattern[${LINES}];
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float noise(vec2 q) {
  vec3 v = fract(vec3(q.xyx) * 0.1031 + seed * 0.137);
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}
void main() {
  vec3 c = texture(image, uv).rgb;
  vec3 s = texture(soft, uv).rgb;
  c = mix(c, s, blur);
  if (glow > 0.0) c = min(c + max(dot(s, LUMA) - 0.6, 0.0) * 1.1 * glow, 1.0);
  float y = dot(c, LUMA);
  c = clamp(y + (c - y) * colour, 0.0, 1.0);
  c = mix(c, tint, tinted);
  if (dark > 0.0) {
    float far = length(vec2((uv.x - spot.x) * size.x / size.y / (spot.z * 0.4), (uv.y - spot.y) / (spot.z / 2.0)));
    c *= 1.0 - smoothstep(0.82, 1.2, far) * ${SPOT_DARK} * dark;
    c = mix(c, vec3(1), exp(-pow((far - 0.92) / 0.14, 2.0)) * 0.22 * dark);
  }
  vec2 d = uv - 0.5;
  float r = length(d) * sqrt(2.0);
  c *= 1.0 - smoothstep(0.45, 1.05, r) * 0.75 * vignette;
  if (grain > 0.0) {
    vec2 q = floor(uv * size);
    float n = noise(q) + noise(q + 17.0) + noise(q + 43.0) - 1.5;
    c = clamp(c + n * 0.07 * grain, 0.0, 1.0);
  }
  if (lines > 0.0) {
    int i = int(min((atan(d.y, d.x) / 6.28318531 + 0.5) * ${LINES}.0, ${LINES - 1}.0));
    c = mix(c, vec3(1), pattern[i] * smoothstep(0.5, 0.95, r) * 0.85 * lines);
  }
  c = mix(c, vec3(1), flash);
  c *= 1.0 - dim;
  if (shape > 0.5) {
    float at = shape > 1.5 ? uv.x : length(d * size) / (length(size) / 2.0);
    c = mix(c, cover, clamp((at - shown * 1.01) / 0.01 + 1.0, 0.0, 1.0));
  }
  color = vec4(c, 1);
}`;

type Target = { texture: WebGLTexture; frame: WebGLFramebuffer; width: number; height: number };
type Program = { program: WebGLProgram; places: Map<string, WebGLUniformLocation | null> };

export class Shader {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private programs: Record<"pane" | "place" | "blur" | "finish", Program>;
  private source: WebGLTexture;
  private targets: Target[] = [];

  constructor() {
    this.canvas = document.createElement("canvas");
    const gl = this.canvas.getContext("webgl2", { alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error("This browser cannot show zooms and effects in the preview.");
    this.gl = gl;
    this.programs = {
      pane: this.build(PANE),
      place: this.build(PLACE), blur: this.build(BLUR), finish: this.build(FINISH) };
    this.source = this.texture();
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  private build(fragment: string): Program {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, text] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(`The preview effects did not start: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, "p");
    gl.linkProgram(program);
    return { program, places: new Map() };
  }

  private texture(): WebGLTexture {
    const { gl } = this;
    const made = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    for (const way of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, way, gl.LINEAR);
    return made;
  }

  private target(index: number, width: number, height: number): Target {
    const { gl } = this;
    const old = this.targets[index];
    if (old && old.width === width && old.height === height) return old;
    if (old) {
      gl.deleteTexture(old.texture);
      gl.deleteFramebuffer(old.frame);
    }
    const texture = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return (this.targets[index] = { texture, frame, width, height });
  }

  private pass(
    which: keyof Shader["programs"],
    textures: WebGLTexture[],
    to: Target | null,
    values: Record<string, number | number[]>,
    box: [x: number, y: number, width: number, height: number] | null = null,
  ) {
    const { gl } = this;
    const { program, places } = this.programs[which];
    gl.useProgram(program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null);
    if (box) gl.viewport(...box);
    else gl.viewport(0, 0, to?.width ?? this.canvas.width, to?.height ?? this.canvas.height);
    const where = (name: string) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      return places.get(name)!;
    };
    textures.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(where(["image", "soft"][i]!), i);
    });
    // Pictures start at the top, the canvas at the bottom. Steps in between keep the picture's order.
    gl.uniform1f(where("flip"), to ? 0 : 1);
    for (const [name, value] of Object.entries(values)) {
      if (typeof value === "number") gl.uniform1f(where(name), value);
      else if (value.length === 2) gl.uniform2fv(where(name), value);
      else if (value.length === 3) gl.uniform3fv(where(name), value);
      else if (value.length === 4) gl.uniform4fv(where(name), value);
      else gl.uniform1fv(where(name), value);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** The parts of the recording at their places. */
  private arrange(look: Look, width: number, height: number): WebGLTexture {
    if (!look.panes.length) return this.source;
    const { gl } = this;
    const framed = this.target(3, width, height);
    for (const pane of [...look.panes].sort((a, b) => Number(b.soft) - Number(a.soft))) {
      const x = Math.round((pane.to[0] * width) / 2) * 2;
      const y = Math.round((pane.to[1] * height) / 2) * 2;
      const w = Math.round(((pane.to[0] + pane.to[2]) * width) / 2) * 2 - x;
      const h = Math.round(((pane.to[1] + pane.to[3]) * height) / 2) * 2 - y;
      if (pane.soft) {
        const [sw, sh] = [Math.max(1, width >> 3), Math.max(1, height >> 3)];
        const small = this.target(4, sw, sh);
        const across = this.target(5, sw, sh);
        this.pass("pane", [this.source], small, { part: pane.of, light: BACKDROP_LIGHT });
        const reach = BACKDROP / 2;
        this.pass("blur", [small.texture], across, { step: [(reach * height) / width, 0] });
        this.pass("blur", [across.texture], small, { step: [0, reach] });
        this.pass("pane", [small.texture], framed, { part: [0, 0, 1, 1], light: 1 });
        continue;
      }
      if (pane.edge) {
        const e = Math.max(1, Math.round(0.003 * height));
        gl.bindFramebuffer(gl.FRAMEBUFFER, framed.frame);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x - e, y - e, w + 2 * e, h + 2 * e);
        gl.clearColor(1, 1, 1, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.SCISSOR_TEST);
      }
      this.pass("pane", [this.source], framed, { part: pane.of, light: 1 }, [x, y, w, h]);
    }
    return framed.texture;
  }

  /** The finished picture is on `canvas` afterwards. */
  draw(picture: ImageBitmap, look: Look, frame: number, [width, height]: [number, number]) {
    const { gl, canvas } = this;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.source);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    const size = [width, height];
    const source = this.arrange(look, width, height);

    const placed = this.target(0, width, height);
    this.pass("place", [source], placed, {
      size,
      zoom: look.zoom,
      centre: [look.x, look.y],
      turn: (look.turn * Math.PI) / 180,
      smear: look.smear,
      split: look.split,
      was: look.was ?? [look.zoom, look.x, look.y],
      steps: look.was ? look.steps : 0,
    });
    let soft = placed;
    if (look.blur || look.glow) {
      const [w, h] = [Math.max(1, width >> 2), Math.max(1, height >> 2)];
      const reach = SOFT / 2;
      const across = this.target(1, w, h);
      soft = this.target(2, w, h);
      this.pass("blur", [placed.texture], across, { step: [(reach * height) / width, 0] });
      this.pass("blur", [across.texture], soft, { step: [0, reach] });
    }
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [shape, shown, colour] = look.reveal ?? ["", 1, "#000000"];
    this.pass("finish", [placed.texture, soft.texture], null, {
      size,
      blur: look.blur,
      glow: look.glow,
      colour: look.colour,
      vignette: look.vignette,
      grain: look.grain,
      lines: look.lines,
      flash: look.flash,
      dim: look.dim,
      seed: frame % 97,
      pattern: linePattern(look.lines ? look.seed : 0),
      shape: shape === "circle" ? 1 : shape === "wipe" ? 2 : 0,
      shown,
      cover: rgb(colour),
      tint: rgb(look.tint?.[0] ?? "#000000"),
      tinted: look.tint?.[1] ?? 0,
      spot: look.spot?.slice(0, 3) ?? [0.5, 0.5, 1],
      dark: look.spot?.[3] ?? 0,
    });
  }

  close() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
