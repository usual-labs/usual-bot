/** The part of noVNC's RFB (`@novnc/novnc`, which ships no types) that BotScreen's view uses. */
declare module '@novnc/novnc' {
  export interface RFBOptions {
    shared?: boolean
    credentials?: { username?: string; password?: string; target?: string }
    wsProtocols?: string[]
  }

  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, urlOrChannel: string | WebSocket | object, options?: RFBOptions)
    viewOnly: boolean
    scaleViewport: boolean
    clipViewport: boolean
    resizeSession: boolean
    focusOnClick: boolean
    showDotCursor: boolean
    background: string
    qualityLevel: number
    compressionLevel: number
    disconnect(): void
    focus(options?: FocusOptions): void
    blur(): void
    sendKey(keysym: number, code: string | null, down?: boolean): void
    sendCtrlAltDel(): void
    clipboardPasteFrom(text: string): void
    /** @internal Turns key presses into keysyms; replaced to send ⌘ as Control. */
    _keyboard?: { onkeyevent: (keysym: number, code: string, down: boolean, numlock?: boolean | null, capslock?: boolean | null) => void }
  }
}
