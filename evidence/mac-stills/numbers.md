# Mac stills

Scale 1.0: one pixel is one point. Display 1280×800. Demo only (`USUALBOT_DEMO=1`).

## Item 1 — ⌥Space panel bubbles

Before, agent bubble fill against the panel, and the reply text on that fill.

| Still | Fill | Panel | Fill / panel | Ink | Ink / fill |
| --- | --- | --- | --- | --- | --- |
| Light, over a light window | (238, 238, 238) | (250, 250, 250) | 1.11 | (17, 17, 17) | 16.28 |
| Light, over a dark window | (177, 177, 177) | (186, 186, 186) | 1.10 | (17, 17, 17) | 8.81 |
| Dark, over a dark window | (35, 35, 35) | (24, 24, 24) | 1.13 | (240, 240, 240) | 13.79 |
| Dark, over a light window | (102, 102, 102) | (94, 94, 94) | 1.13 | (240, 240, 240) | 5.04 |
| Light, over the main window | (239, 239, 239) | (248, 248, 248) | 1.08 | (17, 17, 17) | 16.42 |

The text already clears 4.5:1. The fill barely leaves the glass.

`TableCard` uses the same `.fill.tertiary` on glass. The demo's panel replies have no table, so that surface was not on the panel. Left unchanged.

## Item 2 — long draft in the Mac message box

Left out: not reproduced. Still `2-before.png`, draft scrolled to the end, eight lines. Last line's glyphs sit on rows 623–633. Rows 634–636 hold only the descenders of `g`. Row 638 and below are empty. No part of a ninth line. Same at one zoom step up (`2-before-zoom.png`).

## Item 3 — Routines window with a result open

Before, window 520×640, Inbox result open (`3-before.png`):

- List column x=0 to x=129 (130 pt). Divider at x=130. Panel takes the rest.
- "List" ink starts at x=1. The warning starts at x=0. Inbox's blue ends at x=129, on the divider.
- With the result closed at 520 (`3-before-closed.png`), the same list is inside the window: segmented control x=30 to x=254.

Widened with the result still open: at 622 pt, "4 hours ago" still reads "4 hours a…". At 623 pt the time label is whole and the list's left and right edges sit inside the window. Panel width is 390 pt.

## Item 4 — Stop and Send while dictating

Left out: not reproduced at rest. Window 448 pt. Demo dictation (`USUALBOT_SHOW_DICTATION=1`), no microphone.

One line (`4-before.png`) and two lines (`4-before-two-lines.png`), same frames:

- Stop: x=358–385, y=646–673 (28×28)
- Send: x=392–419 (28 wide)
- Gap: x=386–391, 6 pt. The circles do not overlap.

## Item 5 — failed call line

Left out: the 3.93:1 fault was not reproduced. State from `USUALBOT_SHOW_CALL=failed`, no real call.

- Light: ink (92, 92, 92) on (247, 247, 247) = 6.24:1
- Dark: ink (158, 158, 158) on (22, 22, 22) = 6.75:1

The line sits on the pane colour behind the message box. A chat card and a bubble did not show through under the text, so those two grounds could not be placed under the line.
