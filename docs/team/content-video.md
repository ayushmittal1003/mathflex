# Content creation & video editing knowledge

## Output spec (Reels + Shorts from one file)

| | |
|---|---|
| Size | 1080×1920 (9:16), 30 fps |
| Codec | H.264 (yuv420p) + AAC 48 kHz, `-movflags +faststart` |
| Length | 15–45 s ideal; Instagram Reels 3–90 s; YouTube Shorts up to 3 min |
| File | MP4, under 250 MB (Admin → Social media limit) |
| Safe area | Keep text 90 px from the left, 160 px from the right, above y≈1500 (platform buttons/captions cover the bottom and right) |
| Brand | Dark background with brand red `#E11D48` / orange `#FF8A3D` glow, Inter font, white logo from `public/brand/` |

## Tools in this repo

- `scripts/reels/make_reel.py spec.json --out reel.mp4`: branded scenes (kicker, headline, maths card,
  caption, CTA card) to an MP4. `--frames-only` writes PNGs for review. Math uses matplotlib mathtext
  (`\frac`, `\lim_{x \to 0}`, `\sin^2`, `\int_0^1`, `\sum`, Greek letters). Optional `voiceover` and `music`
  (scenes stretch to fit the voiceover).
- Setup once per machine: `pip install -r scripts/reels/requirements.txt` (needs ffmpeg).
- `scripts/reels/submit_draft.mjs video.mp4 post.json`: uploads and creates drafts (never publishes).

## ffmpeg recipes for existing footage

```bash
# Trim 00:12–00:41
ffmpeg -ss 12 -to 41 -i in.mp4 -c:v libx264 -crf 20 -c:a aac out.mp4
# Landscape lecture clip → 9:16 with blurred fill
ffmpeg -i in.mp4 -filter_complex "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30[bg];[0:v]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2" -c:a copy out.mp4
# Burn subtitles from an .srt (style: bold white on black box)
ffmpeg -i in.mp4 -vf "subtitles=subs.srt:force_style='FontName=Inter,Fontsize=14,Bold=1,BorderStyle=3,Outline=1,Shadow=0,MarginV=120'" out.mp4
# Logo watermark top-left
ffmpeg -i in.mp4 -i public/brand/mathflex-logo-white-520.png -filter_complex "[1]scale=260:-1[l];[0][l]overlay=90:150" out.mp4
# Loudness normalise for social (-14 LUFS)
ffmpeg -i in.mp4 -af loudnorm=I=-14:TP=-1.5:LRA=11 -c:v copy out.mp4
```

## Voiceover

The best option is Karan recording the voiceover on a phone from the script (owner supplies the file).
A text-to-speech voice needs an API key (e.g. Google Cloud Text-to-Speech) and the owner's OK to use a synthetic voice.
Never clone or imitate Karan's voice.

## Formats that work (see marketing.md for the calendar)

"PYQ in 30 seconds", "10-second trick", "Is this chapter worth it?" (JEE weightage), "Mistake most students make"
(from aggregate wrong-answer data), formula flash, offer reel (only when a coupon or banner is live).

## Quality checklist (every reel)

- [ ] Maths worked fully and the answer double-checked
- [ ] Hook readable in under 2 seconds; one idea only
- [ ] All text inside the safe area at phone size; maths card legible
- [ ] CTA with the right link + UTM (`utm_source=instagram|youtube&utm_medium=reel&utm_campaign=<slug>`)
- [ ] No claims that aren't in `company.md`; no student data; licensed audio only
- [ ] ffprobe: 1080x1920, h264, aac, duration in range
