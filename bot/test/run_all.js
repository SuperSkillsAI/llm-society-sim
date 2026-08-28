import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BOT_DIR = path.resolve(__dirname, '..')

const TEST_SUITES = [
  {
    tier: 'Tier 1a',
    name: 'Collision & Physics Engine',
    file: 'test/collision.test.js'
  },
  {
    tier: 'Tier 1b',
    name: 'Unit Vector & Bounding Box Math',
    file: 'test/unit_math.test.js'
  },
  {
    tier: 'Tier 2',
    name: 'Server Socket Protocol & Chunk Streaming',
    file: 'test/viewer_socket.test.js'
  },
  {
    tier: 'Tier 3',
    name: 'Build Pipeline & Bundle Integrity',
    file: 'test/build_bundle.test.js'
  },
  {
    tier: 'Tier 4',
    name: 'Headless Scene Graph & ESP Tracer E2E',
    file: 'test/scene_tracer_e2e.test.js'
  },
  {
    tier: 'Tier 5',
    name: 'Adversarial Stress & Allocation Profiling',
    file: 'test/esp_adversarial_stress.test.js'
  },
  {
    tier: 'Tier 6',
    name: 'Adversarial View Distance & Socket Fuzzing Stress',
    file: 'test/adversarial_view_distance_stress.test.js'
  }
]

console.log('===============================================================')
console.log('   llm-society-sim E2E Test Suite Runner (Tiers 1 - 4)        ')
console.log('===============================================================\n')

const results = []
const startTime = Date.now()

for (const suite of TEST_SUITES) {
  console.log(`\n>>> Executing [${suite.tier}] ${suite.name} (${suite.file})...`)
  const suiteStart = Date.now()

  const proc = spawnSync(process.execPath, [suite.file], {
    cwd: BOT_DIR,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'test' }
  })

  const durationMs = Date.now() - suiteStart
  const passed = proc.status === 0

  results.push({
    tier: suite.tier,
    name: suite.name,
    file: suite.file,
    status: passed ? 'PASSED' : 'FAILED',
    exitCode: proc.status,
    durationMs
  })

  if (!passed) {
    console.error(`\n❌ [${suite.tier}] ${suite.name} FAILED with exit code ${proc.status}`)
    console.error(`Terminating test run.\n`)
    break
  }
}

const totalDurationMs = Date.now() - startTime
const allPassed = results.length === TEST_SUITES.length && results.every(r => r.status === 'PASSED')

console.log('\n===============================================================')
console.log('                     TEST EXECUTION SUMMARY                    ')
console.log('===============================================================')
console.table(results.map(r => ({
  Tier: r.tier,
  'Suite Name': r.name,
  Status: r.status === 'PASSED' ? '✅ PASS' : '❌ FAIL',
  'Duration (ms)': `${r.durationMs}ms`
})))

console.log(`Total Elapsed Time: ${(totalDurationMs / 1000).toFixed(2)}s`)
console.log(`Suites Passed: ${results.filter(r => r.status === 'PASSED').length}/${TEST_SUITES.length}`)

if (allPassed) {
  console.log('\n===============================================================')
  console.log(`   🎉 ALL E2E TEST TIERS PASSED WITH 100% SUCCESS! (${results.length}/${TEST_SUITES.length} Suites)    `)
  console.log('===============================================================\n')
  process.exit(0)
} else {
  console.log('\n===============================================================')
  console.log('   ❌ TEST SUITE FAILURE DETECTED                             ')
  console.log('===============================================================\n')
  process.exit(1)
}
