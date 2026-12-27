/**
 * Port of UsualUI/KeyboardShortcutsSheet.swift: the page's shortcuts on one sheet (? or ⌃⌘/), with
 * this keyboard's keys: ⌘ on a Mac, Ctrl elsewhere. The rows come from `keyboard.ts`, so the sheet
 * and the keys can't disagree.
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { isAppleKeyboard, shortcutLabels, shortcuts, shortcutSections, type ShortcutSpec } from '@/features/shell/keyboard'
import { useShell } from '@/features/shell/ShellContext'
import { sendShortcut, useCommandReturn } from '@/features/composer/sendKey'
import { talkKey } from '@/features/trials/talkKeys'
import { desktopTrials, isDesktop } from '@/lib/desktop'
import { useModel } from '@/model/observable'
import { holdKeyChoices, pushToTalkChoices } from '@/model/voice/pushToTalkKey'

export function ShortcutsSheet() {
  const shell = useShell()
  const apple = isAppleKeyboard()
  // A row with no key here (Open in a new window, on the web) isn't listed.
  const specs: ShortcutSpec[] = Object.values(shortcuts).filter((spec) => spec === shortcuts.send || shortcutLabels(spec, apple).length > 0)
  // Send follows Settings › General's "Send messages with".
  const send = sendShortcut(useCommandReturn(), apple)
  // Push to talk's key, once Settings › General chose one.
  const pushToTalkKey = useModel(pushToTalkChoices).key
  const holdKey = desktopTrials ? talkKey.get() : holdKeyChoices(apple).find((choice) => choice.code === pushToTalkKey)
  const quickKey = useQuickKey(shell.shortcutsSheet)
  return (
    <Dialog open={shell.shortcutsSheet} onOpenChange={shell.setShortcutsSheet}>
      <DialogContent showCloseButton={false} className="flex max-h-[min(640px,calc(100%-2rem))] flex-col gap-0 rounded-[20px] border-0 bg-floating p-0 shadow-float sm:max-w-[480px]">
        <DialogHeader className="px-6 pt-5 pb-3 text-left">
          <DialogTitle className="text-[15px]">Keyboard Shortcuts</DialogTitle>
          <DialogDescription className="text-[12.5px]">{isDesktop ? 'In Usual Bot Desktop, as in the Mac app.' : apple ? 'On a Mac keyboard.' : 'Ctrl stands for ⌘ on this keyboard.'}</DialogDescription>
        </DialogHeader>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 pb-2">
          {shortcutSections.filter((section) => specs.some((spec) => spec.section === section)).map((section) => (
            <section key={section} aria-label={section} className="pb-4">
              <h3 className="pb-1.5 text-[12px] font-semibold text-secondary-ink">{section}</h3>
              <dl className="divide-y divide-border rounded-[12px] bg-window px-3">
                {specs
                  .filter((spec) => spec.section === section)
                  .map((spec) => (
                    <div key={spec.title} className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-[13px]">
                      <dt className="min-w-0">
                        <span className="text-ink">{spec.title}</span>
                        {(spec === shortcuts.send ? send.hint : spec.hint) && <span className="ml-1.5 text-secondary-ink">{spec === shortcuts.send ? send.hint : spec.hint}</span>}
                      </dt>
                      <dd className="flex shrink-0 items-center gap-1">
                        {(spec === shortcuts.send ? send.keys : shortcutLabels(spec, apple)).map((label, index) => (
                          <span key={label} className="flex items-center gap-1">
                            {index > 0 && <span className="text-secondary-ink">/</span>}
                            <Kbd className="h-6 min-w-6 bg-floating px-1.5 text-[12px] text-ink shadow-float">{label}</Kbd>
                          </span>
                        ))}
                      </dd>
                    </div>
                  ))}
                {section === 'Chat' && holdKey && <SettingsKey title="Push to talk" hint="Hold, let go to send" label={holdKey.shortLabel} />}
                {section === 'Essentials' && desktopTrials?.quickKey && <SettingsKey title="Quick Message from any app" hint={quickKey ? 'Change it in Settings' : 'Off. Turn it on in Settings'} label={quickKey} />}
              </dl>
            </section>
          ))}
        </div>
        <DialogFooter className="px-6 pt-2 pb-5">
          <Button onClick={() => shell.setShortcutsSheet(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A key Settings › General chose, rather than one of the page's own. */
function SettingsKey({ title, hint, label }: { title: string; hint: string; label: string | null }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-[13px]">
      <dt className="min-w-0">
        <span className="text-ink">{title}</span>
        <span className="ml-1.5 text-secondary-ink">{hint}</span>
      </dt>
      <dd className="flex shrink-0 items-center gap-1">{label && <Kbd className="h-6 min-w-6 bg-floating px-1.5 text-[12px] text-ink shadow-float">{label}</Kbd>}</dd>
    </div>
  )
}

/** Quick Message's key, asked for as the sheet opens; `null` in a browser, and while it's off. */
function useQuickKey(isOpen: boolean): string | null {
  const [label, setLabel] = useState<string | null>(null)
  useEffect(() => {
    if (isOpen) void desktopTrials?.quickKey?.read().then((state) => setLabel(state?.label ?? null))
  }, [isOpen])
  return label
}
