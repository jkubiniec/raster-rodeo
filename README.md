# Raster Rodeo

**[iPhone demo — import, sequence and share a video](https://jkubiniec.github.io/raster-rodeo/#movie-stage)**

**[Browser demo — open the full print studio](https://jkubiniec.github.io/raster-rodeo/)**

[![The original finished portrait, printed with 10,000 overlapping emoji on white paper.](examples/10000-agent-emoji-print.png)](examples/10000-agent-emoji-print.png)

*Portrait in 10,000 emoji. [Watch it build and see the detail.](#a-portrait-in-10000-emoji)*

**An emoji print studio by James Kubiniec.** Give an image to 10,000 emoji agents and each wins a place to print. Give them a film and they carry their marks into the next frame. Choose up to 25,000 agents for a denser print. The work happens in your browser.

[Watch the five films](https://jkubiniec.github.io/raster-rodeo/videos.html) · [Open the HD octopus print](https://jkubiniec.github.io/raster-rodeo/assets/octopus-print.mp4) · [See the original edition](https://github.com/jkubiniec/raster-rodeo/tree/v1.0.0)

## What can one mark decide?

Raster Rodeo is a rule-based multi-agent simulation. Each agent starts with 100 credits and can buy one place on the page. In a match between hand-picked emoji teams, a strawberry bidder values a red patch more highly when its color fits. A strawberry already printed next door can raise the bid a little further. The winner leaves the auction and its mark becomes part of the evidence the next bidder sees. Teams start with roughly equal numbers of bidders. Red changes **where** the strawberries win and how well they score. In full-catalog mode, the same emoji can recur wherever its color fits. [Read the auction rules](dist/auction.js)

In a film, the agents keep their marks between frames. Each compares the patch under its mark with the next frame and records a proposed shift, turn and change of scale, along with its confidence. Nearby agents can read those estimates. A mark on the octopus’s arm gives more weight to a close neighbor of similar color than to one across the boundary on the seafloor. This is how the agents communicate. Passing those numbers through a shared grid helps keep a moving edge legible when a single patch is hard to track. [Read the motion votes](dist/emoji-motion.js)

*Universal Basic Agency*, an Organismo 2027 case study, asks what becomes possible when people, machines and institutions act through one another. Nicolay Boyadjiev calls attention to the **relay** between participants. Organismo is a program of TBA21–Academy and the Museo Nacional Thyssen-Bornemisza. The case study brings together Antikythera and the Creative Intelligence Lab at the Barcelona Supercomputing Center. [Organismo’s case study](https://tba21.org/organismo/about) · [Read the whitepaper excerpt](https://antikythera.substack.com/p/universal-basic-agency)

Raster Rodeo takes that question to the scale of a print. The person at the controls chooses the image and who gets to compete. The auction decides whose mark occupies a particular place. In the next frame, that mark can influence where its neighbors go. Watch the octopus study at two scales. Up close, an emoji turns a few degrees. In the full print, dozens of such adjustments preserve the bend of an arm. Which part of that gesture belongs to any one agent?

## Motion studies

Each film opens here with the whole print, followed by a moving close-up of the emoji. Both fill a single column on a phone. Tap either image to play the full 24 fps film. In the gallery, pause and switch between **Emoji print** and **Source video** to compare the same frame. **Sequence this source** opens the original footage in the studio for your own edition.

### RocHaus Live

[![The performer and microphone in violet on black paper](dist/assets/concert-poster.jpg)](https://jkubiniec.github.io/raster-rodeo/videos.html#concert)

[![Moving detail of the emoji in the singer’s stage-lit silhouette](dist/assets/concert-detail.gif)](https://jkubiniec.github.io/raster-rodeo/videos.html#concert)

The close-up follows the microphone across the singer’s cheek. Violet emoji on black paper pick out the changing line of her shoulders. **10,000 agents · 180 frames · 7.5 seconds.** U.S. Marine Corps video by Hannah Kear, filmed at Rookies RocHaus in West Dundee, Illinois. Silent excerpt from 02:12–02:19.5. [Original footage and public-domain credit](https://www.dvidshub.net/video/970774/quantico-marine-rock-band-performs-rookies-rochaus-chicago-marine-week-2025-b-roll) · [Finished MP4](https://jkubiniec.github.io/raster-rodeo/assets/concert-print.mp4)

### Betsy Ross Dance

[![Little Anita’s full figure on the monochrome stage](dist/assets/dance-poster.jpg)](https://jkubiniec.github.io/raster-rodeo/videos.html#dance)

[![Moving detail of the stamps drawing the dancer’s turning costume](dist/assets/dance-detail.gif)](https://jkubiniec.github.io/raster-rodeo/videos.html#dance)

Little Anita turns, lifts one knee and opens her skirt against a painted backdrop. The close-up follows the skirt through the turn. **15,000 agents · 192 frames · 8 seconds.** G. W. Bitzer photographed this ballet-influenced variety dance in 1903. The silent crop uses 00:46–00:54 of the Library of Congress viewing copy and keeps the held frames of the archival transfer. [Original film, Library of Congress Paper Print Collection](https://www.loc.gov/item/96520345/) · [Finished MP4](https://jkubiniec.github.io/raster-rodeo/assets/dance-print.mp4)

### Octopus Crawl

[![The reddish octopus moving across a textured sea floor](dist/assets/octopus-poster.jpg)](https://jkubiniec.github.io/raster-rodeo/videos.html#octopus)

[![Faces and flags move along a curled arm where it meets the pale seafloor](dist/assets/octopus-detail.gif)](https://jkubiniec.github.io/raster-rodeo/videos.html#octopus)

At a depth of about 530 metres, several arms move in different directions against a mottled seafloor. The close-up follows the curled arm from 3.88 to 5.96 seconds. **15,000 agents · 1920 × 1080 · 144 frames · 6 seconds.** The 960 × 540 source drives a fresh drawing of the emoji at full HD. Silent excerpt from 00:14–00:20. Video courtesy of NOAA Ocean Exploration, Gulf of Mexico 2018. [Original ROV footage](https://oceanexplorer.noaa.gov/multimedia/video-shorts-ex1803-octopus1/) · [Finished MP4](https://jkubiniec.github.io/raster-rodeo/assets/octopus-print.mp4)

### Artemis I

[![The Artemis I plume rises in front of the dark launch tower](dist/assets/launch-poster.jpg)](https://jkubiniec.github.io/raster-rodeo/videos.html#launch)

[![Moving detail of gold and pale emoji in the rocket plume](dist/assets/launch-detail.gif)](https://jkubiniec.github.io/raster-rodeo/videos.html#launch)

The close-up follows the engine plume past the tower as the rocket climbs. **15,000 agents · 168 frames · 7 seconds.** A silent crop of NASA Kennedy Space Center’s slow-motion liftoff footage condenses 00:29–00:50 into seven seconds. [Original NASA footage](https://images.nasa.gov/details/KSC-20221116--MH-FMX-01-0001-Artemis_1_slowmo_liftoff-3314595) · [Finished MP4](https://jkubiniec.github.io/raster-rodeo/assets/launch-print.mp4)

### Tidal Orbits

[![Four partly overlapping colored spheres on white paper](dist/assets/tidal-orbits-poster.jpg)](https://jkubiniec.github.io/raster-rodeo/videos.html#tidal-orbits)

[![Moving detail of emoji sliding along the edge of a marbled sphere](dist/assets/tidal-orbits-detail.gif)](https://jkubiniec.github.io/raster-rodeo/videos.html#tidal-orbits)

Four marbled spheres and three satellites turn on separate paths. The close-up follows the blue and red spheres where they cross. Watch the amber sphere disappear behind the others and come back into view. **15,000 agents · 144 frames · 6 seconds.** Original portrait-format animation created for this edition. [Source film](https://jkubiniec.github.io/raster-rodeo/assets/tidal-orbits-source.mp4) · [Finished MP4](https://jkubiniec.github.io/raster-rodeo/assets/tidal-orbits-print.mp4)

## Gallery

Watch each print build in auction order. In the figure below each replay, the square on the full print (**B**) locates the enlarged detail (**B1**). Both panels are drawn from the same vector print. The magnification tells you how much larger each mark appears in the detail. Tap a figure to inspect it at full resolution.

### A portrait in 10,000 emoji

[![Scattered emoji accumulate on white paper into a smiling portrait with a teal backdrop.](examples/portrait-replay.gif)](examples/10000-agent-emoji-print.png)

[![Full emoji print with a square locating the portrait’s glasses. The same region is enlarged below.](examples/portrait-figure.jpg)](examples/portrait-figure.jpg)

The original portrait uses **10,000 agents, 460 distinct Apple emoji and 279% scale**. Overlapping marks make the face and shadows readable at a distance. The first spot drew 10,000 bids and the last drew one. [Full-size PNG](examples/10000-agent-emoji-print.png) · [Editable original SVG](examples/10000-agent-emoji-print.svg?raw=1)

### Scarlet Macaws

[![Bright feathers and red birds take shape from individual emoji placements.](examples/macaws-replay.gif)](examples/macaws-print.jpg)

[![Full emoji print with a square locating the red macaw’s feathers. The same region is enlarged below.](examples/macaws-figure.jpg)](examples/macaws-figure.jpg)

Red flight feathers stand out against foliage made of small green marks. Full-catalog emoji print from a public-domain U.S. Fish and Wildlife Service photograph. [Original photograph, USFWS](https://www.fws.gov/media/scarlet-macaw)

### Under the Wave off Kanagawa

[![An emoji print rebuilds Hokusai’s sweeping blue wave and branching foam.](examples/great-wave-replay.gif)](examples/great-wave-print.jpg)

[![Full emoji print with a square locating the foam along Hokusai’s wave. The same region is enlarged below.](examples/great-wave-figure.jpg)](examples/great-wave-figure.jpg)

Watch for the fingertips of white foam above the blue crest. Printed from Katsushika Hokusai’s woodblock in the Metropolitan Museum of Art’s Open Access collection. [Original woodblock, The Met](https://www.metmuseum.org/art/collection/search/45434)

### Carina in Infrared

[![Clusters of emoji reveal stars and dust in an infrared study of the Carina Nebula.](examples/carina-replay.gif)](examples/carina-print.jpg)

[![Full emoji print with a square locating a bright ridge of dust in the Carina Nebula. The same region is enlarged below.](examples/carina-figure.jpg)](examples/carina-figure.jpg)

Dense clouds and tiny points of starlight share a field of black paper. Source image by ESO/T. Preibisch, transformed into an emoji print. [Original VLT image](https://www.eso.org/public/images/eso1208db/) · [CC BY 4.0 license](https://creativecommons.org/licenses/by/4.0/)

### Kīlauea Lava Fountain

[![Orange and red emoji accumulate into a nighttime lava fountain and a bright stream on black paper.](examples/lava-replay.gif)](examples/lava-print.jpg)

[![Full emoji print with a square locating the edge of the lava fountain. The same region is enlarged below.](examples/lava-figure.jpg)](examples/lava-figure.jpg)

The north vent at Halemaʻumaʻu throws a bright column of lava into the night. At the edge of the column, flaming hearts and orange discs meet a wall of black squares. **15,000 agents · 66 distinct emoji · black paper.** Photo by K. Mulliken, USGS Hawaiian Volcano Observatory, November 23, 2026. [Open this print in the studio](https://jkubiniec.github.io/raster-rodeo/?print=lava) · [Original photograph and credit](https://www.usgs.gov/media/images/november-23-2026-episode-57-north-vent-lava-fountain-halemaumau-summit-kilauea)

## Print a video on iPhone

1. **Import video** opens the picker and shows the source and its frame count.
2. **Sequence all frames** prints the whole clip from its beginning. Keep the studio open while it works. Video defaults to 10,000 emoji at 285% scale. Choose **15,000** or **25,000** under **Agents** for finer marks.
3. **Save / send video** attaches the finished MP4 to the iPhone share sheet. Choose **Save Video** for Photos, or pick Messages or AirDrop to send it. On browsers without file sharing, the same button downloads the MP4.

Under **More video options → MP4 detail**, **Auto** follows the source size from 960 to 1,920 pixels on the long edge. **Standard** uses 960. **Fine** redraws the emoji at up to 1,920 pixels, even from a smaller source. The pixel budget fits 1920 × 1080 landscape, 1080 × 1920 portrait, or 1440 × 1440 square. The studio shows the exact output size before sequencing. Exports are silent H.264 MP4s. The studio follows source cadence through 24 fps, including 23.976 fps. An unrecognized source rate uses 24 fps. Rendering time depends on the device, clip length and agent count. **More video options** includes segment exports, animated SVG, and GIF.

## Inside the press

A still match assigns one mark per agent using the color and tone of the source. Choose the full emoji catalog for automatic matching, pick several emoji to give each its own team, or use **Vector screens** to compete with Dot, Hatch, Stair and SVG shapes. **Inspect print** reveals the owner, source color, angle and scale of a mark. Export PNG or SVG for the finished print, or **Save replay GIF** for the auction. PNG and GIF exports render at 2,048 pixels on the long edge.

For video, each agent compares image patches between frames and checks nearby agents before moving, rotating or resizing its stamp. When a subject uncovers the background, agents can fade out and reappear in an empty patch. For black-and-white film, each agent stays close to its starting cell and adjusts to the light passing through it. The full catalog can supply a new shade. Agents on a hand-picked team keep their chosen emoji. In a white-paper test of the concert clip, the previous tracker left 38% of the darker source area blank at the end. The revised tracker left 3%. The black-paper gallery edition lets the singer’s violet silhouette stand out against the unlit stage. Fast hands and archival grain still challenge the tracker. The five examples above are real browser exports. James Kubiniec developed this edition with Codex. GPT-6.2 Astra contributed to the motion tracker and the frame-aligned comparison viewer.

The appearance of U.S. Department of Defense visual information does not imply or constitute DoD endorsement.

### Checking motion quality

A moving mark can follow the correct path and still flicker if its size jumps every time it crosses a pixel edge. On continuous-tone color footage, the tracker samples light between pixels and damps small changes in stamp diameter. A large lighting cue takes effect on the current frame.

For the full HD octopus, we rendered the same six seconds at 15,000 and 25,000 agents. In the final second, overlap between the red arm silhouette in the source and print was **0.780 at 15,000** and **0.745 at 25,000** (intersection over union). The 25,000-agent print had less shimmer in the quiet seafloor. We picked 15,000 for the gallery to preserve the moving outline.

The table measures mean absolute change in diameter velocity, in cell widths per frame squared. It follows the same roughly 10,000 stamp centers through each decoded clip at a 256-pixel long edge. It measures stamp-size stability independently of MP4 compression.

| Source | Frames | Earlier tracker | Current tracker |
| --- | ---: | ---: | ---: |
| RocHaus Live | 180 | 0.0271 | 0.0239 |
| Octopus Crawl | 144 | 0.1424 | 0.0534 |

Run the comparison locally with Node.js and FFmpeg. The last command runs the previous tracker on the same input.

```sh
node scripts/measure-stamp-motion.cjs dist/assets/octopus-source.mp4
git show 25d053e:dist/emoji-motion.js > /tmp/rodeo-earlier-motion.cjs
node scripts/measure-stamp-motion.cjs dist/assets/octopus-source.mp4 /tmp/rodeo-earlier-motion.cjs
```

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

Codex contributors can use the [development agent tree](AGENTS.md) to divide a tracking or export change between implementation, footage review, iPhone testing and publication.
