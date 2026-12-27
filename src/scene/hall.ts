import { DOOR, FRAGMENT, ROOM_COUNT, VERTEX } from './shader'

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
}
/** Where the doors stand, in metres. */
export const DOOR_X = [-1.42, 1.42]
export const LENS = { half: 0.352, shift: 0.036 }
export const HOME: Vec3 = [0, 1.45, 6.3]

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
export function doorBox(i: number, view: Pick<View, 'cam'>, width: number, height: number) {
  const a = project(DOOR_X[i] - DOOR.width / 2, DOOR.height, view, width, height),
    b = project(DOOR_X[i] + DOOR.width / 2, 0, view, width, height)
  return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y, scale: a.scale }
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
/** "#rrggbb" to light, a little stronger than the colour itself so that it glows. */
export const light = (hex: string, power = 1): Vec3 =>
  [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255) * power) as Vec3

/** Draws only when something changed, so an open hallway that nobody touches costs nothing. */
export class Hall {
  private gl: WebGL2RenderingContext
  private program: WebGLProgram
  private at = new Map<string, WebGLUniformLocation | null>()
  private frame = 0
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
    const ratio = Math.min(devicePixelRatio, 2),
      { clientWidth: w, clientHeight: h } = this.canvas
    const [pw, ph] = [Math.round(w * ratio), Math.round(h * ratio)]
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw
      this.canvas.height = ph
      this.draw()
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
    gl.uniform1i(this.u('uSamples'), 4)
    gl.uniform1fv(this.u('uDoorX'), DOOR_X.slice(0, ROOM_COUNT))
    gl.uniform1fv(this.u('uAngle'), v.angle)
    gl.uniform1fv(this.u('uGlow'), v.glow)
    gl.uniform3fv(
      this.u('uTop'),
      v.lights.flatMap((l) => l.top),
    )
    gl.uniform3fv(
      this.u('uLow'),
      v.lights.flatMap((l) => l.low),
    )
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  dispose() {
    cancelAnimationFrame(this.frame)
  }
}
