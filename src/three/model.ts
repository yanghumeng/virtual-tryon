import {
  Box3,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
  type Material,
  type Texture,
} from 'three'

const TARGET_HEIGHT = 1.72
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const

export function prepareModel(root: Object3D, normalize: boolean) {
  const object = freeze(root)
  if (normalize) fitToHeight(object)
  softenGarment(object, !normalize)
  const box = new Box3().setFromObject(object)
  return {
    object,
    width: box.max.x - box.min.x,
    triangles: countTriangles(object),
  }
}

export function disposeObject(object: Object3D) {
  object.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      const mat = material as MeshStandardMaterial
      for (const key of MAPS) mat[key]?.dispose()
      material.dispose()
    }
  })
}

export function tint(object: Object3D, hex: string) {
  object.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      const mat = material as MeshStandardMaterial
      if (!mat.color) continue
      mat.color.set(hex)
      mat.needsUpdate = true
    }
  })
}

function freeze(root: Object3D) {
  root.updateMatrixWorld(true)
  const group = new Group()
  root.traverse((obj) => {
    const source = obj as Mesh
    if (!source.isMesh) return
    const geometry = source.geometry.clone()
    source.updateWorldMatrix(true, false)
    geometry.applyMatrix4(source.matrixWorld)
    const mesh = new Mesh(geometry, cloneMaterials(source.material))
    mesh.name = source.name
    mesh.frustumCulled = true
    group.add(mesh)
  })
  return group
}

function fitToHeight(group: Group) {
  alignLongestAxisToY(group)
  const box = new Box3().setFromObject(group)
  const size = box.getSize(new Vector3())
  const fit = TARGET_HEIGHT / Math.max(size.y, 1e-4)
  const center = box.getCenter(new Vector3())
  for (const child of group.children) {
    const mesh = child as Mesh
    mesh.geometry.translate(-center.x, -box.min.y, -center.z)
    mesh.geometry.scale(fit, fit, fit)
    mesh.geometry.computeBoundingSphere()
  }
  downscaleTextures(group, 1024)
}

function alignLongestAxisToY(group: Group) {
  const size = new Box3().setFromObject(group).getSize(new Vector3())
  if (size.y >= size.x && size.y >= size.z) return
  if (size.z >= size.x) group.rotation.x = -Math.PI / 2
  else group.rotation.z = Math.PI / 2
  group.updateMatrixWorld(true)
  for (const child of [...group.children]) {
    const mesh = child as Mesh
    mesh.updateWorldMatrix(true, false)
    mesh.geometry.applyMatrix4(mesh.matrixWorld)
  }
  group.rotation.set(0, 0, 0)
  group.updateMatrixWorld(true)
}

function softenGarment(group: Group, isGarment: boolean) {
  if (!isGarment) return
  group.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      const mat = material as MeshStandardMaterial
      mat.polygonOffset = true
      mat.polygonOffsetFactor = -2
      mat.polygonOffsetUnits = -2
      mat.roughness = Math.max(mat.roughness, 0.82)
      mat.metalness = 0
    }
  })
}

function cloneMaterials(material: Material | Material[]) {
  const materials = Array.isArray(material) ? material : [material]
  const clones = materials.map((item) => {
    const clone = item.clone()
    const mat = clone as MeshStandardMaterial
    for (const key of MAPS) {
      const texture = mat[key]
      if (texture) mat[key] = texture.clone()
    }
    return clone
  })
  return Array.isArray(material) ? clones : clones[0]
}

function downscaleTextures(object: Object3D, maxEdge: number) {
  const seen = new Set<Texture>()
  object.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      const mat = material as MeshStandardMaterial
      for (const key of MAPS) {
        const texture = mat[key]
        if (!texture || seen.has(texture)) continue
        seen.add(texture)
        const image = texture.image as (CanvasImageSource & { width?: number; height?: number }) | undefined
        if (!image) continue
        const width = image.width ?? 0
        const height = image.height ?? 0
        if (!width || !height || (width <= maxEdge && height <= maxEdge)) continue
        const scale = maxEdge / Math.max(width, height)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))
        const context = canvas.getContext('2d')
        if (!context) continue
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        texture.image = canvas
        texture.needsUpdate = true
      }
    }
  })
}

function countTriangles(object: Object3D) {
  let count = 0
  object.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    const index = mesh.geometry.index
    const position = mesh.geometry.getAttribute('position')
    count += index ? index.count / 3 : position.count / 3
  })
  return Math.round(count)
}

export function createFitter(geometry: BufferGeometry) {
  const attribute = geometry.getAttribute('position')
  const base = new Float32Array(attribute.array)
  return (shoulder: number, waist: number) => {
    const next = attribute.array as Float32Array
    for (let i = 0; i < base.length; i += 3) {
      const y = base[i + 1]
      const h = clamp((y - 0) / 1.72, 0, 1)
      const waistMask = smooth(0.52, 0.58, h) * (1 - smooth(0.66, 0.72, h))
      const shoulderMask = smooth(0.74, 0.8, h) * (1 - smooth(0.86, 0.92, h))
      const sx = mix(mix(1, waist, waistMask), shoulder, shoulderMask)
      const sz = mix(1, mix(1, waist, 0.7), waistMask)
      next[i] = base[i] * sx
      next[i + 1] = y
      next[i + 2] = base[i + 2] * sz
    }
    attribute.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
  }
}

function smooth(edge0: number, edge1: number, value: number) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function mix(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
