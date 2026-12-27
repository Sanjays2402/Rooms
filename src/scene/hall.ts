import { DOOR, FRAGMENT, MAX_ROOMS, VERTEX } from './shader'

export type Vec3 = [number, number, number]
export interface Light {
  top: Vec3
  low: Vec3
}
export interface View {
  cam: Vec3
  day: number
  angle: number[]
  glow: number[]
  lights: Light[]
  doors: number[]
}
/** Where the doors stand, in metres. More doors stand closer together. */
export function doorsFor(count: number): number[] {
  const apart = [0, 0, 2.84, 2.3, 1.95][count] ?? 1.95
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * apart)
}
export const LENS = { half: 0.352, shift: 0.036 }
export const EYE = 1.45
/** Far enough back to see every door, with enough wall at each end for a note you can still read. */
export function homeFor(doors: number[], width: number, height: number): Vec3 {
  const outer = Math.max(...doors) + DOOR.width / 2,
    note = 200
  return [0, EYE, Math.max(6.3, (outer * height) / (2 * LENS.half * Math.max(80, width / 2 - note)))]
}

/** Where a point on the wall lands on screen, so words and paper can sit exactly on the architecture. */
export function project(x: number, y: number, view: Pick<View, 'cam'>, width: number, height: number, z = 0) {
  const depth = view.cam[2] - z,
    k = height / 2 / LENS.half / depth
  return {
    x: width / 2 + (x - view.cam[0]) * k,
    y: height / 2 - (y - view.cam[1] + LENS.shift * depth) * k,
    scale: k,
  }
}
export function doorBox(i: number, view: Pick<View, 'cam' | 'doors'>, width: number, height: number) {
  const a = project(view.doors[i] - DOOR.width / 2, DOOR.height, view, width, height),
    b = project(view.doors[i] + DOOR.width / 2, 0, view, width, height)
  return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y, scale: a.scale }
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** "#rrggbb" to light, a little stronger than the colour itself so that it glows. */
export const light = (hex: string, power = 1): Vec3 =>
  [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255) * power) as Vec3

/** Finest first: how much of the screen's resolution to draw, and how often to sample each point. */
const DETAIL = [
  [1, 4],
  [0.75, 4],
  [0.75, 1],
  [0.5, 1],
  [0.3, 1],
  [0.18, 1],
] as const
/** The finest detail that keeps a frame under 9 ms, given what one sample of one point costs. */
export const detailFor = (msPerSample: number, points: number) =>
  DETAIL.find(([scale, samples]) => msPerSample * points * scale * scale * samples < 9) ?? DETAIL.at(-1)!

/** Draws only when something changed, so an open hallway that nobody touches costs nothing. */
export class Hall {
  private gl: WebGL2RenderingContext
  private program: WebGLProgram
  private at = new Map<string, WebGLUniformLocation | null>()
  private frame = 0
  private cost: number | null = null
  private samples = 4
  view: View | null = null

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('This computer can’t draw the hallway.')
    this.gl = gl
    this.program = this.build()
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
    canvas.addEventListener('webglcontextrestored', () => {
      this.at.clear()
      this.program = this.build()
      this.draw()
    })
  }
  private build() {
    const { gl } = this,
      program = gl.createProgram()!
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, source)
      gl.compileShader(s)
      gl.attachShader(program, s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error(gl.getShaderInfoLog(s) ?? 'The hallway could not be drawn.')
    }
    gl.linkProgram(program)
    gl.useProgram(program)
    gl.bindVertexArray(gl.createVertexArray())
    return program
  }
  private u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name))
    return this.at.get(name)!
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas,
      full = Math.min(devicePixelRatio, 2),
      [scale, samples] = detailFor(this.measure(), w * h * full * full)
    this.samples = samples
    const [pw, ph] = [Math.round(w * full * scale), Math.round(h * full * scale)]
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw
      this.canvas.height = ph
      this.draw()
    }
  }
  /**
   * Times the drawing, once, so a slow computer gets a softer picture instead of a jerky walk. It starts tiny and grows
   * until the time is long enough to trust: on a fast card, a tiny picture takes no longer than asking for it.
   */
  private measure() {
    if (this.cost !== null || !this.view) return this.cost ?? 0
    const { gl } = this,
      done = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    this.samples = 4
    for (let w = 128; ; w *= 2) {
      const h = Math.round(w * 0.6)
      this.canvas.width = w
      this.canvas.height = h
      this.draw()
      done() // the first drawing also prepares the shader, so it doesn't count
      let best = Infinity
      for (let i = 0; i < 2; i++) {
        const start = performance.now()
        this.draw()
        done()
        best = Math.min(best, performance.now() - start)
      }
      if (best > 6 || w >= 2048) return (this.cost = best / (w * h * 4))
    }
  }
  show(view: View) {
    this.view = view
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      this.draw()
    })
  }
  draw() {
    const { gl, view: v } = this
    if (!v || gl.isContextLost()) return
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.uniform2f(this.u('uRes'), this.canvas.width, this.canvas.height)
    gl.uniform3f(this.u('uCam'), ...v.cam)
    gl.uniform2f(this.u('uLens'), LENS.half, LENS.shift)
    gl.uniform1f(this.u('uDay'), v.day)
    gl.uniform1i(this.u('uSamples'), this.samples)
    // The shader has room for every door there could be, so the rest are filled in and never looked at.
    const all = <T>(list: T[], empty: T) => [...list, ...Array<T>(MAX_ROOMS).fill(empty)].slice(0, MAX_ROOMS)
    const dark: Light = { top: [0, 0, 0], low: [0, 0, 0] }
    gl.uniform1i(this.u('uCount'), v.doors.length)
    gl.uniform1fv(this.u('uDoorX'), all(v.doors, 0))
    gl.uniform1fv(this.u('uAngle'), all(v.angle, 0))
    gl.uniform1fv(this.u('uGlow'), all(v.glow, 0))
    gl.uniform3fv(
      this.u('uTop'),
      all(v.lights, dark).flatMap((l) => l.top),
    )
    gl.uniform3fv(
      this.u('uLow'),
      all(v.lights, dark).flatMap((l) => l.low),
    )
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  /** Gives back the graphics memory while nobody is in the hallway. `resize` takes it again. */
  rest() {
    this.canvas.width = this.canvas.height = 1
  }
  dispose() {
    cancelAnimationFrame(this.frame)
  }
}
