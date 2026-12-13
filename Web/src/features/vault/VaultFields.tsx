/**
 * Port of UsualUI/Profile/VaultFields.swift: a masked field for a password, master password, card
 * detail or code, and a plain one to go with it. The chat's vault cards use them too.
 *
 * The title is the field's placeholder and its screen-reader label, never a label beside it, as on
 * the Mac. A masked field's text is never shown, and stays out of the browser's autofill,
 * autocorrection and spell check; password managers are told to leave it alone too.
 */
import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export { UnencryptedConsent } from '@/features/profile/ProfileParts'

export function VaultSecureField({
  title,
  prompt,
  value,
  onChange,
  isCode = false,
  autoFocus,
  className
}: {
  title: string
  /** What the empty field says, when it isn't the title: "Password (leave empty to keep it)". */
  prompt?: string
  value: string
  onChange: (value: string) => void
  /** A one-time code: the phone's keyboard offers the code it just got. */
  isCode?: boolean
  autoFocus?: boolean
  className?: string
}) {
  const id = useId()
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {title}
      </label>
      <Input
        id={id}
        type="password"
        value={value}
        placeholder={prompt ?? title}
        autoFocus={autoFocus}
        // `new-password` keeps the browser from filling in a saved password of this page's own.
        autoComplete={isCode ? 'one-time-code' : 'new-password'}
        inputMode={isCode ? 'numeric' : undefined}
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore=""
        data-lpignore="true"
        data-bwignore=""
        onChange={(event) => onChange(event.target.value)}
        className={cn('text-[14px]', className)}
      />
    </>
  )
}

/** A plain field, for what isn't secret on screen: a label, a site, an email. */
export function VaultTextField({
  title,
  value,
  onChange,
  isLiteral = false,
  autoFocus,
  className
}: {
  title: string
  value: string
  onChange: (value: string) => void
  /** Web addresses and usernames: no capitals or corrections. */
  isLiteral?: boolean
  autoFocus?: boolean
  className?: string
}) {
  const id = useId()
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {title}
      </label>
      <Input
        id={id}
        value={value}
        placeholder={title}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCorrect={isLiteral ? 'off' : undefined}
        autoCapitalize={isLiteral ? 'off' : 'sentences'}
        spellCheck={isLiteral ? false : undefined}
        data-1p-ignore=""
        data-lpignore="true"
        onChange={(event) => onChange(event.target.value)}
        className={cn('text-[14px]', className)}
      />
    </>
  )
}
