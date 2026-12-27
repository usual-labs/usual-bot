/** Port of `PulsingDot` (ProcessesBar.swift): the sidebar's working dot and its ring, so what it marks reads as the same thing still going on. */
import '@/components/avatar/avatar.css'

export function PulsingDot() {
  return (
    <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
      <span className="relative inline-block size-2">
        <span className="working-pulse bg-online" />
        <span className="absolute inset-0 rounded-full bg-online" />
      </span>
    </span>
  )
}
