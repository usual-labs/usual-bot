/**
 * A link or code as a QR code, dark on light in dark mode too, so phone cameras read it. Drawn with
 * `qrcode`, the library Hermes's own web app uses (its web/package.json at v1.0.2), loaded when
 * first needed.
 */
import { useEffect, useState } from 'react'

/** `text` as a QR code's image address; `null` while drawing, `'failed'` when it couldn't be. */
export function useQRCode(text: string): string | null | 'failed' {
  const [image, setImage] = useState<string | null | 'failed'>(null)
  useEffect(() => {
    let live = true
    setImage(null)
    import('qrcode')
      .then((qr) => qr.toDataURL(text, { errorCorrectionLevel: 'M', margin: 0, width: 320 }))
      .then(
        (url) => live && setImage(url),
        () => live && setImage('failed')
      )
    return () => {
      live = false
    }
  }, [text])
  return image
}

/** The code on a white card, or `failed`'s words when it couldn't be drawn. */
export function QRCode({ text, label, failed }: { text: string; label: string; failed: string }) {
  const image = useQRCode(text)
  if (image === 'failed') return <p className="text-center text-[13px] text-secondary-ink">{failed}</p>
  return (
    <div className="grid size-[188px] place-items-center rounded-xl bg-white p-3.5">
      {image && <img src={image} alt={label} className="size-40 [image-rendering:pixelated]" />}
    </div>
  )
}
