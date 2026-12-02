"""Build a synchronized film plate from matching source, print, and detail frames.

Requires ffmpeg with libx264, Pillow with animated WebP, and a TrueType font.
Example: python scripts/compose-comparison.py concert --work ./comparison-work
The work folder holds {study}-detail/f000.png etc. from render-comparison-detail.cjs.
"""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "dist" / "assets"
VIEWS = Path(__file__).with_name("comparison-views.json")


def font_path(provided):
    for path in (provided, "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if path and Path(path).is_file():
            return path
    raise ValueError("Pass a bold TrueType font with --font")


def run_ffmpeg(args, **kwargs):
    return subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", *args],
                          check=True, **kwargs)


def tab(text, font, pad, bg="#18171b", fg="#fffaf1"):
    left, top, right, bottom = font.getbbox(text)
    image = Image.new("RGBA", (right-left + 2*pad, bottom-top + 2*pad), bg)
    ImageDraw.Draw(image).text((pad-left, pad-top), text, font=font, fill=fg)
    return image


def make_overlays(work, study, view, font):
    w, h = view["size"]
    side = view["side"]
    margin = round(w * .014)
    title = ImageFont.truetype(font, round(w * .04))
    tag = tab("B1", ImageFont.truetype(font, round(w * .033)), round(w * .0045))
    labels = [tab(label, title, round(w * .009))
              for label in ("A   Source", "B   Emoji print", "B1   Enlarged detail")]
    for key, title_image in zip(("source", "detail"), (labels[0], labels[2])):
        title_image.save(work / f"{study}-{key}-tab.png")
    out = work / f"{study}-locator"
    out.mkdir(exist_ok=True)
    outer = max(3, round(w * .005))
    inner = max(2, round(w * .0028))
    for frame, (x, y) in enumerate(view["locations"]):
        # Both strokes are outside the exact sampled square. Its contents remain visible.
        layer = Image.new("RGBA", (w, h))
        draw = ImageDraw.Draw(layer)
        for grow, color in ((outer, "#111111"), (inner, "#ffffff")):
            draw.rectangle((x-grow, y-grow, x+side-1+grow, y+side-1+grow),
                           outline=color, width=grow)
        tag_y = y - outer - tag.height if y >= outer + tag.height else y + side + outer
        tag_y = min(max(0, tag_y), h - tag.height)
        layer.alpha_composite(tag, (min(x, w-tag.width), tag_y))
        layer.alpha_composite(labels[1], (margin, margin))
        layer.save(out / f"f{frame:03}.png", compress_level=1)


def encode_plate(work, study, view, still=False):
    w, h = view["size"]
    margin = round(w * .014)
    frames = len(view["locations"])
    source = ASSETS / f"{study}-source.mp4"
    printed = ASSETS / f"{study}-print.mp4"
    # image2 discovers the sequence length when it opens the input. Starting an
    # encode against an in-progress folder can silently freeze the missing tail.
    for folder in ("detail", "locator"):
        for i in range(1 if still else frames):
            image = work / f"{study}-{folder}" / f"f{i:03}.png"
            with Image.open(image) as png:
                expected = (w, w if folder == "detail" else h)
                if png.size != expected:
                    raise ValueError(f"{image} should measure {expected}")
                png.verify()
    common = ["-threads", "2"]
    def sequence(folder):
        return [*common, "-framerate", "24", "-i", str(work / f"{study}-{folder}" / "f%03d.png")]
    inputs = [*common, "-i", str(source), *common, "-i", str(printed),
              *sequence("detail"), *sequence("locator"),
              "-i", str(work / f"{study}-source-tab.png"),
              "-i", str(work / f"{study}-detail-tab.png")]
    # Keep the native YUV print sample grid. Only the source may need fitting.
    filter_graph = (
        f"[0:v]scale={w}:{h}:flags=lanczos,setsar=1[src];"
        f"[src][4:v]overlay={margin}:{margin}[a];"
        f"[1:v][3:v]overlay=0:0[b];"
        f"[2:v]scale={w}:{w}:out_color_matrix=bt709,format=yuv420p,setsar=1[detail];"
        f"[detail][5:v]overlay={margin}:{margin}[c];"
        "[a][b][c]vstack=inputs=3:shortest=1,setsar=1[out]"
    )
    with tempfile.TemporaryDirectory(dir=work) as temp:
        tmp = Path(temp)
        if still:
            destination = tmp / "plate.jpg"
            args = ["-frames:v", "1", "-c:v", "mjpeg", "-q:v", "2"]
        else:
            destination = tmp / "plate.mp4"
            args = ["-frames:v", str(frames), "-r", "24", "-c:v", "libx264",
                    "-preset", view.get("preset", "veryfast"), "-crf", str(view["crf"]), "-profile:v", "high",
                    "-threads", "4", "-pix_fmt", "yuv420p", "-color_primaries", "bt709",
                    "-colorspace", "bt709", "-color_trc", "bt709", "-movflags", "+faststart"]
        if not still and "maxrateKbps" in view:
            rate = view["maxrateKbps"]
            args += ["-maxrate", f"{rate}k", "-bufsize", f"{rate//2}k"]
        run_ffmpeg([*inputs, "-filter_complex_threads", "2", "-filter_complex", filter_graph,
                    "-map", "[out]", "-an", *args, str(destination)])
        if not still:
            result = subprocess.check_output([
                "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                "stream=nb_frames", "-of", "csv=p=0", str(destination)
            ], text=True).strip()
            if int(result) != frames:
                raise ValueError(f"Encoded {result} of {frames} frames")
        final = ASSETS / f"{study}-comparison{destination.suffix}"
        shutil.copyfile(destination, final)
        print(f"{final.name} {final.stat().st_size:,} bytes", flush=True)


def webp(work, study, view):
    w, h = view["size"]
    h = h*2+w
    preview_width = view.get("previewWidth", w)
    preview_height = int(2*round(h*preview_width/w/2))
    start, count = view["excerpt"]
    # Every selected pair of original 24 fps frames advances the 12 fps preview once.
    args = ["-threads", "2", "-i", str(ASSETS / f"{study}-comparison.mp4"),
            "-vf", f"select=between(n\\,{start}\\,{start+2*count-1})*not(mod(n-{start}\\,2)),scale={preview_width}:{preview_height}:flags=lanczos",
            "-vsync", "0", "-frames:v", str(count), "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    with tempfile.TemporaryDirectory(dir=work) as temp:
        raw = Path(temp) / "excerpt.rgb"
        with raw.open("wb") as stream:
            run_ffmpeg(args, stdout=stream)
        frame_bytes = preview_width*preview_height*3
        if raw.stat().st_size != frame_bytes*count:
            raise ValueError("Unexpected preview frame count")
        frames = []
        with raw.open("rb") as stream:
            for _ in range(count):
                frames.append(Image.frombytes("RGB", (preview_width, preview_height), stream.read(frame_bytes)))
        output = Path(temp) / "plate.webp"
        ticks = [round((i+1)*1000/12)-round(i*1000/12) for i in range(count)]
        frames[0].save(output, save_all=True, append_images=frames[1:], loop=0, duration=ticks,
                       quality=view["webpQuality"], method=3, minimize_size=False)
        final = ROOT / "examples" / f"{study}-comparison.webp"
        shutil.copyfile(output, final)
        print(f"{final.name} {final.stat().st_size:,} bytes for {count} frames", flush=True)


def main():
    views = json.loads(VIEWS.read_text())
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("study", choices=views)
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--font")
    parser.add_argument("--part", choices=("all", "overlays", "poster", "film", "preview"), default="all")
    args = parser.parse_args()
    args.work.mkdir(exist_ok=True, parents=True)
    view = views[args.study]
    if args.part in ("all", "overlays"):
        make_overlays(args.work, args.study, view, font_path(args.font))
    if args.part in ("all", "poster"):
        encode_plate(args.work, args.study, view, still=True)
    if args.part in ("all", "film"):
        encode_plate(args.work, args.study, view)
    if args.part in ("all", "preview"):
        webp(args.work, args.study, view)


if __name__ == "__main__":
    main()
