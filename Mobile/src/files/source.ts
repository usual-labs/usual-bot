/**
 * Where a chat's files come from: the gateway its Bot is on, or this phone's own copy of a picture
 * you just sent. Each is got once while the app runs, into a folder of its own, since two of them
 * can have the same name.
 */
import { Directory, File, Paths } from 'expo-file-system'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { extensionOf } from '@/features/files/fileKind'
import { refusalWords } from '@/features/files/fileSource'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { download } from '../phone/api'
import { copies } from '../phone/copies'

export interface FileSource {
  gatewayId: string
  isDemo: boolean
  isOnline: boolean
  /** Whose files a path names: the chat's Bot, or the member of a room who wrote it. */
  profile: string | null
  sessionId: string | null
  /** Pictures you sent, by gateway path, before the gateway has them. */
  sentImages?: ReadonlyMap<string, Blob>
  /** Gets what a path can't name: a room's file. */
  own?: () => Promise<File>
  /** Shows a picture among the chat's others. */
  openPicture: (path: string, profile: string | null) => void
  /** Shows a pile's pictures, from its first. */
  openPile: (paths: readonly string[], profile: string | null) => void
}

export const Files = createContext<FileSource | null>(null)

export type FilePhase = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; file: File } | { kind: 'failed'; message: string }

const got = new Map<string, Promise<File>>()
copies.follow(got)

/** Why a file didn't come. What gets it says no more than the gateway's status, each in its own way: Tailscale, iOS's download, the picture view. */
export function fileProblem(error: unknown): string {
  const words = describeError(error)
  const status = /\b[45]\d\d\b/.exec(words)?.[0]
  return status ? refusalWords(Number(status)) : words
}

/** Picture files you sent are still on this phone. */
export const sentPicture = (source: FileSource, path: string): File | undefined => source.sentImages?.get(path) as unknown as File | undefined

/** A file a message names, on this phone. `fresh` gets it again: a Bot writes over its own files. */
export function getFile(source: FileSource, path: string, fresh = false): Promise<File> {
  const sent = sentPicture(source, path)
  if (sent) return Promise.resolve(sent)
  if (source.own) return source.own()
  if (source.isDemo) return Promise.reject(new Error('This file isn’t in the demo.'))
  const key = `${source.gatewayId}\n${source.profile}\n${path}`
  const known = fresh ? undefined : got.get(key)
  if (known) return known
  const ms = stopwatch()
  const kind = extensionOf(path)
  const getting = load(source, path, key)
  got.set(key, getting)
  getting.then(
    (file) => watch('file.got', { kind, kb: Math.round(file.size / 1024), ms: ms() }),
    (error: unknown) => {
      got.delete(key)
      watch('problem.file', { kind, words: safeWords(error), ms: ms() })
    }
  )
  return getting
}

async function load({ gatewayId, profile, sessionId }: FileSource, path: string, key: string): Promise<File> {
  const folder = new Directory(Paths.cache, 'opened', encodeURIComponent(key).slice(-180))
  if (!folder.exists) folder.create({ intermediates: true })
  return download(gatewayId, path, profile, sessionId, new File(folder, path.split('/').at(-1) || 'File'))
}

/** The file at `path`, once it's `wanted`. */
export function useFile(path: string, wanted: boolean): { phase: FilePhase; retry: () => void } {
  const source = useContext(Files)
  const [phase, setPhase] = useState<FilePhase>({ kind: 'idle' })
  const [attempt, setAttempt] = useState(0)
  const { clearing } = useModel(copies)
  useEffect(() => {
    if (!wanted || !source) return
    let left = false
    setPhase({ kind: 'loading' })
    getFile(source, path).then(
      (file) => !left && setPhase({ kind: 'ready', file }),
      (error: unknown) => !left && setPhase({ kind: 'failed', message: fileProblem(error) })
    )
    return () => {
      left = true
    }
    // The source is made again as the chat changes; what names the file is these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, wanted, attempt, clearing, source?.gatewayId, source?.profile])
  // Back online, one that failed is asked for again.
  const isOnline = source?.isOnline ?? false
  const failedBefore = useRef(false)
  failedBefore.current = phase.kind === 'failed'
  useEffect(() => {
    if (isOnline && failedBefore.current) setAttempt((value) => value + 1)
  }, [isOnline])
  return { phase, retry: () => setAttempt((value) => value + 1) }
}
