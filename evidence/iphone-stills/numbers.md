# iPhone stills

Device: iPhone Simulator, iOS 27.2, 402×874 pt. Every still is 1206×2622 px, scale 3.
Demo only (`SIMCTL_CHILD_USUALBOT_DEMO=1`). Contrast is WCAG relative luminance of the sampled pixels.

The picture viewer forces a dark colour scheme, so the light and dark appearance stills of the viewer look the same.

## Item 1: picture counter

Chat: Forge. Picture: `search-phone.png`, 4 of 4, whose blue header sits under the counter.

| State | Glyph | Fill beside the glyph | Contrast |
| --- | --- | --- | --- |
| Before, light | (207, 211, 250) | (95, 109, 235) | 2.94:1 |
| Before, dark | (207, 211, 250) | (95, 109, 235) | 2.94:1 |
| After, light | (255, 255, 255) | (91, 97, 163) | 5.70:1 |
| After, dark | (255, 255, 255) | (91, 97, 163) | 5.70:1 |


Retaken after the close button got the same backing and the capsule was set to the buttons' height. Scale 3. Heights are the outer span where the shape differs from the blue header beside it.

| Still | Capsule height | Close button height | Capsule fill | Button fill |
| --- | --- | --- | --- | --- |
| After, light | 112 px, 37.3 pt (y 223–334) | 115 px, 38.3 pt (y 222–336) | (71, 77, 143) | (70, 77, 142) |
| After, dark | 112 px, 37.3 pt | 115 px, 38.3 pt | (70, 77, 143) | (69, 76, 141) |

The fills match within 2 levels. The heights differ by 1 pt, from the antialiased edge.

Same picture, glass capsule only, white caption (tried, not kept): glyph (255, 255, 255) on (112, 126, 247), 3.49:1.

Dark picture: Forge `search-desktop.png`, 2 of 4. The picture is letterboxed, so the counter sits on the black backdrop.

| State | Glyph | Fill | Contrast |
| --- | --- | --- | --- |
| After, light | (255, 255, 255) | (38, 38, 38) | 15.13:1 |
| After, dark | (255, 255, 255) | (33, 33, 33) | 16.10:1 |

A light picture under the counter was not captured. See the pull request.

Files: `1-before-light.png`, `1-before-dark.png`, `1-after-light.png`, `1-after-dark.png`. `1-before.png` and `1-after.png` are the light stills. `1-after-dark-picture-light.png` and `1-after-dark-picture-dark.png` are the letterboxed desktop picture.

## Item 2: table row lines

Left out: not reproduced on main. Chat: Atlas, the vector-database table. Card fill is (240, 240, 240) in light and (32, 32, 32) in dark. Each line is 3 px at this scale (1 pt).

Row line (`Theme.cardOnGlassEdge`):

| Appearance | Text size | Line | Fill | Contrast |
| --- | --- | --- | --- | --- |
| Light | Large | (216, 216, 216) | (240, 240, 240) | 1.25:1 |
| Light | xxLarge | (216, 216, 216) | (240, 240, 240) | 1.25:1 |
| Dark | Large | (54, 54, 54) | (32, 32, 32) | 1.35:1 |
| Dark | xxLarge | (54, 54, 54) | (32, 32, 32) | 1.35:1 |

Header line:

| Appearance | Text size | Line | Fill | Contrast |
| --- | --- | --- | --- | --- |
| Light | Large | (188, 188, 188) | (240, 240, 240) | 1.67:1 |
| Dark | Large | (76, 76, 76) | (32, 32, 32) | 1.90:1 |
| Dark | xxLarge | (76, 76, 76) | (32, 32, 32) | 1.90:1 |

Dark row lines already match light, at Large and at xxLarge. No after stills.

Files: `2-before-light-large.png`, `2-before-dark-large.png`, `2-before-light-xxlarge.png`, `2-before-dark-xxlarge.png`.
