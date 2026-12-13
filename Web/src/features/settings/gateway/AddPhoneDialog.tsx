/**
 * Port of UsualUI/Settings/AddPhoneSheet.swift: Add iPhone, the gateway in use as a setup code for
 * the iPhone's Scan Code or Camera. The code holds the address and name, never the sign-in.
 *
 * The Mac checks the iPhone can reach the address and that Hermes asks for a sign-in. The page
 * can't: our server reaches the gateway, not this browser, so it says so. An address only the
 * server's own machine answers on is called out, since no iPhone can use it.
 *
 * Drawn with `qrcode`, the library Hermes's own web app uses (its web/package.json at v1.0.2).
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { isTailnet } from '@/gateway/errors'
import type { GatewaySummary } from '@shared/api'
import { cleanSetupName, setupHost, setupLink } from '@/model/setup/gatewaySetup'

/** The address as a code for an iPhone to scan. */
function useSetupCode(link: string): string | null | 'failed' {
  const [image, setImage] = useState<string | null | 'failed'>(null)
  useEffect(() => {
    let live = true
    setImage(null)
    import('qrcode')
      .then((qr) => qr.toDataURL(link, { errorCorrectionLevel: 'M', margin: 0, width: 320 }))
      .then(
        (url) => live && setImage(url),
        () => live && setImage('failed')
      )
    return () => {
      live = false
    }
  }, [link])
  return image
}

/** What the page can say about the iPhone reaching the address, without trying it. */
function reachNote(address: string): string {
  const host = new URL(address).hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host.startsWith('127.')) {
    return 'This address answers only on the Usual Bot server’s own machine, so the iPhone can’t use it. Give Hermes an address the iPhone reaches, such as its Tailscale one.'
  }
  const route = isTailnet(address) ? ' Over Tailscale, the iPhone needs Tailscale on.' : ''
  return `This page can’t check that the iPhone reaches this address: the Usual Bot server reaches Hermes, not this browser.${route}`
}

export function AddPhoneDialog({ gateway, open, onOpenChange }: { gateway: GatewaySummary; open: boolean; onOpenChange: (open: boolean) => void }) {
  const setup = { address: gateway.address, name: cleanSetupName(gateway.name) }
  const link = setupLink(setup)
  const image = useSetupCode(link)
  const done = () => onOpenChange(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-floating shadow-float sm:max-w-[420px]">
        <DialogHeader className="items-center text-center sm:text-center">
          <DialogTitle>Add your iPhone</DialogTitle>
          <DialogDescription>Open Usual Bot on your iPhone and tap Scan Code.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4">
          {image === 'failed' ? (
            <p className="text-center text-[13px] text-secondary-ink">Usual Bot couldn’t draw the code. Type the address on the iPhone instead.</p>
          ) : (
            // Dark on light, with a margin, in dark mode too: cameras read it that way.
            <div className="grid size-[188px] place-items-center rounded-xl bg-white p-3.5">
              {image && <img src={image} alt={`Setup code for ${setup.name ?? setupHost(setup)}`} className="size-40 [image-rendering:pixelated]" />}
            </div>
          )}
          <p className="text-center text-[13px] text-ink select-text [overflow-wrap:anywhere]">{gateway.address}</p>
          <p className="text-center text-[12.5px] leading-snug text-secondary-ink">{reachNote(gateway.address)}</p>
          <p className="text-center text-[12.5px] leading-snug text-secondary-ink">The code holds {gatewayName(gateway)}’s address and name, never your sign-in.</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={done}>
            Later
          </Button>
          <Button type="button" onClick={done}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
