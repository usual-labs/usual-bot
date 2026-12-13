// The CPU a process and everything it started (Electron's GPU, renderer and server processes) use
// over a few seconds, as a share of one core: from `ps`'s CPU time, not its decaying %CPU.
import { execFileSync } from 'node:child_process'

/** `ps` time ("1:02.34", "1-02:03:04" or "02:03:04.56") in seconds. */
export function seconds(time) {
  const [days, rest] = time.includes('-') ? time.split('-') : ['0', time]
  return rest.split(':').reduce((total, part) => total * 60 + Number(part), 0) + Number(days) * 86_400
}

function tree(root) {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,time=,comm='], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((line) => {
      const [pid, ppid, time, ...command] = line.trim().split(/\s+/)
      return { pid: Number(pid), ppid: Number(ppid), cpu: seconds(time), name: command.join(' ').split('/').pop() }
    })
  const inside = new Set([root])
  for (let grew = true; grew; ) {
    grew = false
    for (const row of rows) {
      if (inside.has(row.pid) || !inside.has(row.ppid)) continue
      inside.add(row.pid)
      grew = true
    }
  }
  return rows.filter((row) => inside.has(row.pid))
}

/** Each process's and the total share of a core over `ms`. */
export async function cpuOver(root, ms) {
  const before = new Map(tree(root).map((row) => [row.pid, row.cpu]))
  await new Promise((resolve) => setTimeout(resolve, ms))
  const after = tree(root)
  const each = after.map((row) => ({ name: row.name, pid: row.pid, percent: ((row.cpu - (before.get(row.pid) ?? row.cpu)) / (ms / 1000)) * 100 }))
  return { total: each.reduce((sum, row) => sum + row.percent, 0), each }
}
