/** Licenses and Credits: what the app is made of, each part with its license to read. */
import type { LicenceList } from '@shared/licences'
import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SettingsNote } from '@/features/settings/parts'
import { desktopMac } from '@/lib/desktop'

const repository = 'https://github.com/usual-labs/usual-bot'

/** What Usual Bot's own license is, and whose names Hermes's are. */
export const creditsLine = 'Usual Bot is open source under the Apache License 2.0. Hermes and Hermes Agent are names of Nous Research, which Usual Bot isn’t affiliated with.'

export const licenceTextOf = ({ texts }: LicenceList, places: number[]) => places.map((place) => texts[place]).join('\n\n\n')

/** For a package that names its license and brings no text of it. */
export const noTextLine = (name: string, licence: string) => `${name} is under the ${licence} license. The package has no license file of its own.`

export function LicencesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(640px,calc(100%-32px))] overflow-y-auto bg-floating shadow-float sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Licenses and Credits</DialogTitle>
          <DialogDescription>
            {creditsLine}{' '}
            <a className="underline" href={`${repository}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
              Read the license
            </a>
          </DialogDescription>
        </DialogHeader>
        <Parts />
      </DialogContent>
    </Dialog>
  )
}

function Parts() {
  const [list, setList] = useState<LicenceList | 'none' | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  useEffect(() => {
    // Made by the page's build, so there's none in one that runs from its source.
    fetch('/licences.json')
      .then((answer) => (answer.ok ? (answer.json() as Promise<LicenceList>) : null))
      .then(
        (found) => setList(found ?? 'none'),
        () => setList('none')
      )
  }, [])
  if (list === null) return null
  if (list === 'none') return <SettingsNote>The list comes with the finished app. This one runs from its source code, whose package.json files name every part.</SettingsNote>
  return (
    <section aria-label="Open-source parts" className="flex flex-col gap-2 text-[13px]">
      <h3 className="font-semibold text-ink">Built with</h3>
      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {list.parts.map(({ name, licence, texts }) => (
          <li key={name}>
            <button type="button" aria-expanded={opened === name} onClick={() => setOpened(opened === name ? null : name)} className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-left outline-none hover:bg-selection focus-visible:bg-selection">
              <span className="min-w-0 break-words text-ink">{name}</span>
              <span className="shrink-0 text-secondary-ink">{licence}</span>
            </button>
            {opened === name && <pre className="mx-3 mb-3 rounded-lg bg-code-fill p-3 font-mono text-[11.5px] leading-snug whitespace-pre-wrap text-code-ink">{texts.length > 0 ? licenceTextOf(list, texts) : noTextLine(name, licence)}</pre>}
          </li>
        ))}
        {desktopMac?.showChromiumLicences && (
          <li>
            <button type="button" onClick={() => desktopMac?.showChromiumLicences?.()} className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-left outline-none hover:bg-selection focus-visible:bg-selection">
              <span className="text-ink">Chromium and what it’s made of</span>
              <span className="shrink-0 text-secondary-ink">Opens in your browser</span>
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}
