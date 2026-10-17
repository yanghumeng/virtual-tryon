/**
 * Builds the demo mannequin and five low-poly garments as GLB files.
 * Coordinates: Y-up, feet near y=0, facing +Z. All meshes share one scale
 * taken from the body, so clothes sit on the mannequin without a solver.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'models')

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const norm = (a) => {
  const l = len(a) || 1
  return scale(a, 1 / l)
}

function rotate(v, axis, ang) {
  const c = Math.cos(ang)
  const s = Math.sin(ang)
  return add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1 - c)))
}

function createMesh() {
  const positions = []
  const indices = []
  return {
    positions,
    indices,
    add(x, y, z) {
      positions.push(x, y, z)
      return positions.length / 3 - 1
    },
    tri(a, b, c) {
      indices.push(a, b, c)
    },
    get vcount() {
      return positions.length / 3
    },
    get icount() {
      return indices.length
    },
  }
}

function densify(sections, splits) {
  if (splits <= 1) return sections
  const out = []
  for (let i = 0; i < sections.length - 1; i++) {
    const a = sections[i]
    const b = sections[i + 1]
    for (let s = 0; s < splits; s++) {
      const t = s / splits
      out.push(a.map((value, index) => value + ((b[index] ?? value) - value) * t))
    }
  }
  out.push(sections[sections.length - 1])
  return out
}

function ellipseRings(sections, seg, splits = 2) {
  return densify(sections, splits).map(([y, rx, rz, z = 0]) => {
    const ring = []
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2
      ring.push([Math.cos(a) * rx, y, z + Math.sin(a) * rz])
    }
    return ring
  })
}

function ellipseArc(sections, seg, gap = 0.62, splits = 2) {
  const start = Math.PI / 2 + gap
  const end = Math.PI / 2 - gap + Math.PI * 2
  return densify(sections, splits).map(([y, rx, rz, z = 0]) => {
    const ring = []
    for (let j = 0; j <= seg; j++) {
      const a = start + ((end - start) * j) / seg
      ring.push([Math.cos(a) * rx, y, z + Math.sin(a) * rz])
    }
    return ring
  })
}

function addLoft(mesh, rings, { capStart = false, capEnd = false, skip = null, closed = true } = {}) {
  const iStart = mesh.icount
  const n = rings[0].length
  const columns = closed ? n : n - 1
  const ids = rings.map((ring) => ring.map((p) => mesh.add(p[0], p[1], p[2])))
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < columns; j++) {
      const j2 = closed ? (j + 1) % n : j + 1
      if (skip?.(rings[i], rings[i + 1], j)) continue
      const a = ids[i][j]
      const b = ids[i][j2]
      const c = ids[i + 1][j]
      const d = ids[i + 1][j2]
      mesh.tri(a, c, b)
      mesh.tri(c, d, b)
    }
  }
  if (capStart) cap(mesh, rings[0], ids[0], true)
  if (capEnd) cap(mesh, rings[rings.length - 1], ids[ids.length - 1], false)
  orientFaces(mesh, iStart, mesh.icount)
}

function cap(mesh, ring, ids, start) {
  const c = ring.reduce((s, p) => add(s, p), [0, 0, 0]).map((v) => v / ring.length)
  const ci = mesh.add(c[0], c[1], c[2])
  const n = ids.length
  for (let j = 0; j < n; j++) {
    const j2 = (j + 1) % n
    if (start) mesh.tri(ci, ids[j2], ids[j])
    else mesh.tri(ci, ids[j], ids[j2])
  }
}

function frames(pts) {
  const T = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    return norm(sub(b, a))
  })
  let n = cross(T[0], [0, 0, 1])
  if (len(n) < 1e-4) n = cross(T[0], [1, 0, 0])
  n = norm(n)
  const N = [n]
  const B = [norm(cross(T[0], n))]
  for (let i = 1; i < pts.length; i++) {
    const axis = cross(T[i - 1], T[i])
    const s = len(axis)
    let ni
    if (s < 1e-5) ni = N[i - 1]
    else ni = rotate(N[i - 1], norm(axis), Math.atan2(s, dot(T[i - 1], T[i])))
    let bi = cross(T[i], ni)
    if (len(bi) < 1e-5) {
      ni = N[i - 1]
      bi = B[i - 1]
    } else {
      bi = norm(bi)
      ni = norm(cross(bi, T[i]))
    }
    N.push(ni)
    B.push(bi)
  }
  return { N, B }
}

function addPathTube(mesh, pts, radii, seg, caps) {
  const { N, B } = frames(pts)
  const rings = pts.map((p, i) => {
    const r = radii[i]
    const ring = []
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2
      const c = Math.cos(a)
      const s = Math.sin(a)
      ring.push([
        p[0] + c * r * N[i][0] + s * r * B[i][0],
        p[1] + c * r * N[i][1] + s * r * B[i][1],
        p[2] + c * r * N[i][2] + s * r * B[i][2],
      ])
    }
    return ring
  })
  addLoft(mesh, rings, { capStart: caps, capEnd: caps })
}

function addEllipsoid(mesh, cx, cy, cz, rx, ry, rz, seg, rings) {
  const iStart = mesh.icount
  const grid = []
  for (let i = 0; i <= rings; i++) {
    const phi = (i / rings) * Math.PI
    const y = cy + Math.cos(phi) * ry
    const sr = Math.sin(phi)
    const row = []
    for (let j = 0; j <= seg; j++) {
      const theta = (j / seg) * Math.PI * 2
      row.push(
        mesh.add(cx + Math.cos(theta) * sr * rx, y, cz + Math.sin(theta) * sr * rz),
      )
    }
    grid.push(row)
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const a = grid[i][j]
      const b = grid[i][j + 1]
      const c = grid[i + 1][j]
      const d = grid[i + 1][j + 1]
      if (i !== 0) mesh.tri(a, c, b)
      if (i !== rings - 1) mesh.tri(b, c, d)
    }
  }
  orientFaces(mesh, iStart, mesh.icount)
}

function orientFaces(mesh, iStart, iEnd) {
  if (iEnd - iStart < 3) return
  const positions = mesh.positions
  let cx = 0
  let cy = 0
  let cz = 0
  let seen = 0
  const used = new Set()
  for (let i = iStart; i < iEnd; i++) {
    const vi = mesh.indices[i]
    if (used.has(vi)) continue
    used.add(vi)
    cx += positions[vi * 3]
    cy += positions[vi * 3 + 1]
    cz += positions[vi * 3 + 2]
    seen++
  }
  cx /= seen
  cy /= seen
  cz /= seen
  let score = 0
  for (let i = iStart; i < iEnd; i += 3) {
    const a = mesh.indices[i] * 3
    const b = mesh.indices[i + 1] * 3
    const c = mesh.indices[i + 2] * 3
    const abx = positions[b] - positions[a]
    const aby = positions[b + 1] - positions[a + 1]
    const abz = positions[b + 2] - positions[a + 2]
    const acx = positions[c] - positions[a]
    const acy = positions[c + 1] - positions[a + 1]
    const acz = positions[c + 2] - positions[a + 2]
    const nx = aby * acz - abz * acy
    const ny = abz * acx - abx * acz
    const nz = abx * acy - aby * acx
    const mx = (positions[a] + positions[b] + positions[c]) / 3 - cx
    const my = (positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3 - cy
    const mz = (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3 - cz
    score += nx * mx + ny * my + nz * mz
  }
  if (score < 0) {
    for (let i = iStart; i < iEnd; i += 3) {
      const tmp = mesh.indices[i + 1]
      mesh.indices[i + 1] = mesh.indices[i + 2]
      mesh.indices[i + 2] = tmp
    }
  }
}

function mirrorXFrom(mesh, vStart, iStart) {
  const mirrorBase = mesh.vcount
  const end = mirrorBase
  for (let i = vStart; i < end; i++) {
    mesh.positions.push(-mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2])
  }
  const iEnd = mesh.icount
  for (let k = iStart; k < iEnd; k += 3) {
    const a = mesh.indices[k]
    const b = mesh.indices[k + 1]
    const c = mesh.indices[k + 2]
    const map = (idx) => mirrorBase + (idx - vStart)
    mesh.indices.push(map(a), map(c), map(b))
  }
}

function withMirror(mesh, build) {
  const v0 = mesh.vcount
  const i0 = mesh.icount
  build(mesh)
  mirrorXFrom(mesh, v0, i0)
}

const BODY_ARM = [
  [0.07, 1.37, 0.01],
  [0.15, 1.33, 0.02],
  [0.23, 1.15, 0.03],
  [0.28, 0.98, 0.03],
  [0.3, 0.84, 0.025],
  [0.31, 0.76, 0.02],
]

const BODY_LEG = [
  [0.085, 0.9, 0.01],
  [0.09, 0.72, 0.015],
  [0.084, 0.5, 0.01],
  [0.072, 0.28, -0.005],
  [0.066, 0.08, 0.01],
  [0.07, 0.015, 0.03],
]

function buildBody() {
  const mesh = createMesh()
  addLoft(mesh, ellipseRings([
    [0.82, 0.132, 0.104],
    [0.92, 0.152, 0.114],
    [1.02, 0.14, 0.106],
    [1.08, 0.116, 0.092],
    [1.16, 0.128, 0.1],
    [1.24, 0.144, 0.108],
    [1.31, 0.15, 0.102],
    [1.37, 0.164, 0.094],
    [1.42, 0.178, 0.086],
  ], 32))
  addLoft(mesh, ellipseRings([
    [1.4, 0.05, 0.046],
    [1.5, 0.044, 0.042],
  ], 20))
  addEllipsoid(mesh, 0, 1.6, 0.012, 0.096, 0.118, 0.106, 24, 16)
  withMirror(mesh, (m) => {
    addPathTube(m, BODY_ARM, [0.052, 0.05, 0.044, 0.038, 0.032, 0.03], 16, true)
    addEllipsoid(m, 0.318, 0.735, 0.02, 0.03, 0.034, 0.026, 12, 8)
  })
  withMirror(mesh, (m) => {
    addPathTube(m, BODY_LEG, [0.074, 0.08, 0.054, 0.048, 0.036, 0.042], 18, true)
  })
  return mesh
}

function buildTee() {
  const mesh = createMesh()
  addLoft(mesh, ellipseRings([
    [0.96, 0.17, 0.13],
    [1.08, 0.158, 0.124],
    [1.24, 0.178, 0.134],
    [1.38, 0.202, 0.124],
    [1.44, 0.102, 0.088],
  ], 32))
  withMirror(mesh, (m) => {
    addPathTube(m, [
      [0.1, 1.36, 0.02],
      [0.19, 1.28, 0.03],
      [0.25, 1.18, 0.035],
    ], [0.082, 0.076, 0.084], 14, false)
  })
  return mesh
}

function buildShirt() {
  const mesh = createMesh()
  addLoft(mesh, ellipseRings([
    [0.78, 0.154, 0.12],
    [0.92, 0.162, 0.126],
    [1.08, 0.144, 0.114],
    [1.24, 0.166, 0.124],
    [1.36, 0.194, 0.116],
    [1.42, 0.092, 0.08],
    [1.48, 0.074, 0.068],
  ], 32))
  withMirror(mesh, (m) => {
    addPathTube(m, [
      [0.1, 1.36, 0.02],
      [0.18, 1.28, 0.03],
      [0.26, 1.1, 0.04],
      [0.3, 0.94, 0.035],
      [0.308, 0.84, 0.03],
    ], [0.066, 0.06, 0.054, 0.05, 0.058], 14, false)
  })
  return mesh
}

function buildBlazer() {
  const mesh = createMesh()
  addLoft(
    mesh,
    ellipseArc([
      [0.74, 0.166, 0.128],
      [0.9, 0.176, 0.134],
      [1.08, 0.158, 0.12],
      [1.24, 0.178, 0.13],
      [1.36, 0.214, 0.132],
      [1.43, 0.2, 0.118],
    ], 40),
    { closed: false },
  )
  addLoft(mesh, ellipseRings([
    [1.36, 0.09, 0.078],
    [1.46, 0.078, 0.07],
  ], 20))
  withMirror(mesh, (m) => {
    addPathTube(m, [
      [0.12, 1.36, 0.02],
      [0.2, 1.26, 0.035],
      [0.27, 1.08, 0.04],
      [0.305, 0.92, 0.035],
      [0.312, 0.82, 0.03],
    ], [0.09, 0.078, 0.068, 0.062, 0.07], 14, false)
  })
  return mesh
}

function buildTrousers() {
  const mesh = createMesh()
  addLoft(mesh, ellipseRings([
    [0.84, 0.16, 0.124],
    [0.96, 0.164, 0.128],
    [1.07, 0.15, 0.116],
  ], 32))
  withMirror(mesh, (m) => {
    addPathTube(m, [
      [0.09, 0.9, 0.012],
      [0.096, 0.7, 0.016],
      [0.088, 0.48, 0.012],
      [0.076, 0.26, 0],
      [0.07, 0.06, 0.012],
      [0.072, 0.02, 0.02],
    ], [0.096, 0.1, 0.074, 0.066, 0.052, 0.058], 16, false)
  })
  return mesh
}

function buildDress() {
  const mesh = createMesh()
  addLoft(mesh, ellipseRings([
    [0.36, 0.31, 0.21],
    [0.58, 0.24, 0.168],
    [0.82, 0.176, 0.132],
    [1.04, 0.142, 0.114],
    [1.2, 0.16, 0.122],
    [1.34, 0.178, 0.118],
    [1.42, 0.108, 0.09],
  ], 36))
  return mesh
}

function computeNormals(mesh) {
  const normals = new Float32Array(mesh.positions.length)
  const p = mesh.positions
  const idx = mesh.indices
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3
    const b = idx[i + 1] * 3
    const c = idx[i + 2] * 3
    const abx = p[b] - p[a]
    const aby = p[b + 1] - p[a + 1]
    const abz = p[b + 2] - p[a + 2]
    const acx = p[c] - p[a]
    const acy = p[c + 1] - p[a + 1]
    const acz = p[c + 2] - p[a + 2]
    const nx = aby * acz - abz * acy
    const ny = abz * acx - abx * acz
    const nz = abx * acy - aby * acx
    for (const k of [a, b, c]) {
      normals[k] += nx
      normals[k + 1] += ny
      normals[k + 2] += nz
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
    normals[i] /= l
    normals[i + 1] /= l
    normals[i + 2] /= l
  }
  return normals
}

function outwardScore(mesh, normals) {
  const p = mesh.positions
  let score = 0
  let n = 0
  for (let i = 0; i < p.length; i += 3) {
    const dx = p[i]
    const dz = p[i + 2]
    const d = Math.hypot(dx, dz) || 1
    score += (normals[i] * dx + normals[i + 2] * dz) / d
    n++
  }
  return score / n
}

function flipWinding(mesh) {
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const tmp = mesh.indices[i + 1]
    mesh.indices[i + 1] = mesh.indices[i + 2]
    mesh.indices[i + 2] = tmp
  }
}

function bbox(mesh) {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  const p = mesh.positions
  for (let i = 0; i < p.length; i += 3) {
    minX = Math.min(minX, p[i])
    minY = Math.min(minY, p[i + 1])
    minZ = Math.min(minZ, p[i + 2])
    maxX = Math.max(maxX, p[i])
    maxY = Math.max(maxY, p[i + 1])
    maxZ = Math.max(maxZ, p[i + 2])
  }
  return { minX, minY, minZ, maxX, maxY, maxZ }
}

function applyFit(mesh, centerX, minY, centerZ, s) {
  const p = mesh.positions
  for (let i = 0; i < p.length; i += 3) {
    p[i] = (p[i] - centerX) * s
    p[i + 1] = (p[i + 1] - minY) * s
    p[i + 2] = (p[i + 2] - centerZ) * s
  }
}

function finish(mesh) {
  for (let i = 0; i < mesh.positions.length; i++) {
    if (!Number.isFinite(mesh.positions[i])) throw new Error('NaN vertex')
  }
  if (mesh.vcount > 65535) throw new Error(`too many vertices: ${mesh.vcount}`)
  let normals = computeNormals(mesh)
  let score = outwardScore(mesh, normals)
  if (score < 0) {
    flipWinding(mesh)
    normals = computeNormals(mesh)
    score = outwardScore(mesh, normals)
  }
  if (score < 0.2) throw new Error(`normals point inward (${score.toFixed(3)})`)
  return normals
}

function toGlb(mesh, normals, materialName, color) {
  const pos = Float32Array.from(mesh.positions)
  const idx = Uint16Array.from(mesh.indices)
  const posBytes = Buffer.from(pos.buffer)
  const norBytes = Buffer.from(normals.buffer)
  const idxBytes = Buffer.from(idx.buffer)
  const pad = (n) => (n + 3) & ~3
  const posOff = 0
  const norOff = pad(posBytes.length)
  const idxOff = pad(norOff + norBytes.length)
  const binLen = pad(idxOff + idxBytes.length)
  const bin = Buffer.alloc(binLen)
  posBytes.copy(bin, posOff)
  norBytes.copy(bin, norOff)
  idxBytes.copy(bin, idxOff)

  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = 0; i < pos.length; i += 3) {
    minX = Math.min(minX, pos[i])
    minY = Math.min(minY, pos[i + 1])
    minZ = Math.min(minZ, pos[i + 2])
    maxX = Math.max(maxX, pos[i])
    maxY = Math.max(maxY, pos[i + 1])
    maxZ = Math.max(maxZ, pos[i + 2])
  }

  const json = {
    asset: { version: '2.0', generator: 'virtual-tryon' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: materialName === 'Skin' ? 'Body' : 'Garment', mesh: 0 }],
    meshes: [{
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1 },
        indices: 2,
        material: 0,
      }],
    }],
    materials: [{
      name: materialName,
      doubleSided: materialName === 'Fabric',
      pbrMetallicRoughness: {
        baseColorFactor: [...color, 1],
        metallicFactor: 0,
        roughnessFactor: materialName === 'Fabric' ? 0.86 : 0.64,
      },
    }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: pos.length / 3,
        type: 'VEC3',
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ],
      },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: posOff, byteLength: posBytes.length, target: 34962 },
      { buffer: 0, byteOffset: norOff, byteLength: norBytes.length, target: 34962 },
      { buffer: 0, byteOffset: idxOff, byteLength: idxBytes.length, target: 34963 },
    ],
    buffers: [{ byteLength: binLen }],
  }

  const jsonBuf = Buffer.from(JSON.stringify(json))
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4
  const jsonChunk = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)])
  const total = 12 + 8 + jsonChunk.length + 8 + bin.length
  const glb = Buffer.alloc(total)
  glb.writeUInt32LE(0x46546c67, 0)
  glb.writeUInt32LE(2, 4)
  glb.writeUInt32LE(total, 8)
  glb.writeUInt32LE(jsonChunk.length, 12)
  glb.writeUInt32LE(0x4e4f534a, 16)
  jsonChunk.copy(glb, 20)
  const binHeader = 20 + jsonChunk.length
  glb.writeUInt32LE(bin.length, binHeader)
  glb.writeUInt32LE(0x004e4942, binHeader + 4)
  bin.copy(glb, binHeader + 8)
  return glb
}

const body = buildBody()
const garments = {
  tee: buildTee(),
  shirt: buildShirt(),
  blazer: buildBlazer(),
  trousers: buildTrousers(),
  dress: buildDress(),
}

const box = bbox(body)
const fitScale = 1.72 / (box.maxY - box.minY)
const centerX = (box.minX + box.maxX) / 2
const centerZ = (box.minZ + box.maxZ) / 2
for (const mesh of [body, ...Object.values(garments)]) {
  applyFit(mesh, centerX, box.minY, centerZ, fitScale)
}

const counts = {}
const bodyNormals = finish(body)
counts.body = body.indices.length / 3
const files = [['body.glb', toGlb(body, bodyNormals, 'Skin', [0.8, 0.76, 0.71])]]
const fabric = [0.93, 0.91, 0.88]
for (const [name, mesh] of Object.entries(garments)) {
  const normals = finish(mesh)
  counts[name] = mesh.indices.length / 3
  files.push([`${name}.glb`, toGlb(mesh, normals, 'Fabric', fabric)])
}

const fitted = bbox(body)
mkdirSync(outDir, { recursive: true })
for (const [name, buf] of files) writeFileSync(join(outDir, name), buf)

const metrics = {
  targetHeight: 1.72,
  bodyWidth: Number((fitted.maxX - fitted.minX).toFixed(4)),
  bodyDepth: Number((fitted.maxZ - fitted.minZ).toFixed(4)),
  triangles: counts,
}
writeFileSync(join(outDir, 'metrics.json'), JSON.stringify(metrics, null, 2))
console.log(JSON.stringify(metrics, null, 2))
