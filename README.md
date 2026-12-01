# Plate Rights

Plate Rights is a browser-based printmaking studio by James Kubiniec. Give it an image and a population of agents. Each agent bids for a place on the page, wins once, and leaves one impression. Step back to see the image. Zoom in to inspect the individual marks and the decisions that put them there.

## A portrait in 10,000 impressions

![A smiling portrait assembled from colorful emoji, with dark clothing and hair against a teal background](examples/10000-agent-emoji-print.png)

This edition used **10,000 agents and 460 distinct Apple emoji**. The 279% scale lets the marks overlap. Dark clusters build the hair and vest, while pinks, golds and reds describe the face. The agents cast 50,005,000 bids using seed 17 and printed on white paper.

The SVG contains the original exported print. Each of its 10,000 placements retains its owner ID, emoji, sampled color, rotation and scale. The 460 glyph drawings travel inside the file as transparent PNGs, so the portrait keeps its appearance on devices with different emoji fonts. This print was saved in export format v7. The studio in this repository also supports selected emoji team matches and exports format v8. [Open the full SVG (16.1 MiB)](examples/10000-agent-emoji-print.svg?raw=1) · [Open the PNG preview](examples/10000-agent-emoji-print.png)

## Make a print

1. Start with the bundled *Folded spectrum* color study or James Kubiniec’s *Undulant* relief. **Import image** accepts a local picture. The image and matching process stay in your browser.
2. Choose an agent count and seed. **Run new match** starts the auction. Under **Pick emoji teams**, choose one emoji for a solo proof or several for a competition, then run the new roster. **Clear picks** and **Run full catalog** let agents choose from the whole printable palette.
3. Replay the match or scrub to a particular turn. In **Inspect print**, click a mark to see which agent placed it, which color it sampled and how it rotated and scaled the artwork.
4. Adjust **Emoji scale** or change paper color. **Export SVG** saves the complete edition, including when replay is paused partway through.

## Print a local video

Choose **Import video** and select a clip your browser can play and seek. The source stays on your device. Use **Source time** to find a frame, then choose **Print this frame**. It becomes the active image for the press, replay, inspection and ordinary SVG export.

For a moving print, choose the current press, team roster, seed, population, paper and scale. Set a segment of one to three seconds and a rate of two or four frames per second, then choose **Export animated SVG**. Sampling starts at the playhead and ends at the clip boundary. Each frame runs its own auction with the same settings. A white frame prints as blank paper. Allow at least two frame samples before the end of the clip.

The downloaded SVG loops when opened in a browser. **Preview animated print** opens it directly and **Save SVG** downloads it again. The file contains the printed frames, their source times, ownership and shared artwork. Audio is omitted. A still-image editor may display only the first frame. Increasing the agent count or frame count increases rendering time and file size. **Cancel render** stops the animation job and preserves the current still proof.

## How the competition works

The studio samples the image on a grid of up to 768 pixels on its long side. Agents bid for placements across printable areas. When an agent wins, it spends its bid and retires. On a completed 10,000-agent print, the first placement receives 10,000 bids and the last receives one. The auction runs in a Web Worker.

A **full-catalog match** uses three strategies called Highlights, Midtones and Shadows. For each winning placement, the press compares nearby source colors with the artwork in OKLab color space. The choice and pose depend on local color, nearby edges, ink coverage and the agent’s seeded preferences.

In an **emoji team match**, each selected emoji fields its own agents. Teams bid more strongly where their artwork matches the source color. Placement points reward local contrast, proximity to teammates and the color match. Each winning agent prints its team’s chosen emoji.

All 3,972 Unicode Emoji 18.0 entries are searchable. Devices with Apple Color Emoji print from the glyphs their installed font supports. Other entries have labeled reference previews. On devices without that font, agents use the bundled Twemoji and Noto vector artwork. Repeating a print with the same image, settings, seed and available artwork reproduces its choices. [Artwork credits and licenses](dist/assets/emoji/NOTICE.txt) · [Unicode Emoji 18.0 data](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt)

## Vector screens and Scriptographer

**Vector screens** offers Dot, Hatch, Stair and Object Raster, plus a team mode for competing clip-art shapes. Import an SVG to use your own mark. The importer supports solid fills and strokes, transformed groups, compound holes, simple Illustrator classes and local symbol references.

Object Raster takes its cue from Jürg Lehni’s 2006 Scriptographer drawing tool, which scaled an artist’s object according to local grayscale. Here that idea runs in the browser and produces a standalone SVG. The vector press includes solo proofs, overlapping team inks and monochrome proofs. [Lehni’s original Object Raster](https://scriptographer.org/scripts/raster-scripts/object-raster/)

## Run locally

From the repository root, serve the static site with Python 3.

```sh
python3 -m http.server 8000 --directory dist
```

Open [the studio on localhost](http://localhost:8000). To verify the auction, ownership, glyph matching, scoring and vector generation, run the tests with Node.js.

```sh
node --test tests/*.test.cjs
```

The application and bundled catalog are in [dist](dist). The [catalog builder](scripts/build-emoji-catalog.py) regenerates the fallback artwork and measured palette from pinned sources. For a hosted edition, enable GitHub Actions as the Pages source and run the included [Publish Plate Rights workflow](.github/workflows/pages.yml).
