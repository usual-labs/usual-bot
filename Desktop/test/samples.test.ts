import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { batteryOf, lowPowerOf, sampleFields } from '../src/watch/samples.js'

const around = { battery: 78, charging: false, lowPower: false, heat: 'nominal', shown: 1, focused: true }

describe('a sample', () => {
  it('adds up every process, by kind, under the names a trial measures', () => {
    const fields = sampleFields(
      [
        { pid: 1, type: 'Browser', cpu: { percentCPUUsage: 1.24 }, memory: { workingSetSize: 100 * 1024 } },
        { pid: 2, type: 'Tab', cpu: { percentCPUUsage: 2 }, memory: { workingSetSize: 200 * 1024 } },
        { pid: 3, type: 'Tab', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 50 * 1024 } },
        { pid: 4, type: 'Utility', name: 'Usual Bot Desktop Server', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 60 * 1024 } },
        { pid: 5, type: 'Utility', name: 'Audio Service', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 20 * 1024 } }
      ],
      new Map(),
      around
    )
    assert.deepEqual(
      { memory_mb: fields.memory_mb, pages_mb: fields.pages_mb, server_mb: fields.server_mb, utility_mb: fields.utility_mb, gpu_mb: fields.gpu_mb, pages: fields.pages, cpu: fields.cpu, battery: fields.battery, heat: fields.heat },
      { memory_mb: 430, pages_mb: 250, server_mb: 60, utility_mb: 20, gpu_mb: null, pages: 2, cpu: 3.2, battery: 78, heat: 'nominal' }
    )
    assert.equal(sampleFields([], new Map(), { ...around, heat: 'unknown' }).heat, null)
  })
})

describe('a sample with the helper’s numbers', () => {
  it('takes them where there is one, as the working set leaves out the graphics', () => {
    const gpu = { pid: 7, type: 'GPU', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 90 * 1024 } }
    const page = { pid: 8, type: 'Tab', cpu: { percentCPUUsage: 0 }, memory: { workingSetSize: 50 * 1024 } }
    const fields = sampleFields([gpu, page], new Map([[7, 460]]), around)
    assert.deepEqual([fields.gpu_mb, fields.pages_mb, fields.memory_mb, fields.measured], [460, 50, 510, true])
  })
})

describe('what pmset says', () => {
  it('has the battery, and nothing on a Mac without one', () => {
    assert.deepEqual(batteryOf("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t78%; discharging; 3:10 remaining present: true"), { battery: 78, charging: false })
    assert.deepEqual(batteryOf("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged; present: true"), { battery: 100, charging: true })
    assert.deepEqual(batteryOf("Now drawing from 'AC Power'"), { battery: null, charging: null })
  })
  it('has Low Power Mode where the Mac has it', () => {
    assert.equal(lowPowerOf('System-wide power settings:\nCurrently in use:\n lowpowermode         1\n sleep 1'), true)
    assert.equal(lowPowerOf(' lowpowermode         0'), false)
    assert.equal(lowPowerOf(' sleep 1'), null)
  })
})
