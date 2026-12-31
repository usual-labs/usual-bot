/**
 * The pictures on Space's tiles: the top of each page as it last looked on this Mac, in light and in dark. Only
 * the Mac app can picture its window, so in a browser, and until you've opened one, a tile has the artifact's
 * icon. Kept with the pages' offline copies.
 */
import { type RefObject, useEffect, useRef } from 'react'
import { desktop } from '@/lib/desktop'
import type { ArtifactPage } from '@/model/artifacts/ArtifactPage'
import { type ArtifactPicture, ArtifactPictures } from '@/model/artifacts/copies'
import { Observable, useModel } from '@/model/observable'
import { useResolvedAppearance } from '@/theme/appearance'

type Appearance = keyof ArtifactPicture

class TilePictures extends Observable {
  private readonly kept = new ArtifactPictures()
  private readonly held = new Map<string, ArtifactPicture>()
  private readonly asked = new Set<string>()
  private readonly addresses = new WeakMap<Uint8Array, string>()

  /** An address for `<img>`, or `null` while there's none. */
  address(key: string, appearance: Appearance): string | null {
    const picture = this.held.get(key)?.[appearance]
    return picture ? (this.addresses.get(picture) ?? null) : null
  }

  load(key: string) {
    if (this.asked.has(key)) return
    this.asked.add(key)
    void this.kept.load(key).then((picture) => {
      // One taken meanwhile is newer.
      if (picture) this.hold(key, { ...picture, ...this.held.get(key) })
    })
  }

  /** `keeps`: on the disk too, which the demo doesn't. */
  put(key: string, appearance: Appearance, picture: Uint8Array, keeps: boolean) {
    this.asked.add(key)
    const before = this.held.get(key)?.[appearance]
    this.hold(key, { ...this.held.get(key), [appearance]: picture })
    if (before) URL.revokeObjectURL(this.addresses.get(before) ?? '')
    if (keeps) void this.kept.save(key, this.held.get(key)!)
  }

  private hold(key: string, picture: ArtifactPicture) {
    this.held.set(key, picture)
    for (const png of [picture.light, picture.dark]) if (png && !this.addresses.has(png)) this.addresses.set(png, URL.createObjectURL(new Blob([png as BlobPart], { type: 'image/png' })))
    this.changed()
  }
}

const tilePictures = new TilePictures()

/** The picture for the tile of the artifact with this key (`copyKey`). */
export function useTilePicture(key: string): string | null {
  const appearance = useResolvedAppearance()
  useModel(tilePictures)
  useEffect(() => tilePictures.load(key), [key])
  return tilePictures.address(key, appearance)
}

/** A page draws what it read, and moves things into place, within this. */
const settlesMs = 1_500
/** Twice a tile's width in the pane as it opens. */
const wide = 440
/** Tall enough for the narrowest tile, which shows it from its top. */
const heightToWidth = 0.6

/** Takes the picture while you look at the page in `box`: once it has settled, and again when its data or the appearance changes. */
export function useTakesTilePicture(page: ArtifactPage, box: RefObject<HTMLElement | null>, keeps: boolean) {
  const appearance = useResolvedAppearance()
  const { bot, id, phase } = page
  const key = bot.copyKey(id)
  const looks = phase.kind === 'running' && page.hasLoaded && !page.isBroken && page.keptFrom === null ? [page.frameKey, bot.dataAt(id), appearance].join(' ') : null
  const taken = useRef<string | null>(null)
  useEffect(() => {
    const element = box.current
    if (!desktop?.snapshot || !element || looks === null) return
    let wait: ReturnType<typeof setTimeout> | undefined
    let isOver = false
    const soon = () => {
      clearTimeout(wait)
      if (taken.current !== looks) wait = setTimeout(() => void take(), settlesMs)
    }
    const take = async () => {
      const { x, y, width, height } = element.getBoundingClientRect()
      if (width === 0 || height === 0 || document.hidden) return
      const part = { x, y, width, height: Math.min(height, width * heightToWidth) }
      // A menu or a question over it would be in the picture.
      if (!isClear(element, part)) return soon()
      const picture = await desktop?.snapshot?.({ ...part, wide }).catch(() => null)
      if (!picture || isOver) return
      taken.current = looks
      tilePictures.put(key, appearance, picture, keeps)
    }
    // Hears at once, and when its tab comes back in view.
    const sizes = new ResizeObserver(soon)
    sizes.observe(element)
    return () => {
      isOver = true
      clearTimeout(wait)
      sizes.disconnect()
    }
  }, [box, key, looks, appearance, keeps])
}

function isClear(element: HTMLElement, { x, y, width, height }: { x: number; y: number; width: number; height: number }): boolean {
  const places = [0.05, 0.5, 0.95]
  return places.every((across) => places.every((down) => element.contains(document.elementFromPoint(x + width * across, y + height * down))))
}
