import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from 'react'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import {
  CanvasTexture,
  Mesh,
  Object3D,
  PMREMGenerator,
  SRGBColorSpace,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { saveFrame } from './capture'
import { createFitter, disposeObject, prepareModel, tint } from './model'

export type StageHandle = {
  zoom: (direction: 1 | -1) => void
  capture: () => Promise<void>
}

type StageProps = {
  bodyUrl: string
  garmentUrl: string | null
  color: string
  shoulder: number
  waist: number
  height: number
  bulk: number
  handleRef: MutableRefObject<StageHandle | null>
  onBody: (info: { width: number; triangles: number }) => void
  onError: (message: string) => void
}

const coarsePointer = typeof window !== 'undefined'
  && (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 800)

export function Stage({
  bodyUrl,
  garmentUrl,
  color,
  shoulder,
  waist,
  height,
  bulk,
  handleRef,
  onBody,
  onError,
}: StageProps) {
  return (
    <Canvas
      camera={{ position: [0.12, 1.05, 2.65], fov: coarsePointer ? 32 : 28, near: 0.08, far: 24 }}
      dpr={coarsePointer ? [1, 1.35] : [1, 1.75]}
      gl={{
        antialias: !coarsePointer,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      }}
    >
      <color attach="background" args={['#d8d2c6']} />
      <StudioLights />
      <group scale={[1, height, 1]}>
        <Suspense fallback={null}>
          <ModelError onError={onError}>
            <Avatar url={bodyUrl} shoulder={shoulder} waist={waist} onBody={onBody} />
          </ModelError>
        </Suspense>
        <Suspense fallback={null}>
          {garmentUrl && (
            <ModelError onError={onError}>
              <group scale={[bulk, 1, bulk]}>
                <Garment url={garmentUrl} color={color} shoulder={shoulder} waist={waist} />
              </group>
            </ModelError>
          )}
        </Suspense>
      </group>
      <Floor />
      <Rig handleRef={handleRef} height={height} />
    </Canvas>
  )
}

function Rig({ handleRef, height }: { handleRef: MutableRefObject<StageHandle | null>; height: number }) {
  const controls = useRef<OrbitControlsImpl>(null)
  const { gl, scene, camera, invalidate } = useThree()

  useLayoutEffect(() => {
    controls.current?.target.set(0, 0.9 * height, 0)
    controls.current?.update()
  }, [height])

  useEffect(() => {
    handleRef.current = {
      zoom(direction) {
        const controlsApi = controls.current
        if (!controlsApi) return
        if (direction > 0) controlsApi.dollyIn(1.12)
        else controlsApi.dollyOut(1.12)
        controlsApi.update()
        invalidate()
      },
      capture: () => saveFrame(gl, scene, camera),
    }
    return () => {
      handleRef.current = null
    }
  }, [camera, gl, handleRef, invalidate, scene])

  return (
    <OrbitControls
      ref={controls}
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      minDistance={1.2}
      maxDistance={4.4}
      minPolarAngle={1.02}
      maxPolarAngle={1.58}
      target={[0, 0.9, 0]}
    />
  )
}

function StudioLights() {
  const { gl, scene } = useThree()
  useLayoutEffect(() => {
    const pmrem = new PMREMGenerator(gl)
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = environment
    scene.environmentIntensity = 0.62
    return () => {
      environment.dispose()
      pmrem.dispose()
      if (scene.environment === environment) scene.environment = null
    }
  }, [gl, scene])

  return (
    <>
      <hemisphereLight args={['#f6f1e8', '#c9bba6', 0.55]} />
      <directionalLight position={[1.7, 3.4, 2.2]} intensity={2.35} />
      <directionalLight position={[-2.2, 1.8, -0.8]} intensity={0.7} color="#d7e0ea" />
    </>
  )
}

function Floor() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    if (!context) return null
    const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64)
    gradient.addColorStop(0, 'rgba(48, 38, 28, 0.28)')
    gradient.addColorStop(1, 'rgba(48, 38, 28, 0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 128, 128)
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    return map
  }, [])

  useEffect(() => () => texture?.dispose(), [texture])
  if (!texture) return null
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
      <circleGeometry args={[0.62, 40]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} />
    </mesh>
  )
}

function Avatar({
  url,
  shoulder,
  waist,
  onBody,
}: {
  url: string
  shoulder: number
  waist: number
  onBody: (info: { width: number; triangles: number }) => void
}) {
  const gltf = useGLTF(url)
  const prepared = useMemo(() => prepareModel(gltf.scene, true), [gltf.scene])
  const onBodyRef = useRef(onBody)
  onBodyRef.current = onBody
  useEffect(() => {
    onBodyRef.current({ width: prepared.width, triangles: prepared.triangles })
    return () => disposeObject(prepared.object)
  }, [prepared])
  return <Fitted object={prepared.object} shoulder={shoulder} waist={waist} />
}

function Garment({
  url,
  color,
  shoulder,
  waist,
}: {
  url: string
  color: string
  shoulder: number
  waist: number
}) {
  const gltf = useGLTF(url)
  const prepared = useMemo(() => prepareModel(gltf.scene, false), [gltf.scene])
  useEffect(() => {
    tint(prepared.object, color)
  }, [color, prepared.object])
  useEffect(() => () => disposeObject(prepared.object), [prepared])
  return <Fitted object={prepared.object} shoulder={shoulder} waist={waist} />
}

function Fitted({
  object,
  shoulder,
  waist,
}: {
  object: Object3D
  shoulder: number
  waist: number
}) {
  const fitters = useMemo(() => {
    const list: Array<(nextShoulder: number, nextWaist: number) => void> = []
    object.traverse((obj) => {
      const mesh = obj as Mesh
      if (!mesh.isMesh) return
      list.push(createFitter(mesh.geometry))
    })
    return list
  }, [object])

  useLayoutEffect(() => {
    for (const fit of fitters) fit(shoulder, waist)
  }, [fitters, shoulder, waist])

  return <primitive object={object} />
}

class ModelError extends Component<{ children: ReactNode; onError: (message: string) => void }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    this.props.onError(error.message || '模型加载失败')
  }

  render() {
    if (this.state.failed) return null
    return this.props.children
  }
}

export function preloadGarments(urls: string[]) {
  for (const url of urls) useGLTF.preload(url)
}
