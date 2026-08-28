// Real-time chunk view distance coordinator and UI controller.
// Supports Dynamic (4 chunks with atmospheric fog) and Max (16 chunks full map).
import * as THREE from 'three'

export class ViewDistanceManager {
  constructor (viewer, socket) {
    this.viewer = viewer
    this.socket = socket
    this.currentMode = 'dynamic'

    this.btnDynamic = typeof document !== 'undefined' ? document.getElementById('btn-view-dynamic') : null
    this.btnMax = typeof document !== 'undefined' ? document.getElementById('btn-view-max') : null
    this.badge = typeof document !== 'undefined' ? document.getElementById('view-mode-badge') : null

    this.initEventListeners()
    // Default to dynamic mode
    this.setMode('dynamic', false)
  }

  initEventListeners () {
    if (this.btnDynamic) {
      this.btnDynamic.addEventListener('click', () => this.setMode('dynamic'))
    }
    if (this.btnMax) {
      this.btnMax.addEventListener('click', () => this.setMode('max'))
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) {
          return
        }
        if (e.code === 'KeyV') {
          const nextMode = this.currentMode === 'max' ? 'dynamic' : 'max'
          this.setMode(nextMode)
        }
      })
    }
  }

  setMode (mode, emitSocket = true) {
    const isMax = mode === 'max' || mode === 16
    this.currentMode = isMax ? 'max' : 'dynamic'

    if (this.viewer) {
      if (this.viewer.scene) {
        if (isMax) {
          this.viewer.scene.fog = null
        } else {
          const bg = this.viewer.scene.background || 0x000000
          this.viewer.scene.fog = new THREE.Fog(bg, 35, 64)
        }
      }

      if (this.viewer.camera) {
        this.viewer.camera.far = isMax ? 1000 : 150
        this.viewer.camera.updateProjectionMatrix()
      }
    }

    if (emitSocket && this.socket) {
      const distance = isMax ? 16 : 4
      this.socket.emit('setViewDistance', distance)
    }

    this.updateUI(this.currentMode)
  }

  updateUI (mode) {
    const isMax = mode === 'max'

    if (this.btnDynamic) {
      if (!isMax) {
        this.btnDynamic.classList.add('active')
        this.btnDynamic.style.background = '#0077aa'
        this.btnDynamic.style.borderColor = '#00aaff'
        this.btnDynamic.style.color = '#fff'
      } else {
        this.btnDynamic.classList.remove('active')
        this.btnDynamic.style.background = '#222'
        this.btnDynamic.style.borderColor = '#444'
        this.btnDynamic.style.color = '#888'
      }
    }

    if (this.btnMax) {
      if (isMax) {
        this.btnMax.classList.add('active')
        this.btnMax.style.background = '#00aa77'
        this.btnMax.style.borderColor = '#00ff99'
        this.btnMax.style.color = '#fff'
      } else {
        this.btnMax.classList.remove('active')
        this.btnMax.style.background = '#222'
        this.btnMax.style.borderColor = '#444'
        this.btnMax.style.color = '#888'
      }
    }

    if (this.badge) {
      if (isMax) {
        this.badge.textContent = 'Max (16)'
        this.badge.style.background = '#00aa77'
      } else {
        this.badge.textContent = 'Dynamic (4)'
        this.badge.style.background = '#0077aa'
      }
    }
  }

  getMode () {
    return this.currentMode
  }
}
