import type { OutboxStatus } from '@/model/chat/threadOutbox'

/** What a message's status line says, and a screen reader with it. */
export function outboxWords(status: OutboxStatus | null): string {
  switch (status?.kind) {
    case 'waitingForGateway':
      return 'Waiting to send. It goes once you’re connected.'
    case 'waitingBehind':
      return 'Waiting for the message above to send'
    case 'heldByStop':
      return 'Held because you stopped the reply. It goes with your next message.'
    case 'notSent':
      return `Not sent. ${status.reason}`
    default:
      return 'Sending…'
  }
}
