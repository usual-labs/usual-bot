import { desktopCapturer, type Session, systemPreferences } from 'electron'
import { stopwatch, watch } from '../../Web/src/model/watch/watch.js'
import { permits } from './policy.js'

/**
 * What the page may use, granted to the app's own page without a prompt of the browser's: the
 * microphone (voice notes, dictation, calls), the camera (Scan), notifications, the clipboard and a
 * picture of the screen. macOS still asks once for the microphone, the camera and screen recording.
 */
export function grantPagePermissions(session: Session, origin: string) {
  session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const ms = stopwatch()
    const answer = (allowed: boolean, kinds: string | null = null) => {
      watch('permission.page', { what: permission, kinds, allowed, ms: ms() })
      callback(allowed)
    }
    if (!permits(permission, details.requestingUrl, origin)) return answer(false)
    if (permission !== 'media') return answer(true)
    const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    const asks = [...(types.includes('audio') ? (['microphone'] as const) : []), ...(types.includes('video') ? (['camera'] as const) : [])]
    void Promise.all(asks.map((kind) => (systemPreferences.getMediaAccessStatus(kind) === 'granted' ? true : systemPreferences.askForMediaAccess(kind)))).then(
      (answers) => answer(answers.every(Boolean), asks.join('+')),
      () => answer(false, asks.join('+'))
    )
  })
  session.setPermissionCheckHandler((_contents, permission, requestingOrigin) => permits(permission, requestingOrigin, origin))

  // "A picture of the screen" (getDisplayMedia): macOS's own picker where there is one, else the main screen.
  session.setDisplayMediaRequestHandler(
    (request, callback) => {
      if (!permits('display-capture', request.securityOrigin || request.frame?.url || '', origin)) return callback({})
      desktopCapturer.getSources({ types: ['screen'] }).then(
        (sources) => {
          watch('permission.screen', { sources: sources.length })
          callback(sources[0] ? { video: sources[0] } : {})
        },
        () => {
          watch('permission.screen', { sources: 0, failed: true })
          callback({})
        }
      )
    },
    { useSystemPicker: true }
  )
}
