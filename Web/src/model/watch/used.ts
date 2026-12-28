import type { Feature } from '@shared/usage'
import { watch } from '@/model/watch/watch'

/**
 * You used a feature. A line in the log like any other; with Share Anonymous Usage on, the app also
 * notes that it was used today (`Web/shared/usage.ts`).
 */
export const used = (feature: Feature) => watch('used', { feature })
