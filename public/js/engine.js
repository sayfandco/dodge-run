// Dodge Run renderer: physically-inspired lighting, procedural materials,
// sky with sun + skyline, glow sprites, ACES tone mapping. No dependencies.

// ---------- math (column-major 4x4) ----------
export const mat4 = {
  create: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  perspective(out, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1; out[14] = 2 * far * near * nf;
    return out;
  },
  lookAt(out, e, c, up) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2];
    let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * e[0] + xy * e[1] + xz * e[2]);
    out[13] = -(yx * e[0] + yy * e[1] + yz * e[2]);
    out[14] = -(zx * e[0] + zy * e[1] + zz * e[2]);
    out[15] = 1;
    return out;
  },
  multiply(out, a, b) {
    const r = TMP;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      r[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3];
    }
    out.set(r);
    return out;
  },
  // out = T * Ry * Rx * Rz * S
  compose(out, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const cx = Math.cos(rx), sxr = Math.sin(rx), cy = Math.cos(ry), syr = Math.sin(ry), cz = Math.cos(rz), szr = Math.sin(rz);
    const m00 = cy * cz + syr * sxr * szr, m01 = -cy * szr + syr * sxr * cz, m02 = syr * cx;
    const m10 = cx * szr, m11 = cx * cz, m12 = -sxr;
    const m20 = -syr * cz + cy * sxr * szr, m21 = syr * szr + cy * sxr * cz, m22 = cy * cx;
    out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
    out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
    out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
    out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
    return out;
  },
  invert(out, m) {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return out;
    det = 1 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  },
};
const TMP = new Float32Array(16);

function normalMatrix(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a10 = m[4], a11 = m[5], a12 = m[6], a20 = m[8], a21 = m[9], a22 = m[10];
  const b01 = a22 * a11 - a12 * a21, b11 = -a22 * a10 + a12 * a20, b21 = a21 * a10 - a11 * a20;
  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (!det) det = 1e-6;
  det = 1 / det;
  out[0] = b01 * det; out[3] = (-a22 * a01 + a02 * a21) * det; out[6] = (a12 * a01 - a02 * a11) * det;
  out[1] = b11 * det; out[4] = (a22 * a00 - a02 * a20) * det; out[7] = (-a12 * a00 + a02 * a10) * det;
  out[2] = b21 * det; out[5] = (-a21 * a00 + a01 * a20) * det; out[8] = (a11 * a00 - a01 * a10) * det;
  return out;
}

export function hex(c) {
  const n = parseInt(c.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---------- geometry ----------
function pushTri(p, n, a, b, c, na, nb, nc) {
  p.push(...a, ...b, ...c);
  n.push(...na, ...(nb || na), ...(nc || na));
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function flatTri(p, n, a, b, c) { pushTri(p, n, a, b, c, norm(cross(sub(b, a), sub(c, a)))); }

// Surface of revolution around Y from a profile of [radius, y] points (bottom to top).
function lathe(profile, seg = 16) {
  const p = [], n = [];
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
    // profile normal (pointing outwards)
    const pn = (k) => {
      const a = profile[Math.max(0, k - 1)], b = profile[Math.min(profile.length - 1, k + 1)];
      const dr = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l];
    };
    const n0 = pn(i), n1 = pn(i + 1);
    for (let j = 0; j < seg; j++) {
      const a0 = (j / seg) * Math.PI * 2, a1 = ((j + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const v00 = [r0 * c0, y0, r0 * s0], v01 = [r0 * c1, y0, r0 * s1], v10 = [r1 * c0, y1, r1 * s0], v11 = [r1 * c1, y1, r1 * s1];
      const N00 = [n0[0] * c0, n0[1], n0[0] * s0], N01 = [n0[0] * c1, n0[1], n0[0] * s1];
      const N10 = [n1[0] * c0, n1[1], n1[0] * s0], N11 = [n1[0] * c1, n1[1], n1[0] * s1];
      pushTri(p, n, v00, v10, v11, N00, N10, N11);
      pushTri(p, n, v00, v11, v01, N00, N11, N01);
    }
  }
  return { p, n };
}

export const geometry = {
  box() {
    const p = [], n = [];
    const faces = [
      [[1, 0, 0], [[.5, -.5, -.5], [.5, .5, -.5], [.5, .5, .5], [.5, -.5, .5]]],
      [[-1, 0, 0], [[-.5, -.5, .5], [-.5, .5, .5], [-.5, .5, -.5], [-.5, -.5, -.5]]],
      [[0, 1, 0], [[-.5, .5, -.5], [-.5, .5, .5], [.5, .5, .5], [.5, .5, -.5]]],
      [[0, -1, 0], [[-.5, -.5, .5], [-.5, -.5, -.5], [.5, -.5, -.5], [.5, -.5, .5]]],
      [[0, 0, 1], [[.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5], [-.5, -.5, .5]]],
      [[0, 0, -1], [[-.5, -.5, -.5], [-.5, .5, -.5], [.5, .5, -.5], [.5, -.5, -.5]]],
    ];
    for (const [nn, v] of faces) { pushTri(p, n, v[0], v[1], v[2], nn); pushTri(p, n, v[0], v[2], v[3], nn); }
    return { p, n };
  },
  // Box with bevelled (chamfered) edges: catches light on edges, looks far less "blocky".
  rbox() {
    const p = [], n = [];
    const e = 0.42, h = 0.5;
    // Emit a quad, flipping the winding if needed so it faces away from the centre.
    const quad = (a, b, c, d) => {
      const nn = norm(cross(sub(b, a), sub(c, a)));
      const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
      if (nn[0] * mid[0] + nn[1] * mid[1] + nn[2] * mid[2] > 0) { flatTri(p, n, a, b, c); flatTri(p, n, a, c, d); }
      else { flatTri(p, n, a, c, b); flatTri(p, n, a, d, c); }
    };
    // 6 inset faces, 12 edge chamfers, 8 corner triangles
    const faces = [
      [[1, 0, 0], (u, v) => [h, u, v]], [[-1, 0, 0], (u, v) => [-h, u, -v]],
      [[0, 1, 0], (u, v) => [v, h, u]], [[0, -1, 0], (u, v) => [-v, -h, u]],
      [[0, 0, 1], (u, v) => [-v, u, h]], [[0, 0, -1], (u, v) => [v, u, -h]],
    ];
    for (const [, f] of faces) quad(f(-e, -e), f(e, -e), f(e, e), f(-e, e));
    // edges along each axis
    for (const sx of [1, -1]) for (const sy of [1, -1]) {
      quad([sx * h, sy * e, -e], [sx * h, sy * e, e], [sx * e, sy * h, e], [sx * e, sy * h, -e]); // along z
      quad([sx * h, -e, sy * e], [sx * h, e, sy * e], [sx * e, e, sy * h], [sx * e, -e, sy * h]); // along y
      quad([-e, sx * h, sy * e], [e, sx * h, sy * e], [e, sx * e, sy * h], [-e, sx * e, sy * h]); // along x
    }
    for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
      const a = [sx * h, sy * e, sz * e], b = [sx * e, sy * h, sz * e], c = [sx * e, sy * e, sz * h];
      const nn = norm(cross(sub(b, a), sub(c, a)));
      nn[0] * sx + nn[1] * sy + nn[2] * sz > 0 ? flatTri(p, n, a, b, c) : flatTri(p, n, a, c, b);
    }
    return { p, n };
  },
  cylinder(seg = 20) {
    const p = [], n = [];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const x0 = Math.cos(a0) * .5, z0 = Math.sin(a0) * .5, x1 = Math.cos(a1) * .5, z1 = Math.sin(a1) * .5;
      const n0 = [Math.cos(a0), 0, Math.sin(a0)], n1 = [Math.cos(a1), 0, Math.sin(a1)];
      pushTri(p, n, [x0, -.5, z0], [x0, .5, z0], [x1, .5, z1], n0, n0, n1);
      pushTri(p, n, [x0, -.5, z0], [x1, .5, z1], [x1, -.5, z1], n0, n1, n1);
      pushTri(p, n, [0, .5, 0], [x1, .5, z1], [x0, .5, z0], [0, 1, 0]);
      pushTri(p, n, [0, -.5, 0], [x0, -.5, z0], [x1, -.5, z1], [0, -1, 0]);
    }
    return { p, n };
  },
  // Coin: a disc with a raised rim, axis along Y.
  coin() {
    const prof = [[0, -0.5], [0.36, -0.5], [0.4, -0.42], [0.5, -0.32], [0.5, 0.32], [0.4, 0.42], [0.36, 0.5], [0, 0.5]];
    return lathe(prof, 22);
  },
  octahedron() {
    const p = [], n = [];
    const v = [[1, 0, 0], [-1, 0, 0], [0, 1.4, 0], [0, -1.4, 0], [0, 0, 1], [0, 0, -1]].map((a) => a.map((x) => x * .5));
    const f = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];
    for (const [a, b, c] of f) flatTri(p, n, v[a], v[b], v[c]);
    return { p, n };
  },
  // Faceted gem: crown + pavilion.
  gem() {
    const p = [], n = [];
    const k = 8, top = [0, 0.32, 0], bot = [0, -0.62, 0];
    const ring = (r, y, off) => Array.from({ length: k }, (_, i) => { const a = ((i + off) / k) * Math.PI * 2; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
    const t = ring(0.3, 0.32, 0.5), g = ring(0.5, 0.1, 0);
    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      flatTri(p, n, top, t[j], t[i]);
      flatTri(p, n, t[i], t[j], g[j]); flatTri(p, n, t[i], g[j], g[i]);
      flatTri(p, n, g[i], g[j], bot);
    }
    return { p, n };
  },
  sphere(lat = 12, lon = 18) {
    const p = [], n = [];
    const pt = (i, j) => {
      const th = (i / lat) * Math.PI, ph = (j / lon) * Math.PI * 2;
      return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    };
    const s = (q) => q.map((x) => x * .5);
    for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      pushTri(p, n, s(a), s(c), s(b), a, c, b);
      pushTri(p, n, s(a), s(d), s(c), a, d, c);
    }
    return { p, n };
  },
  // Capsule along Y, radius 0.5, height 1 (rounded limbs/torso).
  capsule() {
    const prof = [];
    const r = 0.5, half = 0.0; // pure sphere-ended, scaled per part
    for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2); prof.push([Math.cos(a) * r, -0.25 + Math.sin(a) * 0.25 - half]); }
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); prof.push([Math.cos(a) * r, 0.25 + Math.sin(a) * 0.25 + half]); }
    prof[0][0] = 0; prof[prof.length - 1][0] = 0;
    return lathe(prof, 14);
  },
  // Wedge ramp: rises from z=-0.5 (height 0) to z=+0.5 (height 1), x in [-0.5,0.5], y in [0,1].
  ramp() {
    const p = [], n = [];
    const A = [-.5, 0, -.5], B = [.5, 0, -.5], C = [.5, 0, .5], D = [-.5, 0, .5], E = [.5, 1, .5], F = [-.5, 1, .5];
    flatTri(p, n, A, F, E); flatTri(p, n, A, E, B); // slope
    flatTri(p, n, D, C, E); flatTri(p, n, D, E, F); // back
    flatTri(p, n, B, E, C); // side +x
    flatTri(p, n, A, D, F); // side -x
    flatTri(p, n, A, B, C); flatTri(p, n, A, C, D); // bottom
    return { p, n };
  },
  // Unit quad in the XY plane facing -Z (towards the camera), for textured panels.
  quad() {
    const p = [], n = [];
    const nn = [0, 0, -1];
    pushTri(p, n, [-.5, -.5, 0], [-.5, .5, 0], [.5, .5, 0], nn);
    pushTri(p, n, [-.5, -.5, 0], [.5, .5, 0], [.5, -.5, 0], nn);
    return { p, n };
  },
};

// ---------- shaders ----------
const PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const VS = `
attribute vec3 aPos; attribute vec3 aNor;
uniform mat4 uVP; uniform mat4 uM; uniform mat3 uN;
varying vec3 vN; varying vec3 vW; varying vec3 vL;
void main(){
  vec4 w = uM * vec4(aPos, 1.0);
  vN = uN * aNor; vW = w.xyz; vL = aPos;
  gl_Position = uVP * w;
}`;

const FS = PRECISION + `
uniform vec3 uColor; uniform vec3 uEm; uniform vec3 uLight; uniform vec3 uLightCol;
uniform vec3 uSky; uniform vec3 uGround; uniform vec3 uFog; uniform vec3 uCam;
uniform float uFogDen; uniform float uAlpha; uniform float uSpec; uniform float uMat; uniform float uSeed; uniform float uRim;
uniform float uTime;
uniform sampler2D uTex;
varying vec3 vN; varying vec3 vW; varying vec3 vL;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
}
vec3 lin(vec3 c){ return c*c*(c*0.305306+0.682171)+c*0.012522; } // sRGB -> linear (approx)

void main(){
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 P = vec3(vW.x, vW.y, mod(vW.z, 640.0));
  vec3 base = lin(uColor);
  vec3 em = lin(uEm) * 2.2;
  float spec = uSpec;
  float m = uMat;
  float ao = 1.0;

  if (m > 0.5 && m < 1.5) {               // 1: asphalt
    float nz = noise(P.xz*2.5)*0.45 + noise(P.xz*9.0)*0.35 + noise(P.xz*0.4)*0.5;
    base *= 0.7 + 0.45*nz;
    float wet = smoothstep(0.55, 0.8, noise(P.xz*0.25 + 7.0));
    spec = 0.15 + 0.6*wet;
    base *= 1.0 - 0.25*wet;
    if (n.y > 0.5) {
      float ax = abs(P.x);
      // tram sleepers + rails in each lane
      for (int i = 0; i < 3; i++) {
        float lx = P.x - (float(i) - 1.0) * 2.4;
        if (abs(lx) < 1.0 && fract(P.z * 0.8) < 0.2) { base = vec3(0.07, 0.065, 0.06); spec = 0.05; }
        float rd = abs(abs(lx) - 0.72);
        if (rd < 0.06) { base = vec3(0.45, 0.47, 0.5); spec = 1.6 * (1.0 - rd / 0.06); }
      }
      // dashed lane dividers + gold edge lines
      if (abs(ax - 1.2) < 0.07 && fract(P.z / 6.0) < 0.5) { base = vec3(0.8); spec = 0.3; }
      if (abs(ax - 3.55) < 0.09) { base = vec3(0.58, 0.39, 0.12); spec = 0.4; em += vec3(0.05, 0.035, 0.01); }
    }
  } else if (m > 1.5 && m < 2.5) {        // 2: building facade with windows
    vec2 uv = abs(n.x) > 0.5 ? P.zy : P.xy;
    vec2 g = uv * vec2(0.55, 0.38);
    vec2 cell = floor(g), f = fract(g);
    float win = step(0.16, f.x) * step(f.x, 0.84) * step(0.22, f.y) * step(f.y, 0.82);
    if (abs(n.y) > 0.5 || vW.y < 2.2) win = 0.0;
    float h = hash(cell + uSeed * 13.7);
    vec3 glass = vec3(0.012, 0.018, 0.03) + base * 0.05;
    base = mix(base * (0.85 + 0.3*noise(uv*0.7 + uSeed)), glass, win);
    spec = mix(0.08, 1.0, win);
    float lit = step(0.52, h);
    vec3 warm = mix(vec3(1.0, 0.68, 0.34), vec3(0.75, 0.85, 1.0), step(0.9, hash(cell + 4.0)));
    em += win * lit * warm * (0.5 + 0.9*hash(cell + 2.3));
    // shop-level band
    if (vW.y < 2.2 && abs(n.y) < 0.5) { base *= 0.55; em += vec3(0.9,0.6,0.3) * 0.25 * step(0.5, fract(uv.x*0.15)); }
  } else if (m > 2.5 && m < 3.5) {        // 3: paving tiles
    vec2 g = fract(P.xz * 0.9);
    float line = max(step(g.x, 0.05), step(g.y, 0.05));
    base *= (1.0 - 0.35*line) * (0.88 + 0.24*noise(P.xz*3.0));
    spec = 0.1;
  } else if (m > 3.5 && m < 4.5) {        // 4: texture (billboards)
    vec2 uv = vec2(0.5 - vL.x, 0.5 - vL.y); // local +x is screen-left when facing the camera
    vec3 t = lin(texture2D(uTex, uv).rgb);
    base = t * 0.3; em += t * 1.6;
    spec = 0.4;
  } else if (m > 4.5 && m < 5.5) {        // 5: painted metal panels
    float pl = step(fract(P.z * 0.4), 0.025) + step(fract(P.y * 0.8 + 0.5), 0.02);
    base *= 1.0 - 0.35*min(pl, 1.0);
    spec = 0.7;
  } else if (m > 5.5 && m < 6.5) {        // 6: foliage
    base *= 0.6 + 0.7*noise(P.xy*4.0 + P.z*3.0);
    spec = 0.05;
  } else if (m > 6.5 && m < 7.5) {        // 7: tram glass band (reflective)
    base = vec3(0.01, 0.015, 0.03);
    spec = 1.4;
    em += vec3(0.9, 0.75, 0.5) * 0.25 * step(0.6, hash(floor(vec2(P.z*0.6, uSeed))));
  }

  vec3 L = normalize(uLight);
  vec3 V = normalize(uCam - vW);
  vec3 H = normalize(L + V);
  float ndl = max(dot(n, L), 0.0);
  float sp = pow(max(dot(n, H), 0.0), 64.0) * spec;
  float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 c = base * (amb * ao + ndl * uLightCol) + sp * uLightCol + fres * (uRim * uLightCol * 0.7 + spec * uSky * 0.6) + em;

  float d = length(vW - uCam);
  float fog = 1.0 - exp(-pow(d * uFogDen, 1.6));
  fog *= clamp(1.0 - (vW.y - 10.0) / 140.0, 0.35, 1.0);
  c = mix(c, uFog, clamp(fog, 0.0, 1.0));

  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0/2.2)), uAlpha);
}`;

const SKY_VS = `
attribute vec2 aP; varying vec2 vP;
void main(){ vP = aP; gl_Position = vec4(aP, 0.9999, 1.0); }`;

const SKY_FS = PRECISION + `
uniform mat4 uInv; uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uFog; uniform float uTime;
varying vec2 vP;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec4 w = uInv * vec4(vP, 1.0, 1.0);
  vec3 dir = normalize(w.xyz / w.w - uCam);
  float y = dir.y;
  vec3 zenith = vec3(0.012, 0.022, 0.075);
  vec3 mid = vec3(0.09, 0.07, 0.2);
  vec3 col = mix(uFog, mid, smoothstep(0.0, 0.22, y));
  col = mix(col, zenith, smoothstep(0.18, 0.75, y));
  float s = max(dot(dir, normalize(uSun)), 0.0);
  col += vec3(1.0, 0.62, 0.3) * pow(s, 6.0) * 0.55 + vec3(1.0, 0.45, 0.2) * pow(s, 40.0) * 0.6;
  col += vec3(1.6, 1.1, 0.7) * smoothstep(0.9993, 0.9997, s) * 4.0;
  // stars
  vec2 sp = dir.xz / (y + 0.35) * 180.0;
  float st = step(0.9965, hash(floor(sp))) * smoothstep(0.2, 0.6, y) * (0.6 + 0.4*sin(uTime*3.0 + hash(floor(sp))*20.0));
  col += vec3(st) * 0.9;
  // distant skyline silhouette
  float a = atan(dir.x, dir.z);
  float bh = 0.015 + 0.07 * hash(vec2(floor(a * 55.0), 1.0)) * (0.5 + 0.5*hash(vec2(floor(a*11.0), 3.0)));
  if (y < bh && y > -0.2) {
    vec3 bc = mix(uFog * 0.55, vec3(0.03, 0.03, 0.07), 0.5);
    float win = step(0.93, hash(floor(vec2(a * 900.0, y * 700.0)))) * step(0.004, bh - y);
    col = bc + vec3(1.0, 0.7, 0.35) * win * 0.6;
  }
  col = mix(col, uFog, smoothstep(0.02, -0.08, y));
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0/2.2)), 1.0);
}`;

const GLOW_VS = `
attribute vec2 aP; uniform mat4 uVP; uniform vec3 uC; uniform vec3 uR; uniform vec3 uU; uniform float uS;
varying vec2 vUV; varying float vD; uniform vec3 uCam;
void main(){
  vUV = aP;
  vec3 w = uC + (uR * aP.x + uU * aP.y) * uS;
  vD = length(uC - uCam);
  gl_Position = uVP * vec4(w, 1.0);
}`;

const GLOW_FS = PRECISION + `
uniform vec3 uColor; uniform float uI; uniform float uFogDen;
varying vec2 vUV; varying float vD;
void main(){
  float d = length(vUV) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.2) + 0.35 * pow(max(0.0, 1.0 - d * 3.0), 2.0);
  float fog = exp(-pow(vD * uFogDen, 1.6));
  gl_FragColor = vec4(uColor * a * uI * fog, 1.0);
}`;

// ---------- renderer ----------
const ZERO = new Float32Array([0, 0, 0]);

export class Renderer {
  constructor(canvas) {
    const opts = { antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('WebGL is not available on this device.');
    this.gl = gl;
    this.canvas = canvas;

    this.main = this._program(VS, FS, ['uVP', 'uM', 'uN', 'uColor', 'uEm', 'uLight', 'uLightCol', 'uSky', 'uGround', 'uFog', 'uCam', 'uFogDen', 'uAlpha', 'uSpec', 'uMat', 'uSeed', 'uRim', 'uTime', 'uTex'], ['aPos', 'aNor']);
    this.sky = this._program(SKY_VS, SKY_FS, ['uInv', 'uCam', 'uSun', 'uFog', 'uTime'], ['aP']);
    this.glowP = this._program(GLOW_VS, GLOW_FS, ['uVP', 'uC', 'uR', 'uU', 'uS', 'uCam', 'uColor', 'uI', 'uFogDen'], ['aP']);

    this.tri = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tri);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-.5, -.5, .5, -.5, .5, .5, -.5, -.5, .5, .5, -.5, .5]), gl.STATIC_DRAW);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);

    this.meshes = {};
    for (const [k, fn] of Object.entries(geometry)) this.meshes[k] = this._mesh(fn());
    this.proj = mat4.create(); this.view = mat4.create(); this.vp = mat4.create(); this.inv = mat4.create();
    this.m = mat4.create(); this.nm = new Float32Array(9);
    this.transparent = []; this.glows = [];
    this.maxRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.scale = 1;
    this.draws = 0;
    this.time = 0;
    this.blank = this.texture(null);
  }

  _program(vs, fs, uniforms, attribs) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, a = {};
    for (const n of uniforms) u[n] = gl.getUniformLocation(p, n);
    for (const n of attribs) a[n] = gl.getAttribLocation(p, n);
    return { p, u, a };
  }

  _mesh({ p, n }) {
    const gl = this.gl;
    const pb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p), gl.STATIC_DRAW);
    const nb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(n), gl.STATIC_DRAW);
    return { pb, nb, count: p.length / 3 };
  }

  // Upload a canvas (or a 1x1 white pixel) as a texture.
  texture(source) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  resize() {
    const c = this.canvas;
    const r = this.maxRatio * this.scale;
    const w = Math.max(1, Math.floor(c.clientWidth * r)), h = Math.max(1, Math.floor(c.clientHeight * r));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.gl.viewport(0, 0, c.width, c.height);
    return c.width / c.height;
  }

  begin({ eye, target, fov, env, time }) {
    const gl = this.gl;
    this.time = time || 0;
    const aspect = this.resize();
    const f = aspect < 1 ? fov + (1 - aspect) * 0.45 : fov;
    mat4.perspective(this.proj, f, aspect, 0.1, 260);
    mat4.lookAt(this.view, eye, target, [0, 1, 0]);
    mat4.multiply(this.vp, this.proj, this.view);
    mat4.invert(this.inv, this.vp);
    this.eye = eye;
    this.env = env;
    // camera basis for billboards
    const v = this.view;
    this.right = [v[0], v[4], v[8]];
    this.up = [v[1], v[5], v[9]];

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // sky
    const s = this.sky;
    gl.useProgram(s.p);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tri);
    gl.enableVertexAttribArray(s.a.aP);
    gl.vertexAttribPointer(s.a.aP, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(s.u.uInv, false, this.inv);
    gl.uniform3fv(s.u.uCam, eye);
    gl.uniform3fv(s.u.uSun, env.sun);
    gl.uniform3fv(s.u.uFog, env.fog);
    gl.uniform1f(s.u.uTime, this.time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(s.a.aP);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    // main program
    const m = this.main;
    gl.useProgram(m.p);
    gl.enableVertexAttribArray(m.a.aPos);
    gl.enableVertexAttribArray(m.a.aNor);
    gl.uniformMatrix4fv(m.u.uVP, false, this.vp);
    gl.uniform3fv(m.u.uLight, env.sun);
    gl.uniform3fv(m.u.uLightCol, env.sunColor);
    gl.uniform3fv(m.u.uSky, env.sky);
    gl.uniform3fv(m.u.uGround, env.ground);
    gl.uniform3fv(m.u.uFog, env.fog);
    gl.uniform3fv(m.u.uCam, eye);
    gl.uniform1f(m.u.uFogDen, env.fogDensity);
    gl.uniform1f(m.u.uTime, this.time);
    gl.uniform1i(m.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    this.boundTex = this.blank;
    gl.disable(gl.BLEND);
    this.current = null;
    this.transparent.length = 0;
    this.glows.length = 0;
    this.draws = 0;
  }

  _bind(mesh) {
    if (this.current === mesh) return;
    const gl = this.gl, a = this.main.a;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pb);
    gl.vertexAttribPointer(a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nb);
    gl.vertexAttribPointer(a.aNor, 3, gl.FLOAT, false, 0, 0);
    this.current = mesh;
  }

  // o: { em, mat, spec, seed, rim, alpha, tex }
  drawM(name, model, color, o = DEF) {
    if ((o.alpha ?? 1) < 1) { this.transparent.push([name, new Float32Array(model), color, o]); return; }
    this._draw(name, model, color, o);
  }

  draw(name, x, y, z, sx, sy, sz, color, o = DEF, rx = 0, ry = 0, rz = 0) {
    mat4.compose(this.m, x, y, z, rx, ry, rz, sx, sy, sz);
    this.drawM(name, this.m, color, o);
  }

  _draw(name, model, color, o) {
    const gl = this.gl, u = this.main.u;
    this._bind(this.meshes[name]);
    gl.uniformMatrix4fv(u.uM, false, model);
    gl.uniformMatrix3fv(u.uN, false, normalMatrix(this.nm, model));
    gl.uniform3fv(u.uColor, color);
    gl.uniform3fv(u.uEm, o.em || ZERO);
    gl.uniform1f(u.uAlpha, o.alpha ?? 1);
    gl.uniform1f(u.uSpec, o.spec ?? 0.25);
    gl.uniform1f(u.uMat, o.mat || 0);
    gl.uniform1f(u.uSeed, o.seed || 0);
    gl.uniform1f(u.uRim, o.rim ?? 0.15);
    const tex = o.tex || this.blank;
    if (tex !== this.boundTex) { gl.bindTexture(gl.TEXTURE_2D, tex); this.boundTex = tex; }
    gl.drawArrays(gl.TRIANGLES, 0, this.meshes[name].count);
    this.draws++;
  }

  // Additive glow sprite (light halos, sparkles).
  glow(x, y, z, size, color, intensity = 1) {
    this.glows.push([x, y, z, size, color, intensity]);
  }

  end() {
    const gl = this.gl;
    if (this.transparent.length) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const t of this.transparent) this._draw(...t);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.disableVertexAttribArray(this.main.a.aPos);
    gl.disableVertexAttribArray(this.main.a.aNor);
    if (this.glows.length) {
      const g = this.glowP;
      gl.useProgram(g.p);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(g.a.aP);
      gl.vertexAttribPointer(g.a.aP, 2, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(g.u.uVP, false, this.vp);
      gl.uniform3fv(g.u.uR, this.right);
      gl.uniform3fv(g.u.uU, this.up);
      gl.uniform3fv(g.u.uCam, this.eye);
      gl.uniform1f(g.u.uFogDen, this.env.fogDensity);
      for (const [x, y, z, s, c, i] of this.glows) {
        gl.uniform3f(g.u.uC, x, y, z);
        gl.uniform1f(g.u.uS, s);
        gl.uniform3fv(g.u.uColor, c);
        gl.uniform1f(g.u.uI, i);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.disableVertexAttribArray(g.a.aP);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    this.current = null;
  }

  // World -> CSS pixel coordinates (for floating labels). Returns null if behind the camera.
  project(x, y, z) {
    const m = this.vp;
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0.1) return null;
    return { x: (cx / cw * 0.5 + 0.5) * this.canvas.clientWidth, y: (1 - (cy / cw * 0.5 + 0.5)) * this.canvas.clientHeight };
  }
}

const DEF = {};
