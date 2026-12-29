import type { OutboxStatus } from '@/model/chat/threadOutbox'

/** What a message's status line says, and a screen reader with it. */
export function outboxWords(status: OutboxStatus | null): string {
  switch (status?.kind) {
    case 'waitingForGateway':
      return 'Queued until you’re connected'
    case 'waitingBehind':
      return 'Queued behind the message above'
    case 'heldByStop':
      return 'Queued. It goes with your next message.'
    case 'notSent':
      return `Not sent. ${status.reason}`
    default:
      return 'Sending…'
  }
}
