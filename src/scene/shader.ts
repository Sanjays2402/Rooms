/**
 * A hallway lit only by the rooms behind its doors. Light is worked out, not painted: every point on the floor adds up
 * what it can see of each bright doorway past the door leaf, so shadows sweep and soften by themselves as doors move.
 * Units are metres. The wall is at z = 0, the floor at y = 0, and rooms are behind the wall.
 */
export const MAX_ROOMS = 4
export const DOOR = { width: 1.12, height: 2.34, wall: 0.24 }

export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

export const FRAGMENT = `#version 300 es
precision highp float;
#define N ${MAX_ROOMS}
#define SLICES 18
uniform vec2 uRes;
uniform vec3 uCam;
uniform vec2 uLens;          // half height of the view at one metre, and how far it is shifted down
uniform float uDay;          // 0 at night, 1 by day
uniform float uDoorX[N];
uniform float uAngle[N];     // 0 is shut
uniform float uGlow[N];
uniform vec3 uTop[N];
uniform vec3 uLow[N];
uniform int uSamples;
uniform int uCount;
out vec4 color;

const float W = ${DOOR.width.toFixed(3)};
const float H = ${DOOR.height.toFixed(3)};
const float WALL = ${DOOR.wall.toFixed(3)};
const float LEAF = -0.03;    // how deep in the wall the doors hang
const float PI = 3.14159265;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// Doors hang on their outer side, so the pair opens like a gesture.
float side(int i) { return uDoorX[i] < 0.0 ? -1.0 : 1.0; }
vec2 hinge(int i) { return vec2(uDoorX[i] + side(i) * W * 0.5, LEAF); }
vec2 swing(int i) { return vec2(-side(i) * cos(uAngle[i]), -sin(uAngle[i])) * (W - 0.008); }

// Where a ray seen from above meets a door leaf: distance along the ray, and position along the leaf. x < 0 is a miss.
vec2 meetLeaf(int i, vec2 o, vec2 d, float grow) {
  vec2 h = hinge(i) - swing(i) * grow, s = swing(i) * (1.0 + 2.0 * grow), r = h - o;
  float k = d.x * s.y - d.y * s.x;
  if (abs(k) < 1e-6) return vec2(-1.0);
  float t = (r.x * s.y - r.y * s.x) / k, u = (r.x * d.y - r.y * d.x) / k;
  return u >= 0.0 && u <= 1.0 ? vec2(t, u) : vec2(-1.0);
}

// A room is a soft field of colour. Its corners are only hinted at, so it has no visible depth.
vec3 room(int i, vec3 p, vec3 d) {
  float x0 = uDoorX[i];
  float tb = (-4.2 - p.z) / min(d.z, -1e-4);
  float tx = d.x > 0.0 ? (x0 + 2.5 - p.x) / max(d.x, 1e-4) : (x0 - 2.5 - p.x) / min(d.x, -1e-4);
  float ty = d.y > 0.0 ? (3.3 - p.y) / max(d.y, 1e-4) : -p.y / min(d.y, -1e-4);
  float t = min(tb, min(tx, ty));
  vec3 q = p + d * max(t, 0.0);
  float up = smoothstep(0.0, 1.0, clamp(q.y / 3.1, 0.0, 1.0));
  vec3 c = mix(uLow[i], uTop[i], up);
  float edge = ty < min(tb, tx) ? (d.y < 0.0 ? 0.955 : 0.985) : tx < tb ? 0.975 : 1.0;
  float deep = 1.0 - 0.10 * smoothstep(0.8, 2.6, length(vec2(q.x - x0, (q.y - 1.6) * 0.9)));
  return c * edge * deep * uGlow[i];
}

// What a point in front of the wall receives from one doorway. up is the way the surface faces.
vec3 fromDoor(int i, vec3 p, float jitter) {
  if (p.z < 0.004) return vec3(0.0);
  float lit = 0.0;
  for (int j = 0; j < SLICES; j++) {
    float ax = uDoorX[i] + W * ((float(j) + jitter) / float(SLICES) - 0.5);
    vec2 o = vec2(p.x, p.z), d = vec2(ax - p.x, LEAF - p.z);
    vec2 m = meetLeaf(i, o, d, 0.02);
    // Only the thickness of a door is left to see when it stands edge on.
    float open = m.x > 0.0 && m.x < 60.0 ? 0.0 : 1.0;
    float D = dot(d, d);
    lit += open * p.z * 0.5 * (1.0 / D - 1.0 / (D + H * H));
  }
  vec3 c = mix(uLow[i], uTop[i], 0.24) * uGlow[i];
  vec3 sum = c * lit * W / float(SLICES) / PI * 5.2;
  // Light that slips under a shut door.
  float shut = 1.0 - smoothstep(0.0, 0.25, uAngle[i]);
  float across = smoothstep(W * 0.5 + 0.05 + p.z * 0.5, W * 0.5 - 0.10 - p.z * 0.2, abs(p.x - uDoorX[i]));
  sum += uLow[i] * uGlow[i] * shut * across * (0.62 * exp(-p.z * 22.0) + 0.10 * exp(-p.z * 4.5));
  return sum;
}

vec3 ambient(vec3 n) {
  vec3 night = vec3(0.0105, 0.0115, 0.0145);
  vec3 day = n.y > 0.5 ? vec3(0.92, 0.895, 0.85) : vec3(1.22, 1.185, 1.12);
  return mix(night, day, uDay);
}

vec3 trace(vec2 px, float jitter) {
  vec2 uv = (px - 0.5 * uRes) / (0.5 * uRes.y);
  vec3 o = uCam, d = normalize(vec3(uv.x * uLens.x, uv.y * uLens.x - uLens.y, -1.0));

  // Already through a doorway: nothing left but light.
  if (o.z <= LEAF) {
    int i = 0;
    for (int k = 1; k < uCount; k++) if (abs(o.x - uDoorX[k]) < abs(o.x - uDoorX[i])) i = k;
    return room(i, o, d);
  }

  float tw = -o.z / d.z, tf = d.y < 0.0 ? -o.y / d.y : 1e9;
  if (o.z > 0.0 && tf < tw) {
    vec3 p = o + d * tf;
    float grain = 0.93 + 0.07 * noise(p.xz * 3.1) + 0.035 * noise(p.xz * 23.0);
    vec3 albedo = mix(vec3(0.40, 0.405, 0.42), vec3(0.60, 0.585, 0.56), uDay) * grain;
    vec3 sum = ambient(vec3(0, 1, 0)) * (0.55 + 0.45 * smoothstep(0.0, 1.6, p.z));
    for (int i = 0; i < uCount; i++) sum += fromDoor(i, p, jitter);
    vec3 c = albedo * sum;
    // Honed stone: a doorway stands in it as a long, soft reflection.
    vec3 r = vec3(d.x, -d.y, d.z);
    float t = -p.z / r.z;
    vec3 q = p + r * t;
    float blur = 0.02 + 0.20 * min(p.z, 2.5), shine = 0.055 + 0.62 * pow(1.0 - max(r.y, 0.0), 6.0);
    for (int i = 0; i < uCount; i++) {
      float seen = 0.0;
      for (int j = 0; j < 9; j++) {
        float x = q.x + blur * 2.2 * ((float(j) + jitter) / 9.0 - 0.5);
        if (abs(x - uDoorX[i]) > W * 0.5) continue;
        vec2 m = meetLeaf(i, vec2(p.x, p.z), vec2(x - p.x, LEAF - p.z), 0.02);
        if (m.x < 0.0) seen += 1.0 / 9.0;
      }
      if (seen == 0.0) continue;
      float inY = smoothstep(H + blur * 2.0, H - blur * 2.0, q.y);
      vec3 from = vec3(clamp(q.x, uDoorX[i] - W * 0.5, uDoorX[i] + W * 0.5), min(q.y, H), LEAF);
      c += room(i, from, r) * seen * inY * shine * exp(-p.z * 0.28);
    }
    return c;
  }

  vec3 w = o + d * max(tw, 0.0);
  for (int i = 0; i < uCount; i++) {
    float dx = w.x - uDoorX[i];
    if (abs(dx) > W * 0.5 || w.y > H) continue;
    // Into the opening. The nearest of: the leaf, the cut edge of the wall, or the room.
    vec2 m = meetLeaf(i, o.xz, d.xz, 0.0);
    float tl = m.x > 0.0 ? m.x : 1e9;
    float yl = o.y + d.y * tl;
    if (yl < 0.009 || yl > H - 0.006) tl = 1e9;
    float tj = d.x > 0.0 ? (uDoorX[i] + W * 0.5 - o.x) / d.x : (uDoorX[i] - W * 0.5 - o.x) / min(d.x, -1e-5);
    float tt = d.y > 0.0 ? (H - o.y) / d.y : 1e9;
    float te = min(tj, tt);
    float ze = o.z + d.z * te;
    float ajar = smoothstep(0.0, 0.5, uAngle[i]);
    vec3 mid = mix(uLow[i], uTop[i], clamp(w.y / H, 0.0, 1.0)) * uGlow[i];
    if (te < tl && ze > -WALL) {
      float depth = -ze / WALL;
      vec3 lit = mid * mix(0.05, 0.62, smoothstep(0.0, 1.0, depth)) * ajar;
      return ambient(vec3(0, 0, 1)) * 0.55 + lit;
    }
    if (tl < 1e8) {
      vec3 p = o + d * tl;
      float free = m.y, dim = mix(0.92, 1.13, uDay);
      vec3 c = vec3(0.80, 0.79, 0.77) * ambient(vec3(0, 0, 1)) * dim * mix(1.0, mix(0.55, 0.62, uDay), ajar);
      // The other doorways light it, and its own light wraps the free edge and the crack at the foot.
      for (int k = 0; k < uCount; k++) if (k != i) c += mix(uLow[k], uTop[k], 0.5) * uGlow[k] * 0.018 * smoothstep(0.1, 1.2, uAngle[k]);
      c += mid * ajar * 0.55 * exp(-(1.0 - free) * W * 60.0);
      c += mid * ajar * 0.035 * exp(-(1.0 - free) * 3.0);
      c += uLow[i] * uGlow[i] * 0.10 * exp(-p.y * 26.0);
      return c;
    }
    return room(i, o + d * ((LEAF - o.z) / d.z), d);
  }

  // The wall. Colour climbs it from the light on the floor.
  vec3 c = ambient(vec3(0, 0, 1));
  c *= mix(mix(0.72, 1.18, smoothstep(0.0, 3.6, w.y)), mix(0.80, 1.22, smoothstep(0.0, 3.9, w.y + (w.x + 2.0) * -0.16)), uDay);
  for (int i = 0; i < uCount; i++) {
    vec2 e = max(abs(vec2(w.x - uDoorX[i], w.y - H * 0.5)) - vec2(W, H) * 0.5, 0.0);
    float open = smoothstep(0.0, 1.35, uAngle[i]);
    vec3 mid = mix(uLow[i], uTop[i], 0.4) * uGlow[i];
    c += mid * open * (0.030 * exp(-length(e) * 1.1) + 0.045 * exp(-w.y * 1.5 - abs(w.x - uDoorX[i]) * 0.55));
    c += uLow[i] * uGlow[i] * (1.0 - open) * 0.012 * exp(-w.y * 9.0 - max(abs(w.x - uDoorX[i]) - W * 0.5, 0.0) * 5.0);
  }
  c *= 0.965 + 0.05 * noise(w.xy * vec2(1.7, 1.2)) + 0.018 * noise(w.xy * 34.0);
  c *= mix(0.35, 1.0, smoothstep(0.0, 0.035, w.y)); // the shadow line where wall meets floor
  return c;
}

// Keeps strong colour strong: it brightens towards white slowly, the way a lit room does.
vec3 develop(vec3 c) {
  float l = max(c.r, max(c.g, c.b));
  float m = 1.0 - exp(-l * 1.25);
  vec3 k = l > 0.0 ? c / l : c;
  k = mix(k, vec3(1.0), 0.16 * smoothstep(0.8, 3.0, l));
  c = k * m;
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec3 sum = vec3(0.0);
  for (int s = 0; s < uSamples; s++) {
    vec2 off = uSamples == 1 ? vec2(0.0) : vec2(float(s & 1), float(s >> 1)) * 0.5 - 0.25;
    sum += min(trace(gl_FragCoord.xy + off, (fract(hash(gl_FragCoord.xy + 7.0) + float(s) * 0.618) + float(s)) / float(uSamples)), vec3(6.0));
  }
  vec3 c = develop(sum / float(uSamples));
  // Enough grain to keep the gradients from banding.
  c += (hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 91.7) - 1.0) / 170.0;
  color = vec4(c, 1.0);
}`
