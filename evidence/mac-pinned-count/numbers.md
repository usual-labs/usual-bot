# Mac pinned unread count

Demo (`USUALBOT_DEMO=1`), Mac window 900 × 698 pt, same place on screen. `main` is `ba40b63`. Head is `b4f54b4` on `cloud/mac-pinned-count`.

Pinned Bots in the demo:

- **Atlas** — character miso, a white bun on a pale circle. One unread.
- **Scribe** — character loop, a white eel on a darker rose circle. Needs you, and one unread.
- **Ledger** — pinned only for these stills. Marked unread, and needs you. No count.

The demo's pinned names are short. A long name with a count is in the hosted test (`Wall of Decks`): the name stays as it is without a count, and the count stays on the rim.

## Contrast of the count against what is behind it

WCAG contrast of the badge fill against the pixels it sits on, sampled from the stills.

| Still | Atlas count | Contrast |
| --- | --- | --- |
| main, dark | white disc on the white bun | 1.02:1 |
| main, light | black disc on the pale bun | 13.79:1 |
| head, light | black capsule on the sidebar | 17.32:1 |
| head, dark | white capsule on the sidebar | 19.03:1 |

On main, Scribe's count is hidden: the rim shows only the amber needs-you dot. On head, Scribe shows amber on the rim and `1` beside the name.

## Tile size

Accessibility frames, two pinned tiles, Atlas:

- main: 94 × 93 pt
- head: 94 × 93 pt

Hosted Mac tiles at 76 pt and 94 pt, with a count of 3, a count of 128, or the marked-unread dot, kept the same width and height as the same tile with nothing unread (`aMacCountLeavesTheTileAsItWas`).

## Gap between name and count

The layout uses the list's `ContactIndicator` (20 pt capsule, 11.5 pt semibold number) and `NameBesideMark`'s 6 pt gap. On the head light still, Atlas's last name ink ends and the capsule fill begins 7 px later in a 1× capture, matching that 6 pt gap with antialiasing.
