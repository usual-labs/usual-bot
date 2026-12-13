/**
 * Port of UsualUI/Connect/SetupScanner.swift and SetupPictureReader.swift: Scan Code on the
 * Welcome and connect screens reads the setup code another device shows, then asks before adding
 * its gateway (`SetupConfirmationHost`). The camera is asked for only here, when it's used.
 *
 * Reading codes needs the browser's `BarcodeDetector` (Chrome and Edge on Android and the Mac, not
 * Safari or Firefox today) and a secure page. Without it there's no button: the address is typed.
 */
import { QrCode } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { AppModel } from '@/model/AppModel'
import { gatewaySetups, readSetupCode, setupWords } from '@/model/setup/gatewaySetup'
import { isDesktop } from '@/lib/desktop'

interface DetectedCode {
  rawValue: string
}
interface CodeDetector {
  detect(source: CanvasImageSource | ImageBitmap): Promise<DetectedCode[]>
}
type CodeDetectorType = new (options?: { formats: string[] }) => CodeDetector

function detectorType(): CodeDetectorType | null {
  if (typeof window === 'undefined' || !window.isSecureContext) return null
  const type = (window as unknown as { BarcodeDetector?: CodeDetectorType }).BarcodeDetector
  return typeof type === 'function' ? type : null
}

/** This browser reads codes from the camera or a picture. */
export function canReadCodes(): boolean {
  return detectorType() !== null
}

/** Asks for a picture and reads the codes in it. */
function choosePicture(read: (payloads: string[] | null) => void) {
  const Detector = detectorType()
  if (!Detector) return
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    void createImageBitmap(file)
      .then((bitmap) => new Detector({ formats: ['qr_code'] }).detect(bitmap))
      .then(
        (codes) => read(codes.map((code) => code.rawValue)),
        () => read(null)
      )
  })
  input.click()
}

export function SetupScanButton({ app, prominent = false }: { app: AppModel; prominent?: boolean }) {
  const [scanning, setScanning] = useState(false)
  if (!canReadCodes()) return null
  const setups = gatewaySetups(app)
  return (
    <div className="flex flex-col items-center gap-2">
      <Button type="button" variant={prominent ? 'default' : 'outline'} className="w-full" aria-description="Reads a Hermes setup code with the camera" onClick={() => setScanning(true)}>
        <QrCode aria-hidden="true" />
        Scan Code
      </Button>
      {prominent && <p className="text-center text-[13px] text-secondary-ink">On your Mac: Usual Bot › Add iPhone</p>}
      <ScannerDialog
        open={scanning}
        onOpenChange={setScanning}
        found={(text) => {
          setScanning(false)
          setups.offerScanned(text)
        }}
        picture={(payloads) => {
          setScanning(false)
          if (payloads === null) setups.showProblem('Usual Bot couldn’t open that picture.')
          else setups.offerFirst(payloads)
        }}
      />
    </div>
  )
}

type CameraProblem = { title: string; text: string }

function ScannerDialog({ open, onOpenChange, found, picture }: { open: boolean; onOpenChange: (open: boolean) => void; found: (text: string) => void; picture: (payloads: string[] | null) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState<CameraProblem | null>(null)
  const [notSetup, setNotSetup] = useState(false)
  // The camera stays on across the host's re-renders: only opening and closing restart it.
  const onFound = useRef(found)
  useEffect(() => {
    onFound.current = found
  })

  useEffect(() => {
    if (!open) return
    const Detector = detectorType()
    if (!Detector) return
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let live = true
    setProblem(null)
    setNotSetup(false)
    const detector = new Detector({ formats: ['qr_code'] })
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async (media) => {
        if (!live) return media.getTracks().forEach((track) => track.stop())
        stream = media
        const element = video.current
        if (!element) return
        element.srcObject = media
        await element.play().catch(() => undefined)
        timer = setInterval(() => {
          if (!live || element.readyState < 2) return
          void detector.detect(element).then(
            (codes) => {
              for (const code of codes) {
                try {
                  readSetupCode(code.rawValue)
                  if (live) onFound.current(code.rawValue)
                  return
                } catch {
                  // Another kind of code, say a menu's: say so and keep looking.
                }
              }
              if (codes.length && live) setNotSetup(true)
            },
            () => undefined
          )
        }, 300)
      })
      .catch((error: unknown) => {
        if (!live) return
        const denied = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
        setProblem(
          denied
            ? { title: 'Usual Bot Can’t Use the Camera', text: isDesktop
                ? 'Allow the camera for Usual Bot Desktop in System Settings › Privacy & Security › Camera, or type the address instead.'
                : 'Allow the camera in your browser’s settings for this site to scan a code, or type the address instead.' }
            : { title: 'The Camera Isn’t Available', text: 'This browser doesn’t let Usual Bot use a camera right now. Type the address instead, or read the code from a picture.' }
        )
      })
    return () => {
      live = false
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-floating shadow-float sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{problem?.title ?? 'Scan a Setup Code'}</DialogTitle>
          <DialogDescription>{problem?.text ?? 'Point the camera at the code from Usual Bot › Add iPhone on your Mac.'}</DialogDescription>
        </DialogHeader>
        {!problem && (
          <div className="relative overflow-hidden rounded-xl bg-black">
            {/* What the camera sees, for aiming. Nothing is recorded or sent. */}
            <video ref={video} muted playsInline aria-label="Camera" className="aspect-square w-full object-cover" />
          </div>
        )}
        {notSetup && !problem && (
          <p role="status" className="text-[13px] text-needs-you-ink">
            {setupWords.notSetupCode}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => choosePicture(picture)}>
            Read Code from Picture…
          </Button>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
