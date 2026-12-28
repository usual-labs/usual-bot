// The way back from a version, made and signed as it's published: the version phones have now, over
// again, dated just after the new one, because the app only ever moves to something newer. Our
// service hands it out once someone stops the new version (Services/app-updates).
import { randomUUID } from 'node:crypto'

/** `now` is what phones are offered today and `newest` what's about to be: both as manifests. */
export function wayBack(now, newest) {
  const before = now.extra?.returnsTo
  return {
    ...now,
    id: randomUUID(),
    createdAt: new Date(Date.parse(newest.createdAt) + 1000).toISOString(),
    // The same screens under other names: a phone that has one of them needs nothing.
    extra: { ...now.extra, returnsTo: { ids: [...(before?.ids ?? []), now.id], createdAt: before?.createdAt ?? now.createdAt } }
  }
}
