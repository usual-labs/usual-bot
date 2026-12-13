/**
 * Port of HermesKit/Chat/ChatThread+Branches.swift. A mixin of `ChatThread`.
 *
 * Which git branches a chat works in, as Hermes 1.0's `session.worktrees` lists them. Hermes says
 * nothing when a helper moves into a new checkout, so the list is read when the chat attaches, when
 * a helper starts or finishes, and when a reply ends: never on every frame. Several of those at once
 * make one read. A gateway without `session.worktrees` (Hermes 0.23) refuses it, and the list then
 * stays empty until the chat attaches again.
 */
import { GatewayRPCError } from '@/gateway/channel'
import { field, nonBlank, str } from '@/gateway/json'
import type { ChatThread } from '@/model/chat/ChatThread'

/** Who works in a checkout: the chat itself (`subagentId` absent), or a helper and what it was asked. */
export interface BranchWorker {
  subagentId?: string
  goal?: string
}

/** A git checkout this chat or one of its helpers works in. The folder is on the Hermes machine, so the page can name it but not open it. */
export interface ChatBranch {
  /** The checkout's folder on the Hermes machine. */
  path: string
  /** Absent when the checkout is detached. */
  branch?: string
  /** The main checkout this one belongs to. */
  repo: string
  workers: BranchWorker[]
}

/** How long a read waits for more of the same: a fan-out starts its helpers together. */
export const branchCheckDelayMs = 400

function trimmed(path: string): string {
  let result = path
  while (result.length > 1 && (result.endsWith('/') || result.endsWith('\\'))) result = result.slice(0, -1)
  return result
}

/** The repo's folder name, which is how people know it. */
export function repoName(branch: ChatBranch): string {
  const parts = (branch.repo === '' ? branch.path : branch.repo).split(/[/\\]/).filter(Boolean)
  return parts[parts.length - 1] ?? branch.repo
}

/** Who works in it: the chat itself, or each helper by what it was asked. */
export function branchWorkers(branch: ChatBranch): string {
  const names = branch.workers.map((worker) => (worker.subagentId === undefined ? 'This chat' : (worker.goal ?? 'A helper')))
  return names.length === 0 ? 'This chat' : names.join(', ')
}

export function branchesSummary(count: number): string {
  return `${count} branches`
}

/** Hermes lists one row per folder and lane; a folder shows once, with everyone who worked there, in the order Hermes first saw them. */
export function parseBranches(value: unknown): ChatBranch[] {
  if (!Array.isArray(value)) return []
  const order: string[] = []
  const byPath = new Map<string, ChatBranch>()
  for (const row of value) {
    const raw = nonBlank(str(field(row, 'path')))
    if (raw === undefined) continue
    const path = trimmed(raw)
    const worker: BranchWorker = {}
    const subagentId = nonBlank(str(field(row, 'subagent_id')))
    const goal = nonBlank(str(field(row, 'goal')))
    if (subagentId !== undefined) worker.subagentId = subagentId
    if (goal !== undefined) worker.goal = goal
    const known = byPath.get(path)
    if (!known) order.push(path)
    const workers = [...(known?.workers ?? [])]
    if (!workers.some((other) => other.subagentId === worker.subagentId)) workers.push(worker)
    const repo = nonBlank(str(field(row, 'repo')))
    const branch = nonBlank(str(field(row, 'branch'))) ?? known?.branch
    byPath.set(path, { path, ...(branch === undefined ? {} : { branch }), repo: repo === undefined ? (known?.repo ?? path) : trimmed(repo), workers })
  }
  return order.flatMap((path) => byPath.get(path) ?? [])
}

export class ThreadBranches {
  /** Shown once a chat works in more than one checkout. One is the folder the chat is in. */
  get showsBranches(): boolean {
    return (this as unknown as ChatThread).branches.length > 1
  }

  checkBranches(this: ChatThread) {
    const sessionId = this.sessionId
    if (this.branchesUnsupported || sessionId === null || !this.context.link()) return
    if (this.branchTimer) clearTimeout(this.branchTimer)
    const generation = ++this.branchGeneration
    this.branchTimer = setTimeout(() => {
      this.branchTimer = null
      const link = this.context.link()
      if (!link || generation !== this.branchGeneration) return
      link.request('session.worktrees', { session_id: sessionId }).then(
        (result) => {
          if (generation !== this.branchGeneration || this.sessionId !== sessionId) return
          const rows = parseBranches(field(result, 'worktrees'))
          if (JSON.stringify(rows) === JSON.stringify(this.branches)) return
          this.branches = rows
          this.update()
        },
        (error: unknown) => {
          // Anything but "no such method" leaves what the chat knew: the next reply asks again.
          if (!(error instanceof GatewayRPCError && error.code === -32601) || generation !== this.branchGeneration) return
          this.branchesUnsupported = true
          this.branches = []
          this.update()
        }
      )
    }, branchCheckDelayMs)
  }

  /** Attaching asks again, even after a refusal: Hermes may have been updated meanwhile. */
  checkBranchesOnAttach(this: ChatThread) {
    this.branchesUnsupported = false
    this.checkBranches()
  }

  /** A helper starting or finishing may have moved into a checkout of its own, and a reply's end may have left one. */
  noteBranchEvent(this: ChatThread, type: string) {
    if (type === 'subagent.start' || type === 'subagent.complete' || type === 'message.complete') this.checkBranches()
  }
}
