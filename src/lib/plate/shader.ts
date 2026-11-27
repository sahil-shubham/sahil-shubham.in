export const VERT = /* glsl */ `#version 300 es
void main() {
  // One oversized triangle covers the viewport.
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Everything is computed per "dot": the canvas backing store is one texel per
 * dot and CSS scales it up with image-rendering: pixelated.
 *
 * Pipeline per dot: procedural landscape colour -> linear light -> ordered
 * dither, independently per channel, onto the 8 RGB primaries. Glyph cells
 * (6x9 dots) can switch to an ASCII rendering of the same landscape: during
 * the intro, under the pointer lens, and while one plate dissolves into the next.
 */
export const FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

out vec4 outColor;

struct Scene {
  vec3 skyTop;
  vec3 skyMid;
  vec3 skyLow;
  vec3 sunColor;
  vec3 sun;        // x, y, radius
  vec3 ridgeNear;
  vec3 ridgeFar;
  vec3 rim;
  vec4 ridge;      // count, base, spread, amp
  vec4 shape;      // freq, ridged, mesa, seed
  vec3 seaColor;
  vec2 sea;        // level (>= 1 means none), shimmer
  vec4 air;        // clouds, wind, stars, embers
};

uniform Scene uA;
uniform Scene uB;
uniform vec2 uRes;       // canvas size in dots
uniform vec4 uFrame;     // frame box in dots: x, y, w, h (y down)
uniform int uFraming;    // 0 arch, 1 round, 2 full
uniform float uTime;
uniform float uIntro;    // 0 -> 1
uniform float uMix;      // 0 = A, 1 = B
uniform vec2 uPointer;   // dots, y down
uniform float uLens;     // radius in dots

const ivec2 CELL = ivec2(6, 9);

// 5x7 glyphs, one row per int, MSB on the left: " .:-=+*#%@"
const int GLYPHS[70] = int[70](
  0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 4, 0,
  0, 0, 4, 0, 0, 4, 0,
  0, 0, 0, 14, 0, 0, 0,
  0, 0, 14, 0, 14, 0, 0,
  0, 4, 4, 31, 4, 4, 0,
  0, 4, 21, 14, 21, 4, 0,
  10, 10, 31, 10, 31, 10, 10,
  24, 25, 2, 4, 8, 19, 3,
  14, 17, 23, 21, 23, 16, 14
);

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

float hash(ivec2 p, int salt) {
  uint h = pcg(uint(p.x) + pcg(uint(p.y) + pcg(uint(salt))));
  return float(h & 0xffffffu) / 16777216.0;
}

float hash1(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

float noise1(float x) {
  float i = floor(x);
  float f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  return mix(hash1(i), hash1(i + 1.0), u) * 2.0 - 1.0;
}

float fbm1(float x) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * noise1(x);
    x = x * 2.03 + 17.17;
    a *= 0.5;
  }
  return s;
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash1(i.x + i.y * 57.0);
  float b = hash1(i.x + 1.0 + i.y * 57.0);
  float c = hash1(i.x + (i.y + 1.0) * 57.0);
  float d = hash1(i.x + 1.0 + (i.y + 1.0) * 57.0);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise2(p);
    p = p * 2.02 + vec2(5.3, 1.7);
    a *= 0.5;
  }
  return s;
}

// 8x8 Bayer threshold in (0, 1).
float bayer(ivec2 p) {
  int x = p.x & 7;
  int y = p.y & 7;
  int xy = x ^ y;
  int v = ((xy & 1) << 5) | ((x & 1) << 4) | ((xy & 2) << 2) | ((x & 2) << 1) | ((xy & 4) >> 1) | ((x & 4) >> 2);
  return (float(v) + 0.5) / 64.0;
}

vec3 landscape(Scene s, vec2 f, float t, ivec2 px) {
  float aspect = uFrame.z / uFrame.w;
  // Where the sky meets the land: the sea, or roughly the top of the farthest ridge.
  float horizon = min(s.sea.x, s.ridge.y - s.ridge.z - s.ridge.w * 0.5);
  float ys = clamp(f.y / max(horizon, 0.05), 0.0, 1.0);

  vec3 col = mix(s.skyTop, s.skyMid, smoothstep(0.0, 0.65, ys));
  col = mix(col, s.skyLow, smoothstep(0.5, 1.0, ys));

  vec2 sd = (f - s.sun.xy) * vec2(aspect, 1.0);
  float r = length(sd);
  float disc = 1.0 - smoothstep(s.sun.z * 0.9, s.sun.z, r);
  float glow = exp(-max(r - s.sun.z, 0.0) * 7.0);
  col = mix(col, s.sunColor, disc);
  col += s.sunColor * glow * 0.28;

  if (s.air.x > 0.0) {
    vec2 cp = vec2(f.x * aspect * 2.4 + t * s.air.y, f.y * 9.0 - t * s.air.y * 0.3);
    float c = fbm2(cp);
    float band = smoothstep(0.02, 0.2, f.y) * (1.0 - smoothstep(horizon * 0.7, horizon * 0.95, f.y));
    float amt = smoothstep(1.0 - s.air.x * 0.55, 1.05 - s.air.x * 0.55, c) * band;
    col = mix(col, mix(s.skyMid, vec3(1.0), 0.5), amt * 0.55);
  }

  if (s.air.z > 0.0) {
    // One dot wide, three rows tall: one row per primary, so stars read white.
    float h = hash(ivec2(px.x, px.y / 3), 11);
    float tw = 0.55 + 0.45 * sin(t * 1.7 + h * 60.0);
    col += step(1.0 - s.air.z * 0.006, h) * tw * (1.0 - ys * ys) * 1.2;
  }

  int n = int(s.ridge.x);
  for (int i = 0; i < 8; i++) {
    if (i >= n) break;
    float k = n > 1 ? float(i) / float(n - 1) : 1.0;
    float base = s.ridge.y - (1.0 - k) * s.ridge.z;
    float x = f.x * aspect * s.shape.x * mix(0.7, 1.5, k) + s.shape.w * 13.7 + float(i) * 31.3 + t * 0.01 * (0.25 + k);
    float h = fbm1(x);
    h = mix(h * 0.5 + 0.5, 1.0 - abs(h), s.shape.y);
    if (s.shape.z > 0.0) h = min(h, s.shape.z) / s.shape.z;
    // Distant ranges stand tall; the nearer layers are foothills.
    float top = base - h * s.ridge.w * mix(1.0, 0.45, k);
    if (f.y > top) {
      // Classic layered range: each layer darker than the one behind it, a thin
      // lit crest, and mist pooling at its foot.
      vec3 rc = mix(s.ridgeFar, s.ridgeNear, k);
      float crest = 1.0 - smoothstep(0.0, 0.012, f.y - top);
      rc = mix(rc, s.rim, crest * mix(0.55, 0.2, k));
      float mist = smoothstep(top, base + 0.04, f.y) * (1.0 - k * 0.8);
      col = mix(rc, s.skyLow, mist * 0.55);
    }
  }

  if (s.sea.x < 1.0 && f.y > s.sea.x) {
    float dy = (f.y - s.sea.x) / max(1.0 - s.sea.x, 0.01);
    vec3 sky = mix(s.skyLow, s.skyMid, clamp(dy * 1.5, 0.0, 1.0));
    vec3 sc = mix(sky * 0.6, s.seaColor, smoothstep(0.0, 0.7, dy));
    float persp = 0.06 + dy;
    float wave = fbm2(vec2(f.x * aspect * 2.5 / persp, f.y * 60.0 / persp + t * 0.35));
    sc *= 0.75 + 0.5 * wave * s.sea.y;
    float gx = abs(f.x - s.sun.x) * aspect;
    float lane = exp(-gx * 7.0 / persp) * step(0.55, noise2(vec2(f.x * aspect * 70.0, f.y * 240.0 - t * 1.4)));
    sc += s.sunColor * lane * 0.7 * s.sea.y * step(s.sun.y, s.sea.x);
    col = sc;
  }

  if (s.air.w > 0.0) {
    vec2 ep = vec2(f.x * aspect * 34.0 + sin(f.y * 9.0 + t) * 0.6, f.y * 34.0 + t * 1.6);
    ivec2 ec = ivec2(floor(ep));
    vec2 eo = fract(ep) - 0.5;
    float e = step(1.0 - s.air.w * 0.05, hash(ec, 7)) * step(length(eo), 0.2);
    col += s.sunColor * e * smoothstep(0.15, 0.95, f.y) * 1.4;
  }

  return clamp(col, 0.0, 1.0);
}

vec3 sceneAt(bool useB, vec2 q, ivec2 px) {
  vec2 f = (q - uFrame.xy) / uFrame.zw;
  return useB ? landscape(uB, f, uTime, px) : landscape(uA, f, uTime, px);
}

float frameDist(vec2 q) {
  if (uFraming == 2) return -1e4;
  vec2 c = uFrame.xy + uFrame.zw * 0.5;
  if (uFraming == 1) return length(q - c) - min(uFrame.z, uFrame.w) * 0.5;
  float r = uFrame.z * 0.5;
  vec2 p = q - vec2(c.x, uFrame.y + r);
  float bottom = q.y - (uFrame.y + uFrame.w);
  if (p.y < 0.0) return max(length(p) - r, bottom);
  return max(abs(p.x) - r, bottom);
}

// Glyph strokes: every dot may light any primary.
vec3 dither(vec3 c, ivec2 p) {
  vec3 th = vec3(bayer(p), bayer(p + ivec2(3, 1)), bayer(p + ivec2(1, 5)));
  return step(th, pow(c, vec3(2.2)));
}

// The field: the same per-channel dither, but each row of dots leans towards
// one primary (R, G, B, R, ...), which gives the scanline texture of rgbstudies.net
// without giving up the shapes underneath.
vec3 fieldDither(vec3 c, ivec2 p) {
  int ch = p.y % 3;
  vec3 lean = vec3(ch == 0, ch == 1, ch == 2) * 0.4 + 0.6;
  vec3 th = vec3(bayer(p), bayer(p + ivec2(3, 1)), bayer(p + ivec2(1, 5)));
  return step(th, pow(c, vec3(1.9)) * lean);
}

void main() {
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  ivec2 px = ivec2(floor(q));

  float fd = frameDist(q + 0.5);
  float edge = clamp(-fd / 8.0, 0.0, 1.0);
  if (edge <= bayer(px + ivec2(2, 6))) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  ivec2 cell = px / CELL;
  ivec2 local = px - cell * CELL;
  vec2 center = (vec2(cell) + 0.5) * vec2(CELL);
  float hc = hash(cell, 3);
  float row = center.y / uRes.y;

  // Intro: rows print top to bottom as glyphs, then dissolve into dither.
  if (uIntro < 1.0 && row > uIntro * 2.6 - 0.15 * hc) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  bool glyph = uIntro < 0.55 + hc * 0.45;

  bool useB = uMix > 0.0 && uMix > hash(cell, 5);
  if (uMix > 0.0 && uMix < 1.0 && abs(uMix - hash(cell, 5)) < 0.12) glyph = true;

  if (uLens > 0.0) {
    float d = distance(center, uPointer);
    if (d < uLens * (0.8 + 0.35 * hc)) glyph = true;
  }

  vec3 rgb;
  if (glyph) {
    vec3 c = sceneAt(useB, center, cell * CELL);
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    int g = int(clamp(pow(lum, 0.8) * 1.15, 0.0, 0.999) * 10.0);
    if (uIntro < 1.0 && uIntro < row * 0.4 + 0.3 + hc * 0.1) {
      g = int(hash(cell, int(uTime * 18.0)) * 10.0);
    }
    int gy = local.y - 1;
    int gx = local.x;
    bool on = gx < 5 && gy >= 0 && gy < 7 && ((GLYPHS[g * 7 + gy] >> (4 - gx)) & 1) == 1;
    // Glyph strokes carry the hue at full strength; density carries the brightness.
    vec3 hue = c / max(max(max(c.r, c.g), c.b), 0.12);
    rgb = on ? dither(hue, px) : vec3(0.0);
  } else {
    rgb = fieldDither(sceneAt(useB, q, px), px);
  }

  outColor = vec4(rgb, 1.0);
}`;
