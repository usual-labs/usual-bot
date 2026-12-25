# Load earlier messages

Demo, `USUALBOT_DEMO=1`, Scout. iPhone 17 Pro Simulator, dark, unless noted.

- `iphone-fling-and-press.mov`: a fling up Scout's chat ends at **Load earlier messages**, then a press shows the older notes with Scout note 176 kept in place.
- `fling-frame-timestamps.csv`: presentation timestamps from `ffmpeg -fps_mode passthrough`.
- `fling-end-strip.png`: frames as the fling reaches the button.
- `load-strip.png`: the button, then the older notes with note 176 still where it was. Loading lasted less than one 20 fps frame, so it is not in this strip.
- `iphone-fling-before-fill-loading.png`: a fling that reached the top before the opening fill finished, with **Loading** in the button's place.
- `iphone-dark-button.png`, `iphone-light-button.png`, `mac-dark-button.png`: the button at rest.
- `iphone-fling-at-open.mp4`: the recording starts on search, Scout opens, and a fling within the first second rests on **Loading**. The rest of the window then arrives above, and the notes on screen stay where they were.
