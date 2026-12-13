/**
 * Port of UsualUI/AskHermes/CopyButton.swift and BringOver/BringOverParts.swift's
 * `BringOverCopyButton`: copies a command or a message, and says Copied for a moment.
 */
import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

export function CopyButton({ text, label = 'Copy', accessibleLabel, icon = false }: { text: string; label?: string; accessibleLabel?: string; icon?: boolean }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2_000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={copied ? 'Copied' : accessibleLabel}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined)}
    >
      {icon && (copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />)}
      {copied ? 'Copied' : label}
    </Button>
  )
}
