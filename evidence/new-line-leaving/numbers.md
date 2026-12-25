# NEW line after leaving Atlas

Demo, Mac, dark, window 1100×698. Atlas opened (NEW line showing), Scribe opened, Atlas again.
Pointer clicks on the sidebar tiles. Same window size on `main` (`ba40b63`) and on the head of `cloud/new-line-goes-on-leaving` (`8e20a63`).

Atlas opens at its end: the one unread reply fits with the end.

## Is the NEW line there?

| Still | `main` | head |
| --- | --- | --- |
| `1-arrived` | yes, y = 322 | yes, y = 322 |
| `2-back` | yes, y = 322 | no |

## Two named rows

Y is the top of the bright text band, in the window capture (pixels, scale 1).

| Row | `main` arrived | `main` back | head arrived | head back |
| --- | --- | --- | --- | --- |
| Northwind cut its Team plan from $12 to $10 a seat. | 248 | 248 | 248 | 283 |
| Northwind is now $2 a seat under us on Team. | 355 | 355 | 355 | 355 |

On `main`, coming back left every row where it was, and the NEW line stayed.

On the head, coming back cleared the line. Atlas was at its end, so it stayed at its end: the unread reply and everything below it kept their y (the second named row stayed at 355). Rows above the line moved down by 35 pt, the height the line had taken (the first named row went from 248 to 283). That is what staying at the end allows when the line goes.
