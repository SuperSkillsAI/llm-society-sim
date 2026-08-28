// Shell Shockers-style 3D ESP Tracer Line & Head Beacon for Agent_1.
// Connects player's avatar body directly to Agent_1 in real-time.
// Unoccluded neon rendering through walls, terrain, and at long distances.
import * as THREE from 'three'

export class EspTracer {
  constructor (viewer, player, getTargetFn) {
    this.viewer = viewer
    this.player = player
    this.getTargetFn = getTargetFn

    // 1. Live 3D Line Geometry & Buffer
    this.linePositions = new Float32Array(6) // [srcX, srcY, srcZ, dstX, dstY, dstZ]
    this.lineGeometry = new THREE.BufferGeometry()
    this.linePosAttr = new THREE.BufferAttribute(this.linePositions, 3)
    if (THREE.DynamicDrawUsage) {
      this.linePosAttr.setUsage(THREE.DynamicDrawUsage)
    }
    this.lineGeometry.setAttribute('position', this.linePosAttr)

    this.lineMaterial = new THREE.LineBasicMaterial({
      color: 0x00ffff,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.9,
      linewidth: 2
    })
    this.line = new THREE.Line(this.lineGeometry, this.lineMaterial)
    this.line.renderOrder = 99999
    this.line.frustumCulled = false
    this.line.visible = false

    // 2. Thick 3D Laser Beam Mesh (Cylinder)
    this.beamGeometry = new THREE.CylinderGeometry(0.035, 0.035, 1, 8)
    this.beamMaterial = new THREE.MeshBasicMaterial({
      color: 0x00ffff,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.75
    })
    this.beam = new THREE.Mesh(this.beamGeometry, this.beamMaterial)
    this.beam.renderOrder = 99999
    this.beam.frustumCulled = false
    this.beam.visible = false

    // 3. Head Beacon Sphere
    this.beaconGeometry = new THREE.SphereGeometry(0.2, 8, 8)
    this.beaconMaterial = new THREE.MeshBasicMaterial({
      color: 0x00ffff,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.85
    })
    this.beacon = new THREE.Mesh(this.beaconGeometry, this.beaconMaterial)
    this.beacon.renderOrder = 99999
    this.beacon.frustumCulled = false
    this.beacon.visible = false

    // Add objects to the scene
    if (viewer && viewer.scene) {
      viewer.scene.add(this.line)
      viewer.scene.add(this.beam)
      viewer.scene.add(this.beacon)
    }

    // Zero-allocation scratch variables for animation loop
    this._srcVec = new THREE.Vector3()
    this._dstVec = new THREE.Vector3()
    this._midVec = new THREE.Vector3()
    this._dirVec = new THREE.Vector3()
    this._yAxis = new THREE.Vector3(0, 1, 0)
    this._quat = new THREE.Quaternion()
  }

  update () {
    const targetPos = this.getTargetFn ? this.getTargetFn() : null
    if (!targetPos || !Number.isFinite(targetPos.x) || !Number.isFinite(targetPos.y) || !Number.isFinite(targetPos.z)) {
      this.line.visible = false
      this.beam.visible = false
      this.beacon.visible = false
      return
    }

    const srcX = this.player.x
    const srcY = this.player.y + 0.9
    const srcZ = this.player.z

    const dstX = targetPos.x
    const dstY = targetPos.y + 0.9
    const dstZ = targetPos.z

    // Update Line endpoints
    this.linePositions[0] = srcX
    this.linePositions[1] = srcY
    this.linePositions[2] = srcZ
    this.linePositions[3] = dstX
    this.linePositions[4] = dstY
    this.linePositions[5] = dstZ
    this.linePosAttr.needsUpdate = true

    // Update 3D Beam Cylinder
    this._srcVec.set(srcX, srcY, srcZ)
    this._dstVec.set(dstX, dstY, dstZ)
    const dist = this._srcVec.distanceTo(this._dstVec)

    if (dist > 0.001) {
      this._midVec.addVectors(this._srcVec, this._dstVec).multiplyScalar(0.5)
      this._dirVec.subVectors(this._dstVec, this._srcVec).normalize()
      this._quat.setFromUnitVectors(this._yAxis, this._dirVec)

      this.beam.position.copy(this._midVec)
      this.beam.quaternion.copy(this._quat)
      this.beam.scale.set(1, dist, 1)
      this.beam.visible = true
    } else {
      this.beam.visible = false
    }

    // Update Head Beacon position (head level: y + 1.8)
    this.beacon.position.set(dstX, targetPos.y + 1.8, dstZ)

    this.line.visible = true
    this.beacon.visible = true
  }

  dispose () {
    if (this.viewer && this.viewer.scene) {
      this.viewer.scene.remove(this.line)
      this.viewer.scene.remove(this.beam)
      this.viewer.scene.remove(this.beacon)
    }
    this.lineGeometry.dispose()
    this.lineMaterial.dispose()
    this.beamGeometry.dispose()
    this.beamMaterial.dispose()
    this.beaconGeometry.dispose()
    this.beaconMaterial.dispose()
  }
}
