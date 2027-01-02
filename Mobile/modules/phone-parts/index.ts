import { type NativeModule, requireNativeView, requireOptionalNativeModule } from 'expo'
import type { ComponentType } from 'react'
import type { ViewProps } from 'react-native'

/** A file the phone made, in its temporary folder. */
export interface MadeFile {
  uri: string
  name: string
  bytes: number
}

export interface QuickAction {
  id: string
  title: string
  detail?: string
  /** An SF Symbol. */
  symbol: string
  link: string
}

/** One round picture among those drawn together. Lengths are parts of the whole's side. */
export interface Face {
  /** A file, or a `data:` address. */
  picture: string
  /** `#RRGGBB`, behind it. */
  ground: string
  side?: number
  left?: number
  top?: number
  /** How much of its circle the picture fills, and how far from the middle, as parts of the circle. */
  zoom?: number
  right?: number
  down?: number
  /** Cut out of what's under it, this wide. */
  gap?: number
}

/** How small a video is made: the frame's sides at most, and bits a second. */
export interface VideoStep {
  longSide: number
  shortSide: number
  videoBits: number
  audioBits: number
}

/** A stretch of a table cell's words in one look. `lead`: room before it for a picture, as part of the letters' size. */
export interface MeasuredRun {
  text: string
  isBold?: boolean
  isCode?: boolean
  lead?: number
}

declare class PhoneParts extends NativeModule<{ onCode: (code: { text: string }) => void; onQuickAction: () => void; onVideo: (video: { id: string; share: number }) => void; /** A page had moved while the app was away, by this much. */ onPutBack: (page: { points: number }) => void }> {
  canScanDocuments(): Promise<boolean>
  canScanCodes(): Promise<boolean>
  /** The pages as one PDF and the words on them beside it, or nothing when you cancel. */
  scanDocument(): Promise<MadeFile[]>
  /** Shows the camera until `closeScanner`, or you close it; each code it sees comes as `onCode`. */
  scanCode(hint: string): Promise<void>
  scannerSays(words: string): Promise<void>
  closeScanner(): Promise<void>
  /** Fetches what you ticked in `PhotoGrid`, a photo as JPEG where it was HEIC. */
  takePicked(id: string): Promise<MadeFile>
  /** Makes it an `.mp4`, saying how far along it is as `onVideo`. It fails with `code` `stopped`, `cant_convert`, `interrupted` (the app left the screen) or `failed`. */
  exportVideo(id: string, source: string, step: VideoStep): Promise<MadeFile>
  stopVideo(id: string): Promise<void>
  savePicture(uri: string): Promise<void>
  copyPicture(uri: string): Promise<void>
  /** Draws them into one picture of `side` pixels, a file. */
  drawFaces(faces: Face[], side: number, name: string): Promise<string>
  /** For each cell, how wide its widest line and its longest word are in letters of `size`. */
  measureCells(cells: MeasuredRun[][], size: number): [line: number, word: number][]
  /** One of Apple's symbols in black, a square file of `side` points. */
  drawSymbol(name: string, side: number, isBold: boolean): Promise<string>
  copyTable(html: string, tabs: string, markdown: string): Promise<void>
  /** How long it is, and how loud each of `bars` parts is, from 0 to 1. Nothing when this iPhone can't play it. */
  soundOf(uri: string, bars: number): Promise<{ seconds: number; levels: number[] } | null>
  /** How long it is, its shape, and a picture of its first moments. */
  videoOf(uri: string): Promise<{ seconds: number; width: number; height: number; picture?: string } | null>
  /** Calendar's own new-event sheet. Times are milliseconds since 1970. */
  addEvent(event: { title: string; start: number; end: number; isAllDay: boolean; timeZone?: string }): Promise<void>
  setQuickActions(actions: QuickAction[]): Promise<void>
  /** The link of the one you chose, once. */
  takeQuickAction(): Promise<string | null>
  setBadge(count: number): Promise<void>
  /** You messaged this chat, for the share sheet's top row. */
  messaged(chat: { conversation: string; name: string; isRoom: boolean; picture?: string }): Promise<void>
  forgetMessaged(group: string): Promise<void>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<PhoneParts>('PhoneParts')

/** Points run from 0 to 1 across the picture. */
export type Point = [x: number, y: number]
export interface Marks {
  strokes: Point[][]
  pins: Point[]
}

declare class PictureMarkup extends NativeModule<Record<never, never>> {
  render(picture: string, marks: Marks, name: string): Promise<MadeFile>
}

export const markup = requireOptionalNativeModule<PictureMarkup>('PictureMarkup')

export interface MarkupViewProps extends ViewProps {
  picture: string
  marks: Marks
  /** A tap drops a pin. Otherwise a finger draws. */
  drops: boolean
  onStroke: (event: { nativeEvent: { points: Point[] } }) => void
  onPin: (event: { nativeEvent: { x: number; y: number } }) => void
}

export const MarkupView: ComponentType<MarkupViewProps> | null = markup ? requireNativeView<MarkupViewProps>('PictureMarkup') : null

/** Beside a list, it fades what scrolls under the bars. `list` changes when the list is made again. */
export const ScrollEdges: ComponentType<ViewProps & { list: string }> | null = requireOptionalNativeModule('ScrollEdges') ? requireNativeView('ScrollEdges') : null

export interface PickedPhoto {
  /** The photo library's own name for it. */
  id: string
  isVideo: boolean
}

export interface PhotoGridProps extends ViewProps {
  /** How many you can tick. */
  limit: number
  /** What's ticked as it opens. */
  chosen: string[]
  /** Ticked, but the app couldn't take them: they lose their tick. */
  gone: string[]
  /** Everything that's ticked now, in the order you did. */
  onChoose: (event: { nativeEvent: { photos: PickedPhoto[] } }) => void
}

/** The photo library's own picker, as part of a page. It needs no permission. */
export const PhotoGrid: ComponentType<PhotoGridProps> | null = requireOptionalNativeModule('PhotoGrid') ? requireNativeView<PhotoGridProps>('PhotoGrid') : null
