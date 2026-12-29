import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { jobsFor } from './ci-jobs.mjs'

const every = ['types', 'tests', 'phone', 'screens', 'rest', 'install']

test('a change starts the checks that read it', () => {
  assert.deepEqual(jobsFor(['Web/src/model/app.ts']), ['types', 'tests', 'phone', 'screens', 'rest'])
  assert.deepEqual(jobsFor(['Mobile/src/chat/Frame.tsx']), ['types', 'phone', 'rest'])
  assert.deepEqual(jobsFor(['Mobile/app.json']), ['types', 'phone', 'rest', 'install'])
  assert.deepEqual(jobsFor(['Desktop/src/main.ts']), ['types', 'rest'])
  assert.deepEqual(jobsFor(['Integrations/usual-bot/push.py', 'Services/updates/src/index.js']), ['tests', 'rest'])
  // The iPhone's tests replay the recordings the brain's do.
  assert.deepEqual(jobsFor(['Web/tests/fixtures/gateway/rooms.jsonl']), ['types', 'tests', 'phone', 'rest'])
  assert.deepEqual(jobsFor(['Web/tests/model/roster.test.ts']), ['types', 'tests', 'rest'])
  assert.deepEqual(jobsFor(['scripts/release-numbers.mjs']), ['types', 'tests', 'phone', 'screens', 'rest'])
})

test('words and the Mac’s Swift start none on Linux', () => {
  assert.deepEqual(jobsFor(['README.md', 'docs/guides/releasing.md', 'Web/AGENTS.md', '.github/CODEOWNERS', '.github/workflows/release.yml', 'Desktop/helper/Sources/main.swift', '.xcode-version']), [])
})

test('what runs the checks, and a file nothing knows, start them all', () => {
  assert.deepEqual(jobsFor(['.github/workflows/ci.yml']), every)
  assert.deepEqual(jobsFor(['scripts/check.sh']), every)
  assert.deepEqual(jobsFor(['docs/agents/overview.md', 'Tools/new.ts']), every)
})

test('each is a job in the workflow, and the required one waits for them all', () => {
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  for (const job of every) assert.match(workflow, new RegExp(`\\n  ${job}:\\n[\\s\\S]*?contains\\(fromJSON\\(needs\\.changes\\.outputs\\.jobs\\), '${job}'\\)`))
  assert.match(workflow, new RegExp(`\\n  build:\\n[\\s\\S]*?needs: \\[changes, ${every.join(', ')}\\]`))
})
