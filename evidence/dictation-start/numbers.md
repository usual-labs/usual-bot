# Dictation start: settled frames

iPhone 27.2 Simulator, 402×874 pt. Demo only (`USUALBOT_DEMO=1`), Forge, dark and light.
`starting` stays on "Preparing…". `empty` is a gateway that cannot stream.
Main is `91a5418`. The head stills are from `cf0e625`, before that commit was merged with later `main`.

These are settled stills. The start motion itself is not in them: once the box has finished opening, `main` and the head look the same.

Frames are in points. The box is the glass measured on the dark still (light uses the same layout; the accessibility frames matched). Caption, ✕, the level dots, Stop and Send are accessibility frames.

The level dots' accessibility frame is the "Listening" element. Its centre is compared with ✕'s centre.

## starting, dark and light

Same accessibility frames on `main` and on the head, dark and light:

| | frame |
| --- | --- |
| box | x=12 y=764 w=378 h=84 (bottom 848) |
| "Preparing…" | x=26 y=776 w=358 h=22 (bottom 798) |
| ✕ | x=18 y=808 w=34 h=34 (centre y=825) |
| dots | x=64 y=812 w=228 h=26 (centre y=825, bottom 838) |
| Stop | x=304 y=808 w=34 h=34 (centre y=825) |
| Send | x=350 y=808 w=34 h=34 (centre y=825) |

On both builds the dots sit inside the box (838 < 848), their centre is on ✕'s centre, and "Preparing…" ends 10 pt above ✕.

## empty, dark and light

Same frames on `main` and on the head, except the caption:

| | frame |
| --- | --- |
| box | x=12 y=764 w=378 h=84 (bottom 848) |
| "Listening. Your words appear when you stop." | x=26 y=776 w=358 h=22 (bottom 798) |
| ✕ | x=18 y=808 w=34 h=34 (centre y=825) |
| dots | x=64 y=812 w=228 h=26 (centre y=825, bottom 838) |
| Stop | x=304 y=808 w=34 h=34 (centre y=825) |
| Send | x=350 y=808 w=34 h=34 (centre y=825) |

The caption is one line at this text size on both builds, so the settled box is the same height preparing and listening. The height change the hosted test saw is at an accessibility size, where the listening hint wraps and "Preparing…" did not.

## What the stills do not show

On the hosted Mac test of the iPhone bar, `main`'s first layout after the box opened taking put the dots at y=216 in a box whose bottom was 220, and ✕ had moved down with them while Stop and Send were still on the one-row line. That is the motion the owner filmed. A settled still does not catch it.
