#!/usr/bin/env python3
"""Build a branded MathFlex reel (1080x1920 MP4, H.264 + AAC) from a JSON spec.

Usage:
    python scripts/reels/make_reel.py spec.json [--out reel.mp4] [--frames-only]

Needs: ffmpeg on PATH, and `pip install -r scripts/reels/requirements.txt` (Pillow, matplotlib).
Math is drawn with matplotlib's mathtext (LaTeX-like syntax, no TeX install needed).

Spec (see scripts/reels/example.json):
{
  "theme": "dark" | "light",
  "voiceover": "optional/path.mp3",        # scenes then follow the voiceover length if longer
  "music": "optional/path.mp3", "music_volume": 0.12,
  "scenes": [
    {"duration": 3, "kicker": "JEE MAIN PYQ", "text": "Headline or question",
     "math": "\\\\lim_{x\\\\to 0} \\\\frac{\\\\sin x}{x}", "caption": "Subtitle line", "highlight": "word"}
  ],
  "cta": {"text": "Full chapter, free preview", "url": "mathflex.in/chapter/limits"}
}
Text stays inside the 9:16 safe area (clear of Instagram/YouTube buttons at the bottom and right).
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1080, 1920
FPS = 30
SAFE_X = 90  # left/right margin
SAFE_RIGHT = 160  # keep clear of the like/comment/share column
ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / "public" / "brand"
RED = (225, 29, 72)
ORANGE = (255, 138, 61)
THEMES = {
    "dark": {"bg": (11, 11, 15), "fg": (250, 250, 250), "muted": (170, 170, 185), "logo": "mathflex-logo-white-520.png", "card": (24, 24, 30)},
    "light": {"bg": (250, 250, 250), "fg": (20, 20, 24), "muted": (90, 96, 112), "logo": "mathflex-logo-black-520.png", "card": (255, 255, 255)},
}


def font(weight: str, size: int) -> ImageFont.FreeTypeFont:
    for path in (f"/usr/share/fonts/opentype/inter/Inter-{weight}.otf", f"/Library/Fonts/Inter-{weight}.otf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size)


def wrap(draw: ImageDraw.ImageDraw, text: str, f: ImageFont.FreeTypeFont, width: int) -> list[str]:
    lines: list[str] = []
    for para in text.split("\n"):
        words, line = para.split(), ""
        for w in words:
            test = f"{line} {w}".strip()
            if draw.textlength(test, font=f) <= width:
                line = test
            else:
                if line:
                    lines.append(line)
                line = w
        lines.append(line)
    return lines


def render_math(expr: str, color: tuple[int, int, int], max_w: int, max_h: int) -> Image.Image:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig = plt.figure(figsize=(0.01, 0.01), dpi=300)
    fig.text(0, 0, f"${expr}$", fontsize=40, color=[c / 255 for c in color])
    tmp = Path(tempfile.mkstemp(suffix=".png")[1])
    fig.savefig(tmp, dpi=300, transparent=True, bbox_inches="tight", pad_inches=0.05)
    plt.close(fig)
    img = Image.open(tmp).convert("RGBA")
    tmp.unlink(missing_ok=True)
    scale = min(max_w / img.width, max_h / img.height, 1.6)
    return img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.LANCZOS)


def background(theme: dict) -> Image.Image:
    bg = Image.new("RGB", (W, H), theme["bg"])
    glow = Image.new("RGB", (W, H), theme["bg"])
    d = ImageDraw.Draw(glow)
    d.ellipse((-300, -350, 900, 650), fill=RED)
    d.ellipse((500, 1500, 1500, 2400), fill=ORANGE)
    glow = glow.filter(ImageFilter.GaussianBlur(220))
    return Image.blend(bg, glow, 0.35 if theme is THEMES["dark"] else 0.18)


def draw_scene(scene: dict, theme: dict, index: int, total: int) -> Image.Image:
    img = background(theme)
    d = ImageDraw.Draw(img)
    logo_path = BRAND / theme["logo"]
    if logo_path.exists():
        logo = Image.open(logo_path).convert("RGBA")
        logo = logo.resize((300, int(logo.height * 300 / logo.width)), Image.LANCZOS)
        img.paste(logo, (SAFE_X, 150), logo)
    # progress dots
    for i in range(total):
        x = W - SAFE_X - (total - i) * 34
        d.rounded_rectangle((x, 170, x + 22, 182), radius=6, fill=RED if i <= index else theme["muted"])

    text_w = W - SAFE_X - SAFE_RIGHT
    y = 420
    if scene.get("kicker"):
        f = font("ExtraBold", 40)
        d.text((SAFE_X, y), scene["kicker"].upper(), font=f, fill=RED)
        y += 80
    if scene.get("text"):
        size = 84 if len(scene["text"]) < 60 else 68 if len(scene["text"]) < 120 else 56
        f = font("ExtraBold", size)
        hl = (scene.get("highlight") or "").lower()
        for line in wrap(d, scene["text"], f, text_w):
            x = SAFE_X
            for word in line.split(" "):
                fill = RED if hl and hl in word.lower() else theme["fg"]
                d.text((x, y), word, font=f, fill=fill)
                x += d.textlength(word + " ", font=f)
            y += int(size * 1.22)
        y += 40
    if scene.get("math"):
        m = render_math(scene["math"], theme["fg"], text_w - 60, 520)
        card_h = m.height + 80
        d.rounded_rectangle((SAFE_X - 10, y, W - SAFE_RIGHT + 50, y + card_h), radius=36, fill=theme["card"])
        img.paste(m, (SAFE_X + (text_w + 40 - m.width) // 2, y + 40), m)
        y += card_h + 40
    if scene.get("caption"):
        f = font("Bold", 46)
        lines = wrap(d, scene["caption"], f, text_w)
        cy = 1340
        for line in lines[:3]:
            tw = d.textlength(line, font=f)
            d.rounded_rectangle((SAFE_X - 16, cy - 8, SAFE_X + tw + 16, cy + 62), radius=14, fill=(0, 0, 0))
            d.text((SAFE_X, cy), line, font=f, fill=(255, 255, 255))
            cy += 78
    return img


def draw_cta(cta: dict, theme: dict) -> Image.Image:
    img = background(theme)
    d = ImageDraw.Draw(img)
    logo_path = BRAND / theme["logo"]
    if logo_path.exists():
        logo = Image.open(logo_path).convert("RGBA")
        logo = logo.resize((560, int(logo.height * 560 / logo.width)), Image.LANCZOS)
        img.paste(logo, ((W - logo.width) // 2, 640), logo)
    f = font("ExtraBold", 64)
    y = 900
    for line in wrap(d, cta.get("text", "Watch the full chapter"), f, W - 2 * SAFE_X):
        d.text(((W - d.textlength(line, font=f)) // 2, y), line, font=f, fill=theme["fg"])
        y += 80
    if cta.get("url"):
        fu = font("Bold", 48)
        tw = d.textlength(cta["url"], font=fu)
        d.rounded_rectangle(((W - tw) // 2 - 40, y + 40, (W + tw) // 2 + 40, y + 140), radius=50, fill=RED)
        d.text(((W - tw) // 2, y + 62), cta["url"], font=fu, fill=(255, 255, 255))
    return img


def probe_seconds(path: str) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True, check=True)
    return float(out.stdout.strip() or 0)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("spec")
    ap.add_argument("--out", default=None)
    ap.add_argument("--frames-only", action="store_true", help="write the scene PNGs next to the output and stop")
    args = ap.parse_args()
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is not installed")

    spec_path = Path(args.spec).resolve()
    spec = json.loads(spec_path.read_text())
    theme = THEMES.get(spec.get("theme", "dark"), THEMES["dark"])
    out = Path(args.out or spec.get("output") or spec_path.with_suffix(".mp4")).resolve()
    rel = lambda p: str((spec_path.parent / p).resolve()) if p else None  # noqa: E731
    scenes = spec["scenes"]
    frames = [draw_scene(s, theme, i, len(scenes)) for i, s in enumerate(scenes)]
    durations = [float(s.get("duration", 3)) for s in scenes]
    if spec.get("cta"):
        frames.append(draw_cta(spec["cta"], theme))
        durations.append(float(spec["cta"].get("duration", 2.5)))

    voice = rel(spec.get("voiceover"))
    if voice:
        extra = probe_seconds(voice) + 0.4 - sum(durations)
        if extra > 0:  # stretch scenes evenly so the picture lasts as long as the voice
            durations = [d + extra / len(durations) for d in durations]

    work = Path(tempfile.mkdtemp(prefix="reel-"))
    for i, fr in enumerate(frames):
        fr.save(work / f"s{i:02d}.png")
    if args.frames_only:
        dest = out.parent / f"{out.stem}-frames"
        shutil.copytree(work, dest, dirs_exist_ok=True)
        print(f"frames: {dest}")
        return

    # One clip per scene with a short fade, then join; audio is voice + quiet music, or silence.
    clips = []
    for i, dur in enumerate(durations):
        clip = work / f"c{i:02d}.mp4"
        fade = min(0.25, dur / 4)
        subprocess.run([
            "ffmpeg", "-loglevel", "error", "-y", "-loop", "1", "-t", f"{dur:.3f}", "-i", str(work / f"s{i:02d}.png"),
            "-vf", f"fps={FPS},format=yuv420p,fade=t=in:st=0:d={fade},fade=t=out:st={dur - fade:.3f}:d={fade}",
            "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-r", str(FPS), str(clip),
        ], check=True)
        clips.append(clip)
    (work / "list.txt").write_text("".join(f"file '{c}'\n" for c in clips))
    video = work / "video.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(work / "list.txt"), "-c", "copy", str(video)], check=True)

    total = sum(durations)
    music = rel(spec.get("music"))
    inputs = ["-i", str(video)]
    if voice and music:
        inputs += ["-i", voice, "-i", music]
        audio = f"[2:a]volume={spec.get('music_volume', 0.12)},atrim=0:{total:.3f}[m];[1:a][m]amix=inputs=2:duration=longest,atrim=0:{total:.3f}[a]"
    elif voice or music:
        inputs += ["-i", voice or music]
        vol = 1.0 if voice else spec.get("music_volume", 0.25)
        audio = f"[1:a]volume={vol},atrim=0:{total:.3f},apad=whole_dur={total:.3f}[a]"
    else:
        inputs += ["-f", "lavfi", "-t", f"{total:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
        audio = "[1:a]anull[a]"
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        "ffmpeg", "-loglevel", "error", "-y", *inputs, "-filter_complex", audio, "-map", "0:v", "-map", "[a]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-t", f"{total:.3f}", "-movflags", "+faststart", str(out),
    ], check=True)
    shutil.rmtree(work, ignore_errors=True)
    print(f"reel: {out} ({total:.1f}s, {out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
