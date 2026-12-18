/**
 * Port of UsualUI/Screen/ComputerStill.swift: the Bot's screen as a still (`display.thumbnail`),
 * read again every 15 seconds while it's in sight, and the Machine page's Computer section, where
 * the still opens the live screen (`/c/:contactId/computer`, which the web already has).
 */
import { useEffect, useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { type ScreenStill, screenStill } from '@/model/screen/screenStill'
import { ProfileSection } from '@/features/profile/ProfileParts'
import { useIsPhone, useShellNavigation } from '@/features/shell/navigation'

/** The still with what it can't show said over it: off, someone in control, no picture yet. */
export function ScreenStillPicture({ still: shared, height = 160 }: { still: ScreenStill; height?: number }) {
  const still = useModel(shared)
  // Counted among the stills in sight while it's on the page; the loop pauses while the tab is hidden.
  useEffect(() => {
    shared.shown(true)
    return () => shared.shown(false)
  }, [shared])
  const note = still.note
  return (
    <span className="relative block w-full overflow-hidden rounded-xl bg-black" style={{ height }}>
      {still.still && <img src={still.still} alt="" className={cn('size-full object-contain', !still.isCurrent && 'opacity-50')} draggable={false} />}
      {note && (
        <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-medium text-white">{note}</span>
      )}
    </span>
  )
}

/**
 * The Bot's computer on its Machine page: a still that opens the live screen. Shown only for a Bot
 * with a screen, on a gateway that has stills; the page asks (`refreshWithStill`).
 */
export function ComputerSection({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const app = useApp()
  const navigation = useShellNavigation()
  const isPhone = useIsPhone()
  const screen = useModel(useMemo(() => mediaHub(app).screen(gateway, contact), [app, gateway, contact]))
  const still = useModel(useMemo(() => screenStill(screen, () => gateway.onlineLink), [screen, gateway]))
  const online = gateway.linkState.kind === 'online'
  // Whether the Bot has a computer, and the gateway a still of it.
  useEffect(() => {
    if (online && (screen.status === null || still.offersStill === null)) void still.refreshWithStill()
  }, [online, screen, still])
  if (!screen.hasScreen || still.offersStill !== true) return null
  return (
    <ProfileSection title="Computer" footer={isPhone ? 'Tap the picture to watch live or take over.' : 'Click the picture to watch live or take over.'}>
      <button
        type="button"
        onClick={() => navigation.openScreen('computer')}
        aria-label={`${contact.name}’s Computer`}
        aria-description={`${still.note ?? 'Picture of the screen'}. Opens the live screen.`}
        className="block w-full cursor-pointer rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <ScreenStillPicture still={still} />
      </button>
    </ProfileSection>
  )
}
