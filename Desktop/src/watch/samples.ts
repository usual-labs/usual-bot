import type { WatchFields } from '../../../Web/src/model/watch/watch.js'

/** What `app.getAppMetrics()` says of one process, as far as a sample needs it. */
export interface Metric {
  pid: number
  type: string
  name?: string | undefined
  serviceName?: string | undefined
  cpu: { percentCPUUsage: number }
  /** In KB. */
  memory: { workingSetSize: number; privateBytes?: number }
}

/** `Tab` is what Chromium calls a page. The app's server is a utility process with our name on it. */
function kindOf(metric: Metric): string {
  if (metric.type === 'Browser') return 'main'
  if (metric.type === 'Tab') return 'pages'
  if (metric.type === 'GPU') return 'gpu'
  if (metric.type === 'Utility') return /server/i.test(metric.name ?? metric.serviceName ?? '') ? 'server' : 'utility'
  return 'other'
}

/**
 * One `sample` line: the whole app's memory and each kind of process's, and the processor since the
 * last sample, in percent of one core. `memory_mb`, `battery` and `heat` are the names
 * Web/src/model/watch/trials.ts measures by. `footprints` is Activity Monitor's Memory by process, from
 * the helper; without it the working set, which leaves out most of the graphics and counts what
 * processes share more than once.
 */
export function sampleFields(metrics: readonly Metric[], footprints: ReadonlyMap<number, number>, around: { battery: number | null; charging: boolean | null; lowPower: boolean | null; heat: string; shown: number; focused: boolean }): WatchFields {
  const memory = new Map<string, number>()
  let cpu = 0
  let pages = 0
  let total = 0
  for (const metric of metrics) {
    const kind = kindOf(metric)
    const size = footprints.get(metric.pid) || metric.memory.workingSetSize / 1024
    memory.set(kind, (memory.get(kind) ?? 0) + size)
    total += size
    cpu += metric.cpu.percentCPUUsage
    if (kind === 'pages') pages++
  }
  const of = (kind: string) => (memory.has(kind) ? Math.round(memory.get(kind)!) : null)
  return {
    memory_mb: Math.round(total),
    main_mb: of('main'),
    pages_mb: of('pages'),
    gpu_mb: of('gpu'),
    server_mb: of('server'),
    utility_mb: of('utility'),
    measured: footprints.size > 0,
    pages,
    processes: metrics.length,
    cpu: Math.round(cpu * 10) / 10,
    battery: around.battery,
    charging: around.charging,
    low_power: around.lowPower,
    heat: around.heat === 'unknown' ? null : around.heat,
    windows: around.shown,
    in_front: around.focused
  }
}

/** `pmset -g batt`: the percent, and whether it's on the charger. A Mac without a battery has neither. */
export function batteryOf(text: string): { battery: number | null; charging: boolean | null } {
  const percent = /(\d{1,3})%/.exec(text)
  if (!percent) return { battery: null, charging: null }
  return { battery: Math.min(100, Number(percent[1])), charging: /'AC Power'/.test(text) }
}

/** `pmset -g`: Low Power Mode, which Electron has no call for. */
export function lowPowerOf(text: string): boolean | null {
  const mode = /^\s*lowpowermode\s+(\d)/m.exec(text)
  return mode ? mode[1] === '1' : null
}
