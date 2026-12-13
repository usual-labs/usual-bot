/**
 * Port of HermesKit/Stores/Demo+Documents.swift and Demo+Media.swift: the demo's files, for the
 * file viewer. The spec you sent Forge, Atlas's plan, Scribe's draft and Ledger's invoices (the PDF
 * is written here), and a voice memo and a video clip made in this browser the first time the demo
 * asks for them. All made up. The Bots' computer and browser pictures are drawn by their models
 * (`demoDesktop.ts`), and their shells by `BotTerminal`.
 *
 * The Mac speaks its voice memo with the system voice into a file; a browser's voice can't be
 * recorded, so the web's memo is a short chime standing in for it, and Read Aloud and calls speak
 * with the browser's voice instead.
 */
import { registerDemoFile } from '@/features/files/fileSource'
import { registerDemo } from '@/demo/registry'
import { wav } from '@/model/voice/pcm16'

export const demoDocuments = {
  specPath: 'attachments/search-spec.md',
  trialPlanPath: '/home/hermes/.hermes/profiles/atlas/docs/search/turbopuffer-trial.md',
  launchPostPath: '/home/hermes/.hermes/profiles/scribe/drafts/launch-post.md',
  invoicesPath: '/home/hermes/.hermes/profiles/ledger/invoices/october-2026.pdf',
  get ledgerReply() {
    return `October invoices are drafted for review.\nMEDIA:${this.invoicesPath}`
  }
}

export const demoMedia = {
  voiceMemoPath: '/home/hermes/.hermes/profiles/ops/cache/audio/tts_20261102_071502_118204.wav',
  /** WebM, which a browser can record; the Mac's is MP4. */
  clipPath: '/home/hermes/.hermes/profiles/scribe/cache/video/search-teaser.webm',
  voiceMemoText: 'Good morning. All three servers are healthy and last night’s backups restored cleanly. The only thing to watch is disk space on db-1, which is at 78 percent.',
  get clipReply() {
    return `Here's the teaser for the post: search finding pages as you type.\nMEDIA:${this.clipPath}`
  }
}

const spec = `# Search index

Docs search should find a page as you type, in under 300 ms.

## What changes

- Add a GIN index on \`pages.body_tsv\`.
- Backfill it in batches of 5,000 rows, so the database stays responsive.
- Keep the current search as the fallback.

## Done when

1. The migration runs on staging without locking \`pages\`.
2. \`npm test -- search\` passes.
`

const trialPlan = `# Turbopuffer trial

A two-week trial behind the existing search box, with the current search as the fallback.

## Plan

1. **Index nightly.** Forge exports the 40,000 docs pages to Turbopuffer at 02:00.
2. **Query it first.** Search asks Turbopuffer, and falls back to the current search if it errors or takes over 300 ms.
3. **Compare.** Each day, log which search answered and how fast.

## Cost

| | Per month |
| --- | ---: |
| Storage | ~$4 |
| Queries | ~$2 |

> If the fallback answers more than 5% of searches, we stop the trial and look again.
`

const launchPost = `# Search that keeps up

Docs search now finds the page you want as you type. Start typing a word from the page, not its title, and it's there before you finish.

## What's new

- Results appear in under a third of a second.
- Search reads the whole page, not just its title.
- If the new search ever stumbles, the old one answers instead.

Try it from the search box at the top of any page.
`

const text = (body: string) => async () => new Blob([body], { type: 'text/markdown' })

/** Ledger's invoice summary: one A4 page in Helvetica, written as PDF by hand. */
export function invoicesPDF(): Uint8Array {
  const ink = '0.1 0.1 0.12 rg'
  const grey = '0.45 0.46 0.5 rg'
  const escape = (value: string) => value.replace(/[\\()]/g, (match) => `\\${match}`)
  const draw = (value: string, size: number, x: number, y: number, color: string, bold = false) => `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} ${x} ${y} Td (${escape(value)}) Tj ET`
  const rows = [
    ['INV-1041', 'Northwind Traders', '$4,200.00'],
    ['INV-1042', 'Example Analytics', '$1,850.00'],
    ['INV-1043', 'Contoso Design', '$960.00'],
    ['INV-1044', 'Fabrikam Labs', '$3,120.00']
  ]
  const content = [
    draw('October 2026 invoices', 24, 56, 760, ink, true),
    draw('Drafted by Ledger for review. Nothing has been sent.', 11, 56, 736, grey),
    draw('Invoice', 11, 56, 690, grey, true),
    draw('Client', 11, 150, 690, grey, true),
    draw('Amount', 11, 460, 690, grey, true),
    '0.88 0.89 0.91 rg 56 680 483 1 re f',
    ...rows.flatMap(([number, client, amount], index) => {
      const y = 656 - index * 28
      return [draw(number!, 12, 56, y, ink), draw(client!, 12, 150, y, ink), draw(amount!, 12, 460, y, ink)]
    }),
    '0.88 0.89 0.91 rg 56 536 483 1 re f',
    draw('Total', 12, 150, 512, ink, true),
    draw('$10,130.00', 12, 460, 512, ink, true),
    draw('Due 30 November 2026. Payment details are on each invoice.', 11, 56, 470, grey)
  ].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  // Every character is ASCII, so lengths in characters are lengths in bytes.
  return new TextEncoder().encode(pdf)
}

/** Three soft notes, 16 kHz mono WAV: the voice memo's stand-in. */
export function chime(): Uint8Array {
  const rate = 16_000
  const notes = [523.25, 659.25, 783.99]
  const length = Math.round(rate * 2.4)
  const pcm = new Uint8Array(length * 2)
  const view = new DataView(pcm.buffer)
  for (let index = 0; index < length; index++) {
    const time = index / rate
    let sample = 0
    notes.forEach((frequency, note) => {
      const start = note * 0.45
      if (time < start) return
      const since = time - start
      sample += Math.sin(2 * Math.PI * frequency * since) * Math.exp(-since * 2.2) * Math.min(1, since * 80)
    })
    view.setInt16(index * 2, Math.round(Math.max(-1, Math.min(1, sample * 0.28)) * 32_767), true)
  }
  return wav(pcm, rate)
}

/** Four seconds of a search box finding pages, 480 × 270, recorded from a canvas. `null` where the browser can't record one. */
export async function searchClip(): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 480
  canvas.height = 270
  const context = canvas.getContext('2d')
  if (!context || !('captureStream' in canvas)) return null
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((candidate) => MediaRecorder.isTypeSupported(candidate))
  if (!type) return null
  const query = 'backup restore'
  const results = ['Restoring a backup', 'Backup schedule', 'What the nightly backup keeps']
  const frame = (step: number) => {
    context.fillStyle = '#f5f5f5'
    context.fillRect(0, 0, 480, 270)
    context.fillStyle = '#ffffff'
    context.strokeStyle = '#d9d9d9'
    context.beginPath()
    context.roundRect(40, 36, 400, 40, 10)
    context.fill()
    context.stroke()
    context.fillStyle = '#111111'
    context.font = '16px system-ui, sans-serif'
    const typed = query.slice(0, Math.min(query.length, Math.floor(step / 2)))
    context.fillText(typed + (step % 8 < 4 ? '|' : ''), 56, 62)
    results.forEach((result, index) => {
      if (step < 30 + index * 6) return
      context.fillStyle = '#ffffff'
      context.fillRect(40, 92 + index * 52, 400, 44)
      context.fillStyle = '#111111'
      context.font = '600 14px system-ui, sans-serif'
      context.fillText(result, 56, 112 + index * 52)
      context.fillStyle = '#5c5c5c'
      context.font = '12px system-ui, sans-serif'
      context.fillText('docs.example.com', 56, 128 + index * 52)
    })
  }
  const stream = (canvas as HTMLCanvasElement & { captureStream(fps: number): MediaStream }).captureStream(15)
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 250_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data)
  }
  const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
  recorder.start()
  for (let step = 0; step < 60; step++) {
    frame(step)
    await new Promise((resolve) => setTimeout(resolve, 1000 / 15))
  }
  recorder.stop()
  await done
  stream.getTracks().forEach((track) => track.stop())
  return chunks.length ? new Blob(chunks, { type: 'video/webm' }) : null
}

registerDemoFile(demoDocuments.specPath, text(spec))
registerDemoFile(demoDocuments.trialPlanPath, text(trialPlan))
registerDemoFile(demoDocuments.launchPostPath, text(launchPost))
registerDemoFile(demoDocuments.invoicesPath, async () => new Blob([invoicesPDF().slice().buffer], { type: 'application/pdf' }))
registerDemoFile(demoMedia.voiceMemoPath, async () => new Blob([chime().slice().buffer], { type: 'audio/wav' }))
registerDemoFile(demoMedia.clipPath, searchClip)

// The files are the same on every demo gateway; nothing to add to the models themselves, whose
// computer, browser and shell show their demo states on their own (`isDemo`).
registerDemo(() => undefined)
