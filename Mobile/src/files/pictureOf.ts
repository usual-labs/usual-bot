/** Where the picture view takes a picture from: it loads the gateway's by itself, and keeps them. */
import { useContext, useEffect, useRef, useState } from 'react'
import { describeError } from '@/gateway/errors'
import { safeWords, watch } from '@/model/watch/watch'
import { pictureSource } from '../phone/api'
import { Files, type FileSource, sentPicture } from './source'

export interface PictureSource {
  uri: string
  headers: Record<string, string>
}

export async function pictureOf(source: FileSource, path: string, profile = source.profile): Promise<PictureSource> {
  const sent = sentPicture(source, path)
  if (sent) return { uri: sent.uri, headers: {} }
  if (source.isDemo) throw new Error('This picture isn’t in the demo.')
  return pictureSource(source.gatewayId, path, profile, source.sessionId)
}

export function usePicture(path: string, profile?: string | null): { picture: PictureSource | null; problem: string | null; failed: (why: string) => void; retry: () => void } {
  const source = useContext(Files)
  const [found, setFound] = useState<{ picture: PictureSource | null; problem: string | null }>({ picture: null, problem: null })
  const [attempt, setAttempt] = useState(0)
  const isOnline = source?.isOnline ?? false
  useEffect(() => {
    if (!source) return
    let left = false
    pictureOf(source, path, profile ?? source.profile).then(
      (picture) => !left && setFound({ picture, problem: null }),
      (error: unknown) => {
        watch('problem.picture', { words: safeWords(error) })
        if (!left) setFound({ picture: null, problem: describeError(error) })
      }
    )
    return () => {
      left = true
    }
    // The source is made again as the chat changes; what names the picture is these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, profile, attempt, source?.gatewayId, source?.profile])
  // Back online, one that failed is asked for again.
  const failedBefore = useRef(false)
  failedBefore.current = found.problem !== null
  useEffect(() => {
    if (isOnline && failedBefore.current) setAttempt((value) => value + 1)
  }, [isOnline])
  return { ...found, failed: (why) => setFound({ picture: null, problem: `Couldn’t load it. ${why}` }), retry: () => setAttempt((value) => value + 1) }
}
