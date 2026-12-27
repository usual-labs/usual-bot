/**
 * Port of UsualUI/Thread/ModelListPopover.swift: the chat's model list, as a failed reply's Switch
 * Model and the limit notice open it, hung from the button given as `children`; a sheet on a phone.
 * The list loads again as it opens, and a pick that needs a yes or fails asks here. Whether there's
 * a list to open is `ChatThread.modelSwitchUnavailable`.
 */
import { type ReactElement, useEffect } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ModelList, useModelPicking } from '@/features/composer/ModelPicker'
import { useShell } from '@/features/shell/ShellContext'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'

export function ModelListPopover({ thread, contact, open, onOpenChange, children }: { thread: ChatThread; contact: Contact; open: boolean; onOpenChange: (open: boolean) => void; children: ReactElement }) {
  const { isPhone } = useShell()
  const picking = useModelPicking(thread)
  useEffect(() => {
    if (open) void thread.loadModels()
  }, [open, thread])
  const list = (phone: boolean) => <ModelList thread={thread} agentName={contact.name} agentDefault={contact.details} picking={picking} dismiss={() => onOpenChange(false)} phone={phone} />
  if (isPhone) {
    return (
      <>
        {children}
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent side="bottom" className="h-[75dvh] gap-0 rounded-t-[18px] bg-floating p-0">
            <SheetHeader className="pb-0">
              <SheetTitle>Model</SheetTitle>
              <SheetDescription className="sr-only">The models you can switch this chat to.</SheetDescription>
            </SheetHeader>
            {list(true)}
          </SheetContent>
        </Sheet>
        {picking.alerts}
      </>
    )
  }
  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
        <PopoverContent align="start" className="w-[300px] overflow-hidden bg-floating p-0 shadow-float">
          {list(false)}
        </PopoverContent>
      </Popover>
      {picking.alerts}
    </>
  )
}
