/* global THREE */
// Shell Shockers-style third-person camera: pointer lock for aim, WASD for
// movement, camera fixed behind and above the black box player mesh.
//
// Client-side AABB collision (0.6 wide × 1.8 tall) checked against the full
// 150k-block voxel world. Smooth per-axis wall sliding and footprint ground clamping.
//
// Controls:
//   Click canvas .... enter pointer lock (aim mode)
//   Esc ............. exit pointer lock (interact with chat panel)
//   Mouse ........... look around (yaw + pitch, clamped ±85°)
//   W/S ............ walk forward / back (relative to camera facing)
//   A/D ............ strafe left / right
//   Space .......... jump
//   ArrowUp ........ ascend (fly up)
//   ArrowDown ...... descend (sink down)
//   Left Shift ..... sprint / higher jump

global.THREE = require('three')
const TWEEN = require('@tweenjs/tween.js')

const { Viewer, Entity } = require('prismarine-viewer/viewer')
const io = require('socket.io-client')

const socket = io({ path: window.location.pathname.replace(/\/$/, '') + '/socket.io' })

const renderer = new THREE.WebGLRenderer()
renderer.setPixelRatio(window.devicePixelRatio || 1)
renderer.setSize(window.innerWidth, window.innerHeight)
document.getElementById('viewer-canvas-slot').appendChild(renderer.domElement)

const viewer = new Viewer(renderer)
window.viewer = viewer // debug hook

window.addEventListener('resize', () => {
  viewer.camera.aspect = window.innerWidth / window.innerHeight
  viewer.camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

// ---------------------------------------------------------------------------
// Crosshair
// ---------------------------------------------------------------------------
const crosshair = document.createElement('div')
crosshair.style.cssText = 'position:fixed;top:50%;left:50%;width:6px;height:6px;' +
  'margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,0.8);' +
  'pointer-events:none;z-index:9999;display:none;'
document.body.appendChild(crosshair)

document.addEventListener('pointerlockchange', () => {
  crosshair.style.display = document.pointerLockElement === renderer.domElement ? 'block' : 'none'
})

const { WorldCollision } = require('./collision.js')
const collisionWorld = new WorldCollision()

let floorY = 64

socket.on('solids', (buf) => {
  collisionWorld.loadSolids(buf)
  console.log(`[collision] loaded ${collisionWorld.solids.size} solid blocks`)
})

socket.on('worldMeta', (m) => {
  if (Number.isFinite(m.floorY)) {
    floorY = m.floorY
    collisionWorld.floorY = m.floorY
  }
  if (m.spawn) {
    player.x = m.spawn.x
    player.z = m.spawn.z
    player.y = m.spawn.y
  }
  collisionWorld.haveWorld = true
})

socket.on('loadChunk', ({ x, z, chunk }) => {
  collisionWorld.addChunk(x, z, chunk)
})

socket.on('chunk', (data) => {
  if (data && data.x !== undefined && data.z !== undefined) {
    collisionWorld.addChunk(data.x, data.z, data.chunk ?? data)
  }
})

socket.on('unloadChunk', ({ x, z }) => {
  collisionWorld.removeChunk(x, z)
})

socket.on('blockUpdate', ({ pos, stateId }) => {
  collisionWorld.setBlockUpdate(pos, stateId)
})

// ---------------------------------------------------------------------------
// AABB collision & player dimensions
// ---------------------------------------------------------------------------
const PW = 0.3    // player half-width (0.6 wide)
const PH = 1.8    // player height
const MAX_STEP = 0.6 // auto-step height for smooth traversal over slabs/steps

// ---------------------------------------------------------------------------
// Player state
// ---------------------------------------------------------------------------
const player = {
  x: -52, y: 64, z: 36,
  yaw: Math.PI * 0.75, pitch: 0,
  vy: 0,
  onGround: true
}

const CAM_OFFSET_BACK = 4
const CAM_OFFSET_UP = 1.8
const LOOK_AHEAD = 10
const WALK_SPEED = 8
const SPEED_MULT = 2.0
const GRAVITY = 30
const MAX_FALL = 40
const JUMP_V = 9
const JUMP_V_HACK = 14
const FLY_SPEED = 10
const EYE = 1.5
const PITCH_LIMIT = 85 * Math.PI / 180

// Avatar mesh: solid black box with a white nose direction indicator
const avatar = new THREE.Group()
const body = new THREE.Mesh(
  new THREE.BoxGeometry(0.6, 1.8, 0.6),
  new THREE.MeshBasicMaterial({ color: 0x111111 }) // Black block
)
body.position.y = 0.9
const nose = new THREE.Mesh(
  new THREE.BoxGeometry(0.25, 0.25, 0.3),
  new THREE.MeshBasicMaterial({ color: 0xffffff }) // White nose
)
nose.position.set(0, 1.2, 0.42)
avatar.add(body, nose)
viewer.scene.add(avatar)

function forwardVec (yaw) { return { x: Math.sin(yaw), z: Math.cos(yaw) } }
function rightVec (yaw) { return { x: Math.cos(yaw), z: -Math.sin(yaw) } }

// ---------------------------------------------------------------------------
// Input: pointer lock + WASD
// ---------------------------------------------------------------------------
const keys = new Set()
const MOVE_CODES = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ShiftLeft', 'ArrowUp', 'ArrowDown'])
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return
  if (MOVE_CODES.has(e.code)) { keys.add(e.code); e.preventDefault() }
})
window.addEventListener('keyup', (e) => { keys.delete(e.code) })
window.addEventListener('blur', () => keys.clear())

const MOUSE_SENS = 0.003
renderer.domElement.addEventListener('click', () => {
  renderer.domElement.requestPointerLock()
})

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return
  player.yaw -= e.movementX * MOUSE_SENS
  player.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, player.pitch - e.movementY * MOUSE_SENS))
})

// ---------------------------------------------------------------------------
// Physics + camera with AABB collision (Runs client-side at full 60 FPS)
// ---------------------------------------------------------------------------
let lastMoveSent = 0

function tryMoveAxis (axis, delta) {
  if (delta === 0) return

  const maxSubStep = 0.2
  const steps = Math.ceil(Math.abs(delta) / maxSubStep)
  const stepDelta = delta / steps

  for (let s = 0; s < steps; s++) {
    const targetX = axis === 'x' ? player.x + stepDelta : player.x
    const targetZ = axis === 'z' ? player.z + stepDelta : player.z

    // 1. Direct move at current elevation
    if (!collisionWorld.collidesAt(targetX, player.y, targetZ, PW, PH)) {
      if (axis === 'x') player.x = targetX
      if (axis === 'z') player.z = targetZ
    } else if (player.onGround) {
      // 2. Auto-step up over stairs/slabs/terrain transitions (up to MAX_STEP)
      let stepped = false
      for (let step = 0.05; step <= MAX_STEP + 1e-4; step += 0.05) {
        const stepY = player.y + step
        // Ensure headroom above current position
        if (collisionWorld.collidesAt(player.x, stepY, player.z, PW, PH)) break
        // Check if target is clear at stepped height
        if (!collisionWorld.collidesAt(targetX, stepY, targetZ, PW, PH)) {
          const g = collisionWorld.groundBelow(targetX, stepY + 0.05, targetZ, 4, PW)
          if (g !== null && g > player.y && g <= player.y + MAX_STEP + 1e-4) {
            if (!collisionWorld.collidesAt(targetX, g, targetZ, PW, PH)) {
              if (axis === 'x') player.x = targetX
              if (axis === 'z') player.z = targetZ
              player.y = g
              stepped = true
              break
            }
          }
        }
      }
      if (!stepped) break
    } else {
      break
    }

    // 3. Smooth step-down when walking over downward steps/slopes while on ground
    if (player.onGround && player.vy <= 0) {
      const g = collisionWorld.groundBelow(player.x, player.y + 0.05, player.z, 2, PW)
      if (g !== null && g < player.y && g >= player.y - MAX_STEP) {
        if (!collisionWorld.collidesAt(player.x, g, player.z, PW, PH)) {
          player.y = g
        }
      }
    }
  }
}

function updatePlayer (dt) {
  if (!collisionWorld.haveWorld) return

  const leftShift = keys.has('ShiftLeft')
  const ascend = keys.has('ArrowUp')
  const descend = keys.has('ArrowDown')

  // --- horizontal movement: WASD relative to camera facing ---
  const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0)
  const strafe = (keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0)
  const f = forwardVec(player.yaw)
  const r = rightVec(player.yaw)
  const speed = WALK_SPEED * (leftShift ? SPEED_MULT : 1)
  let mx = (f.x * fwd + r.x * strafe)
  let mz = (f.z * fwd + r.z * strafe)
  const mlen = Math.hypot(mx, mz)
  if (mlen > 0) {
    mx = mx / mlen * speed * dt
    mz = mz / mlen * speed * dt
    // Per-axis AABB resolution with smooth wall sliding & auto-step
    tryMoveAxis('x', mx)
    tryMoveAxis('z', mz)
  }

  // --- vertical ---
  if (ascend || descend) {
    // Administrative noclip fly up / descend
    const vDir = (ascend ? 1 : 0) - (descend ? 1 : 0)
    player.y += vDir * FLY_SPEED * dt
    player.vy = 0
    player.onGround = false
  } else {
    // Gravity & Ground Clamping
    if (keys.has('Space') && player.onGround) {
      player.vy = leftShift ? JUMP_V_HACK : JUMP_V
      player.onGround = false
    }
    if (!player.onGround) {
      player.vy = Math.max(-MAX_FALL, player.vy - GRAVITY * dt)
    }
    const ny = player.y + player.vy * dt

    if (player.vy <= 0) {
      // Falling / gravity
      const fallDist = Math.max(2.0, (player.y - ny) + 0.5)
      const ground = collisionWorld.groundBelow(player.x, player.y + 0.05, player.z, fallDist, PW)
      if (ground !== null && player.y >= ground - 0.05 && ny <= ground) {
        // Landing on solid ground voxel from above
        player.y = ground
        player.vy = 0
        player.onGround = true
      } else if (!collisionWorld.hasChunk(player.x, player.z) && floorY !== null && player.y >= floorY - 0.05 && ny <= floorY) {
        // Safety landing fallback only if chunks have not loaded at player's location
        player.y = floorY
        player.vy = 0
        player.onGround = true
      } else {
        // In freefall or subterranean void / cave
        player.y = ny
        player.onGround = false
      }
    } else {
      // Rising / jumping
      const ceil = collisionWorld.ceilingContact(player.x, player.y, ny, player.z, PW, PH)
      if (ceil !== null || collisionWorld.collidesAt(player.x, ny, player.z, PW, PH)) {
        player.vy = 0
        if (ceil !== null) {
          player.y = Math.min(ny, ceil - PH)
        } else {
          const ceilBY = Math.floor(ny + PH - 1e-5)
          player.y = Math.min(ny, ceilBY - PH)
        }
      } else {
        player.y = ny
      }
    }
  }

  // --- sync avatar mesh ---
  avatar.position.set(player.x, player.y, player.z)
  avatar.rotation.y = player.yaw

  // --- third-person camera: fixed offset behind and above the player ---
  const cp = Math.cos(player.pitch)
  const sp = Math.sin(player.pitch)
  const cam = viewer.camera
  cam.position.set(
    player.x - f.x * CAM_OFFSET_BACK * cp,
    player.y + CAM_OFFSET_UP - sp * CAM_OFFSET_BACK,
    player.z - f.z * CAM_OFFSET_BACK * cp
  )
  cam.lookAt(
    player.x + f.x * LOOK_AHEAD * cp,
    player.y + EYE + sp * LOOK_AHEAD,
    player.z + f.z * LOOK_AHEAD * cp
  )

  // Stream position back so chunk loading and bot proximity spawning track us
  const now = performance.now()
  if (now - lastMoveSent > 120) {
    lastMoveSent = now
    socket.emit('spectatorMove', { x: player.x, y: player.y, z: player.z })
  }
}

const entityPrevPositions = new Map()

function animateEntityLimbs (dt) {
  const entities = viewer.entities ? viewer.entities.entities : null
  if (!entities) return

  for (const id in entities) {
    const obj = entities[id]
    if (!obj || !obj.position) continue

    let record = entityPrevPositions.get(obj)
    if (!record) {
      record = { x: obj.position.x, y: obj.position.y, z: obj.position.z, phase: Math.random() * Math.PI * 2, swing: 0 }
      entityPrevPositions.set(obj, record)
    }

    const dx = obj.position.x - record.x
    const dz = obj.position.z - record.z
    const distSq = dx * dx + dz * dz
    const isMoving = distSq > 0.00005

    if (isMoving) {
      const speed = Math.min(8, Math.sqrt(distSq) / Math.max(0.016, dt))
      record.phase += dt * speed * 6.0
      record.swing = Math.min(0.6, record.swing + dt * 4.0)
    } else {
      record.swing = Math.max(0, record.swing - dt * 4.0)
    }

    record.x = obj.position.x
    record.y = obj.position.y
    record.z = obj.position.z

    const legSwing = Math.sin(record.phase) * record.swing
    const armSwing = Math.sin(record.phase) * record.swing

    obj.traverse((child) => {
      if (child.isBone) {
        if (child.name === 'rightLeg') child.rotation.x = legSwing
        if (child.name === 'leftLeg') child.rotation.x = -legSwing
        if (child.name === 'rightArm') child.rotation.x = -armSwing
        if (child.name === 'leftArm') child.rotation.x = armSwing
      }
    })
  }
}

const { EspTracer } = require('./espTracer.js')
const { ViewDistanceManager } = require('./viewDistance.js')
const { TranscriptViewer } = require('./transcriptViewer.js')

// Quick-Chat overlay helper
const quickChatHud = document.getElementById('quick-chat-hud')
const quickChatInput = document.getElementById('quick-chat-input')
const quickChatForm = document.getElementById('quick-chat-form')

function openQuickChat () {
  if (!quickChatHud || !quickChatInput) return
  quickChatHud.style.display = 'block'
  if (document.pointerLockElement) document.exitPointerLock()
  setTimeout(() => quickChatInput.focus(), 50)
}

function closeQuickChat () {
  if (!quickChatHud || !quickChatInput) return
  quickChatHud.style.display = 'none'
  quickChatInput.value = ''
  renderer.domElement.requestPointerLock()
}

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') {
    if (e.code === 'Escape') {
      if (quickChatHud && quickChatHud.style.display === 'block') closeQuickChat()
      else e.target.blur()
    }
    return
  }
  if (e.code === 'KeyT' || e.code === 'Enter') {
    e.preventDefault()
    openQuickChat()
  }
})

const usernameToId = {}
socket.on('entity', (e) => { if (e.username) usernameToId[e.username] = e.id })

let anchorUsername = null
let anchorMesh = null
socket.on('anchorUsername', (name) => { anchorUsername = name })

function getAgent1Target () {
  if (anchorUsername === 'Agent_1' && anchorMesh && anchorMesh.position) {
    return anchorMesh.position
  }
  if (usernameToId['Agent_1'] !== undefined && viewer.entities && viewer.entities.entities) {
    const ent = viewer.entities.entities[usernameToId['Agent_1']]
    if (ent && ent.position) return ent.position
  }
  if (viewer.entities && viewer.entities.entities) {
    for (const id in viewer.entities.entities) {
      const ent = viewer.entities.entities[id]
      if (ent && (ent.username === 'Agent_1' || ent.name === 'Agent_1') && ent.position) {
        return ent.position
      }
    }
  }
  return null
}

const espTracer = new EspTracer(viewer, player, getAgent1Target)
const viewDistanceManager = new ViewDistanceManager(viewer, socket)

let prev = performance.now()
function tick () {
  const now = performance.now()
  const dt = Math.min(0.05, (now - prev) / 1000)
  prev = now
  updatePlayer(dt)
  viewer.update()
  animateEntityLimbs(dt)
  espTracer.update()
  renderer.render(viewer.scene, viewer.camera)
}
function frame () { window.requestAnimationFrame(frame); tick() }
frame()
setInterval(() => { if (document.hidden) tick() }, 33)

window.__player = player
window.__collision = collisionWorld
window.__espTracer = espTracer
window.__viewDistance = viewDistanceManager
window.__stepDt = (dt) => updatePlayer(dt)

function makeBubbleTexture (text) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.font = '28px sans-serif'
  const lines = wrapText(ctx, text, 470)
  const lineHeight = 34
  const boxHeight = Math.min(128, lines.length * lineHeight + 24)
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  roundRect(ctx, 4, 4, 504, boxHeight - 8, 14)
  ctx.fill()
  ctx.fillStyle = '#111'
  ctx.textBaseline = 'top'
  lines.forEach((line, i) => ctx.fillText(line, 18, 16 + i * lineHeight))
  const tex = new THREE.Texture(canvas)
  tex.needsUpdate = true
  return tex
}

function wrapText (ctx, text, maxWidth) {
  const words = text.split(' ')
  const lines = []
  let line = ''
  for (const w of words) {
    const test = line ? line + ' ' + w : w
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w } else { line = test }
  }
  if (line) lines.push(line)
  return lines.slice(0, 3)
}

function roundRect (ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

const bubbles = {}

function showBubble (username, text) {
  logChat(username, text)
  const mesh = username === anchorUsername ? anchorMesh : viewer.entities?.entities?.[usernameToId[username]]
  if (!mesh) return
  if (bubbles[username]) {
    if (bubbles[username].sprite.material.map) bubbles[username].sprite.material.map.dispose()
    bubbles[username].sprite.material.dispose()
    mesh.remove(bubbles[username].sprite)
    clearTimeout(bubbles[username].timeout)
  }
  const tex = makeBubbleTexture(text)
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: true })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(2, 0.5, 1)
  sprite.position.y += 2.4
  mesh.add(sprite)
  const timeout = setTimeout(() => {
    if (sprite.material.map) sprite.material.map.dispose()
    sprite.material.dispose()
    mesh.remove(sprite)
    delete bubbles[username]
  }, 8000)
  bubbles[username] = { sprite, timeout }
}

socket.on('version', (version) => {
  if (!viewer.setVersion(version)) return false
  viewer.listen(socket)

  socket.on('position', ({ pos, addMesh }) => {
    if (!addMesh) return
    if (!anchorMesh) {
      anchorMesh = new Entity('1.16.4', 'player', viewer.scene).mesh
      viewer.scene.add(anchorMesh)
    }
    new TWEEN.Tween(anchorMesh.position).to({ x: pos.x, y: pos.y, z: pos.z }, 50).start()
  })
})

// ---------------------------------------------------------------------------
// Chat bridge & Cognitive Transcript (Unified Socket.IO Architecture)
// ---------------------------------------------------------------------------
const transcriptContainer = document.getElementById('transcript-container')
const thinkingStatusEl = document.getElementById('thinking-status')
const transcriptViewer = new TranscriptViewer(transcriptContainer, thinkingStatusEl)

// Socket.IO event listeners for unified single-port communication
socket.on('decisionHistory', (history) => {
  if (Array.isArray(history)) {
    history.forEach((d) => transcriptViewer.addDecision(d))
  }
})
socket.on('speak', (data) => showBubble(data.agent, data.text))
socket.on('decision', (data) => transcriptViewer.addDecision(data))
socket.on('thinking', (data) => transcriptViewer.setThinking(data.agent, data.active))

// Optional legacy ws bridge fallback for localhost (wrapped safely to prevent HTTPS DOMException)
let chatWs = null
try {
  if (window.location.protocol === 'http:') {
    const CHAT_WS_PORT = window.CHAT_WS_PORT || 3001
    chatWs = new WebSocket(`ws://${window.location.hostname}:${CHAT_WS_PORT}`)
    chatWs.addEventListener('message', (ev) => {
      try {
        const data = JSON.parse(ev.data)
        if (data.type === 'speak') showBubble(data.agent, data.text)
        if (data.type === 'decision') transcriptViewer.addDecision(data)
        if (data.type === 'thinking') transcriptViewer.setThinking(data.agent, data.active)
      } catch (err) {
        console.error('[ws message error]', err)
      }
    })
  }
} catch (e) {
  console.warn('[ws fallback disabled]', e)
}

// Tab Switcher (Transcript Log vs Chat History)
const tabTranscript = document.getElementById('tab-transcript')
const tabChat = document.getElementById('tab-chat')
const chatLogEl = document.getElementById('chat-log')

if (tabTranscript && tabChat && transcriptContainer && chatLogEl) {
  tabTranscript.addEventListener('click', () => {
    tabTranscript.classList.add('active')
    tabChat.classList.remove('active')
    transcriptContainer.style.display = 'flex'
    chatLogEl.style.display = 'none'
  })
  tabChat.addEventListener('click', () => {
    tabChat.classList.add('active')
    tabTranscript.classList.remove('active')
    chatLogEl.style.display = 'flex'
    transcriptContainer.style.display = 'none'
  })
}

function logChat (agent, text) {
  const el = document.getElementById('chat-log')
  if (!el) return
  const row = document.createElement('div')
  row.className = 'chat-row'
  row.innerHTML = `<strong>${escapeHtml(agent)}:</strong> ${escapeHtml(text)}`
  el.appendChild(row)
  el.scrollTop = el.scrollHeight
}

function escapeHtml (s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

function sendPlayerMessage (payload) {
  try {
    socket.emit('playerChat', payload)
  } catch (_) {}
  try {
    if (chatWs && chatWs.readyState === 1) chatWs.send(JSON.stringify(payload))
  } catch (_) {}
}

// Side-panel chat form
const form = document.getElementById('chat-form')
const select = document.getElementById('chat-target')
const input = document.getElementById('chat-input')
if (form && input && select) {
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const text = input.value.trim()
    if (!text) return
    const payload = {
      target: select.value,
      text,
      playerPos: { x: player.x, y: player.y, z: player.z }
    }
    sendPlayerMessage(payload)
    logChat('You → ' + select.value, text)
    input.value = ''
  })
}

// Quick-chat center overlay form
if (quickChatForm && quickChatInput) {
  quickChatForm.addEventListener('submit', (e) => {
    e.preventDefault()
    const text = quickChatInput.value.trim()
    if (!text) return
    const payload = {
      target: 'Agent_1',
      text,
      playerPos: { x: player.x, y: player.y, z: player.z }
    }
    sendPlayerMessage(payload)
    logChat('You → Agent_1', text)
    closeQuickChat()
  })
}
