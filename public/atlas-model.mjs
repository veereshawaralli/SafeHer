// Decorative city, independent of the user's location.
export function makeCity(T) {
  const pi = Math.PI,
    root = new T.Group(),
    updates = [];
  const swatches = {
    ice: ["#ad9be2", "#eeeaff", "#ffffff", "#ffffff"],
    berry: ["#7d1436", "#de3758", "#ff8491", "#ffdbd9"],
    lilac: ["#9f4ece", "#d484ff", "#f3d6ff", "#ffffff"],
    plum: ["#431d64", "#8250aa", "#bb92e1", "#dec6ff"],
    building: ["#502573", "#a177c9", "#d7bcff", "#f2eaff"],
    road: ["#593873", "#aa80d6", "#dec5ff", "#fbf5ff"],
  };
  const color = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  // Bake the highlights into small matcap textures once.
  const materials = {};
  for (const name in swatches) {
    let data = new Uint8Array(128 * 128 * 4),
      palette = swatches[name].map(color);
    for (let j = 0; j < 128; j++)
      for (let i = 0; i < 128; i++) {
        let x = i / 63.5 - 1,
          y = j / 63.5 - 1,
          z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        let soft = (a, b, c, p) => Math.pow(Math.max(0, a * x + b * y + c * z), p);
        let l =
          0.84 +
          0.9 * y -
          0.49 * x +
          0.47 * z +
          0.31 * Math.cos(x * 4 + y * 3) * z +
          0.39 * soft(0.8, -0.6, 0.05, 6);
        l = Math.min(2.98, Math.max(0, l) + 0.65 * (1 - z) ** 3);
        let k = Math.floor(l);
        let spec =
          0.89 * soft(-0.49, 0.61, 0.626, 35) +
          0.66 * soft(0.81, 0.34, 0.475, 35) +
          0.48 * soft(-0.9, -0.38, 0.21, 16) +
          0.34 * (1 - z) ** 4;
        for (let ch = 0; ch < 3; ch++) {
          let v = palette[k][ch] * (1 - l + k) + palette[k + 1][ch] * (l - k);
          data[4 * (j * 128 + i) + ch] = Math.max(
            0,
            Math.min(255, Math.round(v + (255 - v) * Math.min(spec, 1))),
          );
        }
        data[4 * (j * 128 + i) + 3] = 255;
      }
    let matcap = new T.DataTexture(data, 128, 128);
    matcap.magFilter = matcap.minFilter = T.LinearFilter;
    matcap.colorSpace = T.SRGBColorSpace;
    matcap.needsUpdate = true;
    materials[name] = new T.MeshMatcapMaterial({ matcap, side: T.DoubleSide });
  }
  function put(obj, p, x = 0, y = 0, z = 0) {
    p.add(obj);
    obj.position.set(x, y, z);
    return obj;
  }
  function group(...args) {
    return put(new T.Group(), ...args);
  }
  function mesh(g, m, ...args) {
    return put(new T.Mesh(g, materials[m]), ...args);
  }
  let ballGeo = new T.SphereGeometry(1, 32, 22),
    cubeGeo = new T.BoxGeometry(1, 1, 1);
  function orb(p, m, x, y, z, r, h = r, d = r) {
    let o = mesh(ballGeo, m, p, x, y, z);
    o.scale.set(r, h, d);
    return o;
  }
  function box(p, m, x, y, z, w, h, d) {
    let o = mesh(cubeGeo, m, p, x, y, z);
    o.scale.set(w, h, d);
    return o;
  }
  function ring(p, m, x, y, z, r, d) {
    return mesh(new T.TorusGeometry(r, d, 10, 124), m, p, x, y, z);
  }
  function raised(p, m, shape, x, y, z, depth, bevel, scale = 1) {
    let geo = new T.ExtrudeGeometry(shape, {
      depth,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 9,
      curveSegments: 18,
    });
    geo.translate(0, 0, -depth / 2);
    let obj = mesh(geo, m, p, x, y, z);
    obj.scale.setScalar(scale);
    return obj;
  }
  function square(w, h, r) {
    let s = new T.Shape();
    s.moveTo(-w + r, -h);
    s.lineTo(w - r, -h);
    s.quadraticCurveTo(w, -h, w, -h + r);
    s.lineTo(w, h - r);
    s.quadraticCurveTo(w, h, w - r, h);
    s.lineTo(-w + r, h);
    s.quadraticCurveTo(-w, h, -w, h - r);
    s.lineTo(-w, -h + r);
    s.quadraticCurveTo(-w, -h, -w + r, -h);
    return s;
  }
  function glint(x, y, z, r, m) {
    let s = new T.Shape();
    s.moveTo(0, 1);
    s.quadraticCurveTo(0.11, 0.12, 0.78, 0);
    s.quadraticCurveTo(0.11, -0.12, 0, -1);
    s.quadraticCurveTo(-0.11, -0.12, -0.78, 0);
    s.quadraticCurveTo(-0.11, 0.12, 0, 1);
    const o = raised(root, m, s, x, y, z, 0.15, 0.07, r);
    updates.push((t) => {
      o.rotation.y = Math.sin(t * 1.7 + x) * 0.56;
      o.rotation.z = 0.15 * Math.cos(t + x);
      o.position.y = y + 0.065 * Math.sin(1.7 * t + x);
    });
  }

  root.scale.setScalar(0.91);
  const city = group(root, 0, -0.36, 0),
    floor = group(city);
  floor.rotation.x = -pi / 2;
  for (const [z, m, th] of [
    [-0.2, "plum", 0.18],
    [-0.065, "lilac", 0.035],
    [0.006, "plum", 0.06],
  ])
    raised(floor, m, square(1.87, 1.32, 0.16), 0, 0, z, th, 0.032);
  for (let a of [-1.34, -0.52, 0.35, 1.14]) box(city, "road", a, 0.063, 0, 0.12, 0.015, 2.63);
  for (let a of [-0.94, -0.22, 0.62]) box(city, "road", 0, 0.064, a, 3.71, 0.015, 0.12);
  let seed = 88;
  const rnd = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296;
  for (let a of [-0.93, -0.085, 0.745, 1.47])
    for (let b of [-0.57, 0.2, 0.95]) {
      let w = a > 1.4 ? 0.2 : 0.266;
      for (let i = 0; i < 4; i++) {
        let x = a + ((i % 2) - 0.5) * (w + 0.052),
          z = b + (i < 2 ? -0.152 : 0.152),
          h = 0.04 + rnd() * (z < 0 ? 0.59 : 0.25);
        if (Math.abs(x - 0.35) < 0.28 && Math.abs(z + 0.22) < 0.31) continue;
        box(city, rnd() < 0.5 ? "building" : "road", x, 0.062 + h / 2, z, w, h, 0.23);
        if (rnd() < 0.33) box(city, "lilac", x, 0.066 + h, z, w * 0.68, 0.01, 0.13);
      }
    }
  const v = (x, z) => new T.Vector3(x, 0.102, z),
    trail = [v(-1.34, 0.9), v(-1.34, 0.62), v(-0.52, 0.62), v(-0.52, -0.22), v(0.35, -0.22)];
  let curve = new T.CurvePath();
  for (let i = 1; i < trail.length; i++) curve.add(new T.LineCurve3(trail[i - 1], trail[i]));
  mesh(new T.TubeGeometry(curve, 90, 0.031, 8, false), "lilac", city);
  let runner = orb(city, "ice", 0, 0, 0, 0.086);
  orb(city, "lilac", -1.34, 0.11, 0.9, 0.127, 0.045, 0.127);
  let ping = ring(city, "lilac", 0.35, 0.113, -0.22, 0.227, 0.034);
  ping.rotation.x = -pi / 2;
  const pin = group(city, 0.35, 1.08, -0.22),
    shape = new T.Shape();
  shape.moveTo(0, -0.71);
  shape.bezierCurveTo(-0.19, -0.48, -0.52, -0.1, -0.52, 0.19);
  shape.absarc(0, 0.19, 0.52, pi, 0, true);
  shape.bezierCurveTo(0.52, -0.1, 0.19, -0.48, 0, -0.71);
  raised(pin, "berry", shape, 0, 0, 0, 0.185, 0.073);
  orb(pin, "ice", 0, 0.185, 0.17, 0.294, 0.294, 0.103);
  glint(-1.47, 1.07, 0, 0.145, "lilac");
  glint(1.79, 0.91, 0, 0.1, "ice");
  updates.push((t, x, y) => {
    city.rotation.set(0.51 + 0.047 * Math.sin(t) + 0.13 * y, -0.57 + 0.24 * Math.sin(0.71 * t) + 0.46 * x, 0);
    pin.position.y = 1.04 + 0.115 * Math.sin(2.1 * t);
    pin.rotation.y = 0.24;
    runner.position.copy(curve.getPoint((t * 0.26 + 0.3) % 1));
    ping.scale.setScalar(0.9 + 0.32 * Math.sin(2.1 * t));
  });
  function tick(t, x = 0, y = 0) {
    updates.forEach((run) => run(t, x, y));
    root.updateMatrixWorld(true);
  }
  tick(0);
  return { root, tick };
}

// A small orthographic depth buffer keeps the same mesh interactive without WebGL.
// Reuse the pixel and vertex buffers instead of allocating them per frame.
export function softwareRenderer(THREE, root, canvas) {
  const w = (canvas.width = 432),
    h = (canvas.height = 324),
    context = canvas.getContext("2d");

  let d = new Float32Array(w * h),
    image = context.createImageData(w, h),
    rgba = image.data,
    v = new THREE.Vector3(),
    n = new THREE.Vector3(),
    nm = new THREE.Matrix3();
  const vertexCache = new Map();
  return () => {
    d.fill(-99);
    rgba.fill(0);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const {
          attributes: { position: p, normal: r },
          index,
        } = o.geometry,
        tex = o.material.matcap.image.data;
      if (!vertexCache.has(p)) vertexCache.set(p, new Float32Array(p.count * 5));
      const vert = vertexCache.get(p);
      nm.getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        n.fromBufferAttribute(r, i).applyMatrix3(nm).normalize();
        vert[5 * i] = (v.x * h) / 3.6 + w * 0.5;
        vert[5 * i + 1] = h * 0.5 - (v.y * h) / 3.6;
        vert[5 * i + 2] = v.z;
        vert[5 * i + 3] = n.x;
        vert[5 * i + 4] = n.y;
      }
      for (let i = 0; i < (index ? index.count : p.count); i += 3) {
        let a = 5 * (index ? index.array[i] : i),
          b = 5 * (index ? index.array[i + 1] : i + 1),
          c = 5 * (index ? index.array[i + 2] : i + 2);
        let ax = vert[a],
          ay = vert[a + 1],
          bx = vert[b],
          by = vert[b + 1],
          cx = vert[c],
          cy = vert[c + 1];
        // Cull back faces, then interpolate depth and normals across each triangle.
        let m = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if (m >= -1e-6) continue;
        let left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
          right = Math.min(w - 1, Math.max(ax, bx, cx)),
          bottom = Math.min(h - 1, Math.max(ay, by, cy));
        for (let py = Math.max(0, Math.ceil(Math.min(ay, by, cy))); py <= bottom; py++)
          for (let px = left; px <= right; px++) {
            let u = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / m;
            if (u < 0) continue;
            let l = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / m;
            if (l < 0) continue;
            let q = 1 - u - l;
            if (q < 0) continue;
            let z = u * vert[a + 2] + l * vert[b + 2] + q * vert[c + 2],
              j = py * w + px;
            if (z <= d[j]) continue;
            d[j] = z;
            let x = Math.round(63.5 + 63 * (u * vert[a + 3] + l * vert[b + 3] + q * vert[c + 3])),
              y = Math.round(63.5 + 63 * (u * vert[a + 4] + l * vert[b + 4] + q * vert[c + 4])),
              k = (x + y * 128) * 4;
            rgba[4 * j] = tex[k];
            rgba[4 * j + 1] = tex[k + 1];
            rgba[4 * j + 2] = tex[k + 2];
            rgba[4 * j + 3] = 255;
          }
      }
    });
    context.putImageData(image, 0, 0);
  };
}
