import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import vm from 'node:vm'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BOT_DIR = path.resolve(__dirname, '..')
const BUNDLE_PATH = path.join(BOT_DIR, 'frontend', 'dist', 'bubbles.js')
const INDEX_HTML_PATH = path.join(BOT_DIR, 'frontend', 'index.html')

console.log('--- Running Tier 3: Build & Bundle Integrity Tests ---')

// ---------------------------------------------------------------------------
// 1. Programmatic Execution of node build.js
// ---------------------------------------------------------------------------
console.log('1. Testing Programmatic Execution of node build.js...')
{
  const result = execFileSync(process.execPath, ['build.js'], {
    cwd: BOT_DIR,
    encoding: 'utf-8',
    stdio: ['pipe', 'pipe', 'pipe']
  })

  assert(result.includes('frontend built'), 'Build output should confirm successful build')
  console.log('✓ Programmatic Execution of node build.js Passed (Exit Code 0)')
}

// ---------------------------------------------------------------------------
// 2. Bundle Artifact Existence & Size Verification
// ---------------------------------------------------------------------------
console.log('2. Testing Bundle Artifact Existence & Size (>100KB)...')
{
  assert(fs.existsSync(BUNDLE_PATH), `Bundle file must exist at ${BUNDLE_PATH}`)
  const stat = fs.statSync(BUNDLE_PATH)
  const sizeBytes = stat.size
  console.log(`   -> Bundle size: ${(sizeBytes / 1024).toFixed(2)} KB (${sizeBytes} bytes)`)

  assert(sizeBytes > 100 * 1024, `Bundle size (${sizeBytes} bytes) must be strictly greater than 100KB`)
  console.log('✓ Bundle Artifact Existence & Size Passed')
}

// ---------------------------------------------------------------------------
// 3. Bundle Syntax & Content Integrity
// ---------------------------------------------------------------------------
console.log('3. Testing Bundle Syntax & Core Module Embeddings...')
{
  const bundleCode = fs.readFileSync(BUNDLE_PATH, 'utf-8')

  // Verify syntactically valid JS (parse without executing browser globals)
  assert.doesNotThrow(() => {
    new vm.Script(bundleCode, { filename: 'bubbles.js' })
  }, 'Bundle must be syntactically valid JavaScript')

  // Verify key libraries & symbols are bundled
  assert(bundleCode.includes('WebGLRenderer') || bundleCode.includes('BufferGeometry'), 'Three.js must be present in bundle')
  assert(bundleCode.includes('WorldCollision') || bundleCode.includes('isSolidState'), 'Collision engine must be bundled')

  console.log('✓ Bundle Syntax & Core Module Embeddings Passed')
}

// ---------------------------------------------------------------------------
// 4. HTML DOM Structure & UI Elements Verification
// ---------------------------------------------------------------------------
console.log('4. Testing HTML DOM Structure & View Distance UI Elements...')
{
  assert(fs.existsSync(INDEX_HTML_PATH), `index.html must exist at ${INDEX_HTML_PATH}`)
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf-8')

  // Core containers
  assert(html.includes('id="viewer-canvas-slot"'), 'Canvas slot must exist')
  assert(html.includes('id="panel"'), 'Sidebar panel must exist')
  assert(html.includes('id="decision-log"'), 'Decision log must exist')
  assert(html.includes('id="chat-log"'), 'Chat log must exist')
  assert(html.includes('id="chat-form"'), 'Chat form must exist')
  assert(html.includes('src="bubbles.js"'), 'Script tag referencing bubbles.js must exist')

  // View distance UI elements
  assert(html.includes('id="btn-view-dynamic"'), 'Dynamic view button (#btn-view-dynamic) must exist in index.html')
  assert(html.includes('id="btn-view-max"'), 'Max view button (#btn-view-max) must exist in index.html')
  assert(html.includes('id="view-controls"') || html.includes('id="view-mode-badge"'), 'View controls container / badge must exist')

  console.log('✓ HTML DOM Structure & View Distance UI Elements Passed')
}

// ---------------------------------------------------------------------------
// 5. Clean Build Idempotency & Clean Distribution
// ---------------------------------------------------------------------------
console.log('5. Testing Clean Build Idempotency...')
{
  // Remove bundle and rebuild from clean state
  if (fs.existsSync(BUNDLE_PATH)) {
    fs.unlinkSync(BUNDLE_PATH)
  }
  assert(!fs.existsSync(BUNDLE_PATH), 'Bundle file should be temporarily removed')

  execFileSync(process.execPath, ['build.js'], { cwd: BOT_DIR })
  assert(fs.existsSync(BUNDLE_PATH), 'Rebuild must recreate bundle artifact')
  assert(fs.statSync(BUNDLE_PATH).size > 100 * 1024, 'Rebuilt bundle size must still exceed 100KB')

  console.log('✓ Clean Build Idempotency Passed')
}

console.log('\n=============================================')
console.log('ALL TIER 3 BUILD & BUNDLE TESTS PASSED! (5/5)')
console.log('=============================================\n')
