# Mac pinned unread count

Demo (`USUALBOT_DEMO=1`), Mac window 900 × 698 pt. Round 2 head is `eb02e5a` on `cloud/mac-pinned-count`, after merging `origin/main`.

Pinned Bots in the demo:

- **Atlas** — character miso, a white bun on a pale circle. One unread.
- **Scribe** — character loop, a white eel on a darker rose circle. Needs you, and one unread.
- **Ledger** — pinned only for the marked-unread stills. Marked unread, and needs you. No count.

## Capsule beside the Mac tile name

The Mac pinned tile draws a **16 pt** capsule with a **10 pt** semibold number, 6 pt after the name. The chat list and the iPhone tiles keep the 20 pt capsule and 11.5 pt number. The marked-unread dot is **9.6 pt**, the list's 12 pt dot at the same 12/20 ratio to the capsule.

Measured on the head stills (1×):

| Still | Capsule height | Number | Capsule centre vs the A's cap-height centre |
| --- | --- | --- | --- |
| head, light | 16 pt | 10 pt semibold | capsule 0.5 pt below the A's ink middle |
| head, dark | 16 pt | 10 pt semibold | capsule 0.5 pt below the A's ink middle |

The A's ink on "Atlas" runs 9 pt; its middle is the cap-height middle. 0.5 pt is within the 0.5 pt asked for. The hosted layout places the capsule on the font's cap-height middle (`aMacCountIsSixteenPointsAndSitsOnTheCapHeight`).

## Which names share the line

The tile's line is 68 pt inside a 76 pt tile, and 86 pt inside a 94 pt tile. Width is the whole name at regular weight, 6 pt, and the 16 pt capsule (or the wider capsule for a two-digit count).

| Name | Count 1 | Shares 76 pt | Shares 94 pt | Count 12 | Shares 76 pt | Shares 94 pt |
| --- | --- | --- | --- | --- | --- | --- |
| Atlas | 51 | yes | yes | 57 | yes | yes |
| Scribe | 59 | yes | yes | 65 | yes | yes |
| Bookkeeper | 90 | no | no | 96 | no | no |
| Usual Dev | 80 | no | yes | 86 | no | yes |
| Wall of Decks | 99 | no | no | 105 | no | no |
| Smoketest GTM | 113 | no | no | 119 | no | no |

At 76 pt, 2 of these 6 names share the line, with a count of 1 or of 12. At 94 pt, 3 of 6 share it, with either count. "Usual Dev" with 12 measures 86 pt, which fits the 86 pt line.

## Tile size

Hosted Mac tiles at 76 pt and 94 pt, with a count of 3, a count of 128, or the marked-unread dot, kept the same width and height as the same tile with nothing unread (`aMacCountLeavesTheTileAsItWas`).

## Rail hover

In the collapsed sidebar the Mac lists pinned chats as rows, the same as every other chat, and those rows already take `railHover`. Hovering Atlas in the demo rail showed the card with the name "Atlas" and its last line. The wide sidebar keeps the tiles, which show the name, and shows no card.

A hosted pointer test did not show the card: the test process never became the active app, and the card stays away while the window is behind others. The tests that ran check that the compact rail lists pinned chats as rows and the wide sidebar lists them as tiles. The reviewer can look with a real pointer.
