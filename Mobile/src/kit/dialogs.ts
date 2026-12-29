/** iOS's own alerts, as answers to wait for. */
import { Alert } from 'react-native'
import { describeError } from '@/gateway/errors'
import { safeWords, watch } from '@/model/watch/watch'

export function confirm({ title, message, action, destructive = false, cancel = 'Cancel' }: { title: string; message?: string; action: string; destructive?: boolean; cancel?: string }): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: action, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) }
    ])
  )
}

/** A line of text, or `null` when you cancel. */
export function ask({ title, message, action, value = '' }: { title: string; message?: string; action: string; value?: string }): Promise<string | null> {
  return new Promise((resolve) =>
    Alert.prompt(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        { text: action, onPress: (text?: string) => resolve(text ?? '') }
      ],
      'plain-text',
      value
    )
  )
}

/** Something you asked for didn't work, where the screen has nowhere to say so. */
export function sayProblem(title: string, error?: unknown) {
  watch('problem.said', { title, words: error === undefined ? undefined : safeWords(error) })
  Alert.alert(title, error === undefined ? undefined : typeof error === 'string' ? error : describeError(error))
}
