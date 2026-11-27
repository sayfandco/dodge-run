// Tiny WebGL renderer: lit, fogged, coloured meshes. No dependencies.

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
    const r = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      r[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3];
    }
    out.set(r);
    return out;
  },
  // out = T * Ry * Rx * Rz * S
  compose(out, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const cx = Math.cos(rx), sxr = Math.sin(rx), cy = Math.cos(ry), syr = Math.sin(ry), cz = Math.cos(rz), szr = Math.sin(rz);
    // R = Ry*Rx*Rz
    const m00 = cy * cz + syr * sxr * szr, m01 = -cy * szr + syr * sxr * cz, m02 = syr * cx;
    const m10 = cx * szr, m11 = cx * cz, m12 = -sxr;
    const m20 = -syr * cz + cy * sxr * szr, m21 = syr * szr + cy * sxr * cz, m22 = cy * cx;
    out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
    out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
    out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
    out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
    return out;
  },
};

// Inverse-transpose of the upper 3x3 (normal matrix).
function normalMatrix(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a10 = m[4], a11 = m[5], a12 = m[6], a20 = m[8], a21 = m[9], a22 = m[10];
  const b01 = a22 * a11 - a12 * a21, b11 = -a22 * a10 + a12 * a20, b21 = a21 * a10 - a11 * a20;
  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (!det) det = 1e-6;
  det = 1 / det;
  out[0] = b01 * det; out[1] = (-a22 * a01 + a02 * a21) * det; out[2] = (a12 * a01 - a02 * a11) * det;
  out[3] = b11 * det; out[4] = (a22 * a00 - a02 * a20) * det; out[5] = (-a12 * a00 + a02 * a10) * det;
  out[6] = b21 * det; out[7] = (-a21 * a00 + a01 * a20) * det; out[8] = (a11 * a00 - a01 * a10) * det;
  // transpose
  let t = out[1]; out[1] = out[3]; out[3] = t;
  t = out[2]; out[2] = out[6]; out[6] = t;
  t = out[5]; out[5] = out[7]; out[7] = t;
  return out;
}

export function hex(c) {
  const n = parseInt(c.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---------- meshes ----------
function pushTri(p, n, a, b, c, na, nb, nc) {
  p.push(...a, ...b, ...c);
  n.push(...na, ...(nb || na), ...(nc || na));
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
  // Cylinder along Y, radius 0.5, height 1.
  cylinder(seg = 18) {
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
  octahedron() {
    const p = [], n = [];
    const v = [[1, 0, 0], [-1, 0, 0], [0, 1.4, 0], [0, -1.4, 0], [0, 0, 1], [0, 0, -1]].map((a) => a.map((x) => x * .5));
    const f = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];
    for (const [a, b, c] of f) {
      const A = v[a], B = v[b], C = v[c];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...nn);
      pushTri(p, n, A, B, C, nn.map((x) => x / l));
    }
    return { p, n };
  },
  sphere(lat = 10, lon = 14) {
    const p = [], n = [];
    const pt = (i, j) => {
      const th = (i / lat) * Math.PI, ph = (j / lon) * Math.PI * 2;
      return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    };
    for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      const s = (q) => q.map((x) => x * .5);
      pushTri(p, n, s(a), s(c), s(b), a, c, b);
      pushTri(p, n, s(a), s(d), s(c), a, d, c);
    }
    return { p, n };
  },
};

// ---------- renderer ----------
const VS = `
attribute vec3 aPos; attribute vec3 aNor;
uniform mat4 uVP; uniform mat4 uM; uniform mat3 uN;
varying vec3 vN; varying float vDepth;
void main(){
  vec4 w = uM * vec4(aPos, 1.0);
  vN = uN * aNor;
  vec4 c = uVP * w;
  vDepth = c.w;
  gl_Position = c;
}`;
const FS = `
precision mediump float;
uniform vec3 uColor; uniform vec3 uEmissive; uniform vec3 uFog; uniform vec3 uLight;
uniform vec3 uSky; uniform vec3 uGround; uniform vec2 uFogRange; uniform float uAlpha;
varying vec3 vN; varying float vDepth;
void main(){
  vec3 n = normalize(vN);
  float d = max(dot(n, uLight), 0.0);
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 c = uColor * (amb + d * 0.8) + uEmissive;
  float f = clamp((vDepth - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
  gl_FragColor = vec4(mix(c, uFog, f), uAlpha);
}`;

export class Renderer {
  constructor(canvas) {
    const opts = { antialias: true, alpha: false, powerPreference: 'high-performance' };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('WebGL is not available on this device.');
    this.gl = gl;
    this.canvas = canvas;
    this.prog = this._program(VS, FS);
    gl.useProgram(this.prog);
    this.loc = {};
    for (const u of ['uVP', 'uM', 'uN', 'uColor', 'uEmissive', 'uFog', 'uLight', 'uSky', 'uGround', 'uFogRange', 'uAlpha']) {
      this.loc[u] = gl.getUniformLocation(this.prog, u);
    }
    this.aPos = gl.getAttribLocation(this.prog, 'aPos');
    this.aNor = gl.getAttribLocation(this.prog, 'aNor');
    gl.enableVertexAttribArray(this.aPos);
    gl.enableVertexAttribArray(this.aNor);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.meshes = {};
    for (const [k, fn] of Object.entries(geometry)) this.meshes[k] = this._mesh(fn());
    this.proj = mat4.create();
    this.view = mat4.create();
    this.vp = mat4.create();
    this.m = mat4.create();
    this.nm = new Float32Array(9);
    this.current = null;
    this.transparent = [];
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.draws = 0;
  }

  _program(vs, fs) {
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
    return p;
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

  resize(scale = 1) {
    const c = this.canvas;
    const w = Math.floor(c.clientWidth * this.pixelRatio * scale), h = Math.floor(c.clientHeight * this.pixelRatio * scale);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.gl.viewport(0, 0, c.width, c.height);
    return c.width / Math.max(1, c.height);
  }

  begin({ eye, target, fov, env }) {
    const gl = this.gl;
    const aspect = this.resize(this.scale || 1);
    // Wider field of view in portrait so all three lanes stay visible on phones.
    const f = aspect < 1 ? fov + (1 - aspect) * 0.5 : fov;
    mat4.perspective(this.proj, f, aspect, 0.1, 220);
    mat4.lookAt(this.view, eye, target, [0, 1, 0]);
    mat4.multiply(this.vp, this.proj, this.view);
    gl.clearColor(env.clear[0], env.clear[1], env.clear[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(this.loc.uVP, false, this.vp);
    gl.uniform3fv(this.loc.uFog, env.fog);
    gl.uniform3fv(this.loc.uLight, env.light);
    gl.uniform3fv(this.loc.uSky, env.sky);
    gl.uniform3fv(this.loc.uGround, env.ground);
    gl.uniform2fv(this.loc.uFogRange, env.fogRange);
    gl.uniform1f(this.loc.uAlpha, 1);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    this.transparent.length = 0;
    this.draws = 0;
  }

  _bind(mesh) {
    if (this.current === mesh) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pb);
    gl.vertexAttribPointer(this.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nb);
    gl.vertexAttribPointer(this.aNor, 3, gl.FLOAT, false, 0, 0);
    this.current = mesh;
  }

  // Draw a mesh with a given model matrix. color/emissive are [r,g,b].
  drawM(name, model, color, emissive = ZERO, alpha = 1) {
    if (alpha < 1) { this.transparent.push([name, new Float32Array(model), color, emissive, alpha]); return; }
    this._draw(name, model, color, emissive, alpha);
  }

  draw(name, x, y, z, sx, sy, sz, color, emissive, rx = 0, ry = 0, rz = 0, alpha = 1) {
    mat4.compose(this.m, x, y, z, rx, ry, rz, sx, sy, sz);
    this.drawM(name, this.m, color, emissive, alpha);
  }

  _draw(name, model, color, emissive, alpha) {
    const gl = this.gl;
    const mesh = this.meshes[name];
    this._bind(mesh);
    gl.uniformMatrix4fv(this.loc.uM, false, model);
    gl.uniformMatrix3fv(this.loc.uN, false, normalMatrix(this.nm, model));
    gl.uniform3fv(this.loc.uColor, color);
    gl.uniform3fv(this.loc.uEmissive, emissive || ZERO);
    gl.uniform1f(this.loc.uAlpha, alpha);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    this.draws++;
  }

  end() {
    const gl = this.gl;
    if (this.transparent.length) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      for (const t of this.transparent) this._draw(...t);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.uniform1f(this.loc.uAlpha, 1);
    }
  }
}

const ZERO = new Float32Array([0, 0, 0]);
