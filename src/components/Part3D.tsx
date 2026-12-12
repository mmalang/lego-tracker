import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { LDrawLoader } from 'three/addons/loaders/LDrawLoader.js'
import { LDrawConditionalLineMaterial } from 'three/addons/materials/LDrawConditionalLineMaterial.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { LDRAW_BASE, ldrawWrapper } from '../lib/ldraw'

/*
 * A 3D model of one part you can spin with a finger and pinch to zoom.
 * Loaded only when the 3D tab is opened, so the rest of the app stays small.
 */

type State = { kind: 'loading' } | { kind: 'ready' } | { kind: 'missing' } | { kind: 'error'; message: string }

// One loader for the whole app, so materials and part files load once.
let loaderPromise: Promise<LDrawLoader> | null = null
function getLoader(): Promise<LDrawLoader> {
  loaderPromise ??= (async () => {
    const loader = new LDrawLoader()
    loader.setConditionalLineMaterial(LDrawConditionalLineMaterial)
    loader.setPartsLibraryPath(LDRAW_BASE)
    await loader.preloadMaterials(`${LDRAW_BASE}LDConfig.ldr`)
    return loader
  })().catch((e) => {
    loaderPromise = null
    throw e
  })
  return loaderPromise
}

/** The first file name the library has, or null. */
async function findFile(candidates: string[]): Promise<string | null> {
  for (const name of candidates) {
    const res = await fetch(`${LDRAW_BASE}parts/${name}`).catch(() => null)
    if (res?.ok) return name
  }
  return null
}

export default function Part3D({ candidates, colourCode }: { candidates: string[]; colourCode: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    const el = box.current
    if (!el) return
    let stopped = false
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(el.clientWidth, el.clientHeight)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xffffff, dark ? 0x333344 : 0x999999, 2.2))
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.position.set(1, 2, 1.5)
    scene.add(sun)

    const camera = new THREE.PerspectiveCamera(40, el.clientWidth / el.clientHeight, 0.1, 10000)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.enablePan = false
    controls.autoRotate = true
    controls.autoRotateSpeed = 2
    controls.addEventListener('start', () => { controls.autoRotate = false }) // stop spinning once she takes over

    const onResize = () => {
      renderer.setSize(el.clientWidth, el.clientHeight)
      camera.aspect = el.clientWidth / el.clientHeight
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(onResize)
    ro.observe(el)

    renderer.setAnimationLoop(() => {
      controls.update()
      renderer.render(scene, camera)
    })

    ;(async () => {
      try {
        const name = await findFile(candidates)
        if (stopped) return
        if (!name) return setState({ kind: 'missing' })
        const loader = await getLoader()
        const group = await new Promise<THREE.Group>((resolve, reject) => loader.parse(ldrawWrapper(name, colourCode), resolve, reject))
        if (stopped) return
        group.rotation.x = Math.PI // LDraw's "up" is downwards
        // Centre the part and fit the camera to it.
        const bounds = new THREE.Box3().setFromObject(group)
        const centre = bounds.getCenter(new THREE.Vector3())
        const size = bounds.getSize(new THREE.Vector3()).length()
        group.position.sub(centre)
        scene.add(group)
        // Back off far enough that the whole part fits, whichever way the box is narrower.
        const vfov = THREE.MathUtils.degToRad(camera.fov)
        const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect)
        const distance = (size / 2 / Math.sin(Math.min(vfov, hfov) / 2)) * 1.05
        camera.position.copy(new THREE.Vector3(0.75, 0.6, 0.95).normalize().multiplyScalar(distance))
        camera.near = size / 100
        camera.far = size * 100
        camera.updateProjectionMatrix()
        controls.minDistance = size * 0.4
        controls.maxDistance = distance * 3
        controls.target.set(0, 0, 0)
        setState({ kind: 'ready' })
      } catch (e) {
        if (!stopped) setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
      }
    })()

    return () => {
      stopped = true
      ro.disconnect()
      renderer.setAnimationLoop(null)
      controls.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [candidates, colourCode])

  return (
    <div className="relative h-full w-full">
      <div ref={box} className="absolute inset-0 touch-none" data-testid="part-3d" data-state={state.kind} />
      {state.kind !== 'ready' && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
          {state.kind === 'loading' && <span className="animate-pulse">Loading 3D model…</span>}
          {state.kind === 'missing' && <span>There's no 3D model for this piece yet. Newer pieces are sometimes missing from the library.</span>}
          {state.kind === 'error' && <span>Couldn't load the 3D model. Check your connection and try again.</span>}
        </div>
      )}
    </div>
  )
}
