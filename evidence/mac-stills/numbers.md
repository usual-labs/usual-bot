# Mac stills

Scale 1.0: one pixel is one point. The display is 1280×800, and each window still is the window's own size in points. Demo only (`USUALBOT_DEMO=1`). No microphone, no real call, no sign-in. Approval cards were left alone.

## Item 1 — ⌥Space panel bubbles

Fill against the panel, and the reply text on that fill. Before stills are today's `main`. After stills are the batch head.

| Still | Fill | Panel | Fill / panel | Ink | Ink / fill |
| --- | --- | --- | --- | --- | --- |
| Before, light, over a light window | (238, 238, 238) | (250, 250, 250) | 1.11 | (17, 17, 17) | 16.28 |
| After, light, over a light window | (255, 255, 255) | (250, 250, 250) | 1.04 | (17, 17, 17) | 18.88 |
| Before, light, over a dark window | (177, 177, 177) | (186, 186, 186) | 1.11 | (17, 17, 17) | 8.81 |
| After, light, over a dark window | (255, 255, 255) | (179, 179, 179) | 2.10 | (17, 17, 17) | 18.88 |
| Before, dark, over a light window | (102, 102, 102) | (94, 94, 94) | 1.13 | (240, 240, 240) | 5.04 |
| After, dark, over a light window | (107, 107, 107) | (94, 94, 94) | 1.22 | (240, 240, 240) | 4.68 |
| Before, dark, over a dark window | (35, 35, 35) | (24, 24, 24) | 1.13 | (240, 240, 240) | 13.79 |
| After, dark, over a dark window | (34, 34, 34) | (15, 15, 15) | 1.21 | (240, 240, 240) | 13.96 |

On `main` the fill sits about 1.1:1 from the glass. The reply already clears 4.5:1. `Theme.cardOnGlass` is solid white in light, which the after stills use. In dark it is 11% white. On the measured panel (94, 94, 94) that fill is about (112, 112, 112), and (240, 240, 240) on it is 4.35:1. The panel bubbles use 8% white in dark instead, and the after still measures 4.68:1.

The main window's reply bubble and your bubble are pixel-equal before and after, light and dark (`1-before-main-*.png`, `1-after-main-*.png`). The reply fill stays (240, 240, 240) in light and (32, 32, 32) in dark. Other pixels in those window stills differ at the approval buttons and the window edge.

`TableCard` uses the same `.fill.tertiary` on glass. The Forge panel replies have no table. Atlas's chat has one, and the panel still after a made-up line (`1-table-panel.png`) showed the reply field with no table on screen. `TableCard` is unchanged.

## Item 2 — long draft in the Mac message box

Left out: not reproduced. `2-before.png`, draft scrolled to the end, eight lines. The last line's glyphs sit on rows 626–633. Rows 634–637 hold only the descenders of `g`. Row 638 and below are the box fill, with no ink. `2-before-zoom.png`, one zoom step up, scrolled to the start: the last visible line ends at row 632, and row 633 and below are empty. No part of a ninth line.

## Item 3 — Routines window with a result open

Before, window 520×640, Inbox result open (`3-before.png`):

- The list is cut on both sides. At y=70 the list ink starts at x=0. The divider is at x=130, so the list is 130 pt wide.
- With the result closed at 520 (`3-before-closed.png`), the list sits inside the window.

After, the window grew to 623×640 with the result still open (`3-after.png`):

- Segmented control x=30 to x=233. The divider is at x=233. The list's left and right edges are inside the window.
- "4 hours ago" is whole.

With the result closed, the window can be 520 again (`3-after-closed.png`). The minimum goes back to 520.

## Item 4 — Stop and Send while dictating

Left out: not reproduced at rest. Window 448 pt. Demo dictation (`USUALBOT_SHOW_DICTATION=1`), no microphone.

`4-before.png` and `4-before-two-lines.png` are from `main`. On those stills the right-hand control is the plus, and Stop does not cover it. A later still of the same unchanged message box, with Send showing, one line and two lines of words:

- Stop's circle ends at x=385, y=646–673.
- Send is x=392–419, y=646–673.
- Gap: 6 pt. The circles do not overlap.

The slide-in was not judged.

## Item 5 — failed call line

Left out: the 3.93:1 fault was not reproduced. State from `USUALBOT_SHOW_CALL=failed`, no real call.

- Light: ink (92, 92, 92) on (247, 247, 247) = 6.24:1
- Dark: ink (158, 158, 158) on (21, 21, 21) = 6.82:1

The line sits on the pane above the call tray. Scrolling the chat moved cards and bubbles, and none of them showed through under the line, so a card and a bubble could not be placed under the text.
