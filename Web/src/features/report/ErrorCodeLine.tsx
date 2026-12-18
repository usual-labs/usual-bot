/**
 * Port of UsualUI/Report/ReportProblem.swift's `ErrorCodeLine` and `ReportProblemButton`: an
 * error's code, with Copy, and Report a Problem, which opens the report with the code filled in.
 */
import { useEffect, useState } from 'react'
import { reportProblem } from '@/features/report/reportRequests'
import { cn } from '@/lib/utils'
import type { ErrorCode } from '@/model/report/errorCode'

const linkButton = 'cursor-pointer rounded-sm text-ink underline-offset-2 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50'

export function ErrorCodeLine({ code, className }: { code: ErrorCode; className?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <div className={cn('flex flex-wrap items-center gap-3 text-[12px]', className)}>
      <span aria-label={`Error code ${code}`} className="font-mono text-secondary-ink select-text">
        {code}
      </span>
      <button
        type="button"
        className={linkButton}
        aria-label={copied ? 'Copied' : 'Copy error code'}
        onClick={() =>
          void navigator.clipboard?.writeText(code).then(
            () => setCopied(true),
            () => undefined
          )
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
      <button type="button" className={linkButton} aria-description="Opens a report with this code, for you to read before sending" onClick={() => reportProblem(code)}>
        Report a Problem…
      </button>
    </div>
  )
}

/** Report a Problem…, for Settings › About. */
export function ReportProblemButton() {
  return (
    <button
      type="button"
      onClick={() => reportProblem()}
      aria-description="Shows everything a report would include, for you to read before sending"
      className="flex min-h-11 cursor-pointer items-center px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection"
    >
      Report a Problem…
    </button>
  )
}
