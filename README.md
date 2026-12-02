# Raster Rodeo

Raster Rodeo is a browser-based printmaking studio by James Kubiniec. Give it a picture and up to 15,000 agents. Each agent bids for a spot on the page, leaves one mark, and retires. From a distance the marks form a picture. Up close you can inspect the decision behind each one.

[Open the studio](https://jkubiniec.github.io/raster-rodeo/) · [Source on GitHub](https://github.com/jkubiniec/raster-rodeo) · [Original edition, v1.0.0](https://github.com/jkubiniec/raster-rodeo/tree/v1.0.0)

## Gallery

These replays follow the original auction order. Each holds on the finished print before looping.

### A portrait in 10,000 emoji

![Scattered emoji accumulate on white paper until they form a smiling portrait with dark hair, a vest and a teal background.](examples/portrait-replay.gif)

**10,000 agents · 460 distinct Apple emoji · 279% scale.** The marks overlap densely enough to build facial features and shadows. On this print the first spot drew 10,000 bids and the last drew one, for 50,005,000 bids in all. The exported SVG keeps every agent’s mark editable as a placement and embeds the glyph images so the portrait travels with its colors intact. [View the still portrait (PNG)](examples/10000-agent-emoji-print.png) · [Download the original print (SVG, 16.1 MiB)](examples/10000-agent-emoji-print.svg?raw=1)

### Folded spectrum

![Red strawberries, green broccoli and blue butterflies collect into a ribbon that loops over white paper.](examples/folded-spectrum-replay.gif)

**3,000 agents · three emoji teams · 115% scale.** Each team can print only its own emoji. The strawberry, broccoli and butterfly agents bid most strongly where their colors fit the ribbon. The smaller scale leaves enough paper showing to pick out individual marks.

### Undulant

![Cyan, gold and magenta silhouettes build a rippling relief on black paper, with brighter colors appearing where shapes overlap.](examples/undulant-replay.gif)

**3,000 agents · three vector teams · 170% scale.** Swallows, oak leaves and hares redraw a side view of Kubiniec’s *Undulant* relief. Each team prints in a single ink. Screen blending between the team layers makes their intersections brighter.

A second study pans, rotates and zooms across the original photograph. Watch the relief on the left and its 10,000-emoji print on the right at 24 fps. [Watch the moving comparison](https://jkubiniec.github.io/raster-rodeo/assets/undulant-motion-proof.mp4)

### Ribbon current in motion

A 15-second color ribbon folds and crosses itself. Each of 10,000 agents carries its emoji through the moving bands. The example uses 285% scale, 24 fps and seed 17. [Open the moving study](https://jkubiniec.github.io/raster-rodeo/?study=ribbon-current) · [Watch the MP4 print](https://jkubiniec.github.io/raster-rodeo/assets/ribbon-current-print.mp4)

## Make a print or a clip

1. Open the studio and choose *Folded spectrum*, *Undulant* or an image from your device. The emoji press starts with 10,000 agents at 285% scale. For a denser still, choose **15,000** under **Agents**, then **Run new match**. You can also change the scale and seed.
2. In **Emoji raster**, run the full catalog for automatic color matching. To give each team a specific mark, use **Pick emoji teams**, select two or more, then **Run team match**. One pick makes a solo proof. **Vector screens** lets you use Dot, Hatch, Stair, the built-in shapes or your own SVG mark.
3. Run the match and scrub through its turns. In **Inspect print**, select a mark to see which agent won. For emoji, the inspector also shows the source color, rotation and scale. Choose **Export PNG** for a finished image, **Export SVG** to edit the placements, or **Save replay GIF** to watch the sheet fill up from the first turn. All three include the whole match even if replay is paused.
4. On an iPhone, **Export PNG** opens **Save to Photos**. Tap **Share PNG**, then **Save Image** in the iOS share sheet. If file sharing is unavailable, touch and hold the full-resolution preview and choose **Save to Photos** or **Save Image**. **Save to Files** is also available.

### Print a moving image

Choose **Import video** to print a clip from your device, or open the [moving ribbon study](https://jkubiniec.github.io/raster-rodeo/?study=ribbon-current). Import starts a silent MP4 of the entire clip at 960 pixels on the long edge. The studio follows the source frame rate up to 24 fps, including 23.976 fps. A 24 fps clip gets one tracking update and one printed frame per source frame. When the source rate is unavailable, the studio uses 24 fps. Video imports use 10,000 emoji agents at 285% scale by default. To print all frames with 15,000 agents, choose **15,000** under **Agents** before importing. The press uses your selected emoji teams, or the full catalog if you haven’t picked any. Keep the studio open while it renders. The preview shows the frames as they are printed.

In **Track emoji together**, the first printable frame assigns each agent a glyph. On the next frame, the tracker compares local color and texture with the preceding frame. Each agent starts with its last position, size and angle. Nearby agents with compatible motion share their estimates, so a group can spread as the image zooms in or turn together as the camera rotates. On a band of color that folds or stretches, crowded agents can move toward nearby open space in the same pigment. An occluded mark keeps its original owner and glyph. Fast cuts and featureless areas can still make a match ambiguous.

The motion search runs once per frame in a Web Worker. Thousands of agents reuse the results and exchange motion locally. The finished MP4 plays in the native video player.

When the movie is ready, use **Play print** or the native player controls. On iPhone, tap **Save to Photos**, then **Save Video**. If the browser offers **Save to Files**, save the MP4, open it in Files, tap Share and choose **Save Video**.

**More video options** lets you print a still frame, change the start or duration, choose 2–24 fps, or export an animated SVG or GIF. **Redraw each frame** runs a fresh auction for every frame. Vector screens also use independent auctions.

Still PNGs, match replay GIFs and video GIFs render at 2,048 pixels on the long edge and preserve the print’s aspect ratio. A GIF stores up to 256 colors per frame.

Images, videos and bidding stay in your browser. The auction runs in a Web Worker. A still print is repeatable with the same input, seed, settings and available artwork.

## Drawing tools and artwork

Object Raster takes its cue from Jürg Lehni’s 2006 Scriptographer tool for Adobe Illustrator. It repeated an artist’s own shape across an image, varying its size with the local grayscale. Raster Rodeo brings that technique to the browser, where imported shapes can also compete for the same page. [Lehni’s original Object Raster](https://scriptographer.org/scripts/raster-scripts/object-raster/)

The catalog covers all 3,972 Unicode Emoji 18.0 entries. On devices with Apple Color Emoji, the press prints the glyphs supported by the installed font and labels other entries as reference previews. Other devices use bundled Twemoji and Noto Emoji vector art. Twemoji artwork is licensed under CC BY 4.0 and Noto Emoji artwork under Apache 2.0. [Artwork credits and licenses](dist/assets/emoji/NOTICE.txt) · [Unicode Emoji 18.0 data](https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt)

GIF encoding runs in a local worker using Matt DesLauriers’s gifenc. MP4 export uses the browser’s H.264 encoder when available, a bundled minih264 WebAssembly encoder as a fallback, and Vanilagy’s mp4-muxer. [GIF encoder sources](dist/vendor/gifenc/ORIGIN.txt) · [MP4 muxer source and license](dist/vendor/mp4-muxer/ORIGIN.txt) · [Software H.264 encoder and build instructions](dist/vendor/minih264/ORIGIN.txt)

## Run locally

From the repository root, serve the static app with Python 3, then open the [local studio](http://localhost:8000).

```sh
python3 -m http.server 8000 --directory dist
```

Run the test suite with Node.js.

```sh
node --test tests/*.test.cjs
```
