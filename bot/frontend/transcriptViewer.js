// transcriptViewer.js: Claude Code-style live cognitive transcript inspector for AI Agents

export class TranscriptViewer {
  constructor(containerEl, statusEl = null) {
    this.container = containerEl
    this.statusEl = statusEl
    this.steps = []
    this.isPaused = false
    this.maxSteps = 80
  }

  setThinking(agent, isThinking) {
    if (this.statusEl) {
      if (isThinking) {
        this.statusEl.innerHTML = `<span class="thinking-pulse">🧠 ${escapeHtml(agent)} is thinking...</span>`
        this.statusEl.style.display = 'block'
      } else {
        this.statusEl.innerHTML = ''
        this.statusEl.style.display = 'none'
      }
    }
  }

  addDecision(d) {
    this.steps.push(d)
    if (this.steps.length > this.maxSteps) {
      this.steps.shift()
    }
    this.renderStep(d)
  }

  renderStep(d) {
    if (!this.container) return

    const card = document.createElement('div')
    card.className = 'transcript-card'
    const stepId = 'step-' + (d.t || Date.now()) + '-' + Math.floor(Math.random() * 1000)
    card.id = stepId

    const timeStr = d.t ? new Date(d.t).toLocaleTimeString() : new Date().toLocaleTimeString()
    const latency = d.latency_ms ? `${d.latency_ms}ms` : 'fast'
    const modelName = d.model ? d.model.split('/').pop() : (d.source || 'neural')
    const goalColorClass = `goal-${d.goal || 'wander'}`

    const buildCount = Array.isArray(d.buildActions) ? d.buildActions.length : 0
    const hasContext = Boolean(d.contextSnapshot)

    card.innerHTML = `
      <div class="transcript-header">
        <div class="header-left">
          <span class="step-agent">${escapeHtml(d.agent || 'Agent')}</span>
          <span class="step-time">${timeStr}</span>
          <span class="badge badge-latency">${latency}</span>
          <span class="badge badge-model">${escapeHtml(modelName)}</span>
        </div>
        <div class="header-right">
          <span class="badge ${goalColorClass}">${escapeHtml((d.goal || 'ACTION').toUpperCase())}</span>
        </div>
      </div>

      <div class="transcript-reason">
        <strong>💭 Thought:</strong> ${escapeHtml(d.reason || 'Autonomous exploration')}
      </div>

      ${d.say ? `
        <div class="transcript-say">
          <strong>💬 Spoke:</strong> "${escapeHtml(d.say)}"
        </div>
      ` : ''}

      ${buildCount > 0 ? `
        <div class="transcript-tools">
          <div class="tools-title">🛠️ Executed Actions (${buildCount} block${buildCount > 1 ? 's' : ''}):</div>
          <div class="tools-list">
            ${d.buildActions.map(b => `<div class="tool-item">► <code>setblock(${escapeHtml(b.block)}, ${b.x}, ${b.y}, ${b.z})</code></div>`).join('')}
          </div>
        </div>
      ` : ''}

      <div class="transcript-expandable">
        <button class="btn-inspect" type="button">🔍 Inspect Context & Prompts</button>
        <div class="inspect-details" style="display: none;">
          ${hasContext ? `
            <div class="context-grid">
              <div><strong>Position:</strong> (${d.contextSnapshot.position?.x ?? '?'}, ${d.contextSnapshot.position?.y ?? '?'}, ${d.contextSnapshot.position?.z ?? '?'})</div>
              <div><strong>Health:</strong> ${d.contextSnapshot.health ?? 20}/20</div>
              <div><strong>Nearby Solids:</strong> ${d.contextSnapshot.nearbyBlocksCount ?? 0} scanned</div>
              <div><strong>Buildable Air:</strong> ${d.contextSnapshot.nearbyAirCount ?? 0} targets</div>
              ${d.contextSnapshot.incomingMessage ? `<div class="incoming-alert">🚨 <strong>Human Msg:</strong> "${escapeHtml(d.contextSnapshot.incomingMessage)}"</div>` : ''}
            </div>
          ` : ''}
          ${d.rawPrompt ? `
            <div class="prompt-view">
              <strong>Ingested Prompt Context:</strong>
              <pre>${escapeHtml(d.rawPrompt)}</pre>
            </div>
          ` : ''}
          ${d.rawResponse ? `
            <div class="response-view">
              <strong>Raw Model Completion:</strong>
              <pre>${escapeHtml(d.rawResponse)}</pre>
            </div>
          ` : ''}
        </div>
      </div>
    `

    const inspectBtn = card.querySelector('.btn-inspect')
    const detailsDiv = card.querySelector('.inspect-details')
    if (inspectBtn && detailsDiv) {
      inspectBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        const isOpen = detailsDiv.style.display !== 'none'
        detailsDiv.style.display = isOpen ? 'none' : 'block'
        inspectBtn.textContent = isOpen ? '🔍 Inspect Context & Prompts' : '🔼 Collapse Details'
      })
    }

    this.container.appendChild(card)

    while (this.container.children.length > this.maxSteps) {
      this.container.removeChild(this.container.firstChild)
    }

    if (!this.isPaused) {
      this.container.scrollTop = this.container.scrollHeight
    }
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]))
}
