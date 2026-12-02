// Compare the motion of the same stamp centers between tracker revisions.
// Needs Node.js, ffmpeg and ffprobe. The app itself runs without these tools.
'use strict';
const {execFileSync} = require('node:child_process');
const {resolve} = require('node:path');

const [clip, trackerFile] = process.argv.slice(2);
if (!clip) {
  console.error('Usage: node scripts/measure-stamp-motion.cjs video.mp4 [emoji-motion.cjs]');
  process.exit(1);
}
require('../dist/emoji-flow.js');
require(trackerFile ? resolve(trackerFile) : '../dist/emoji-motion.js');

const probe = JSON.parse(execFileSync('ffprobe', [
  '-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json',clip
]));
const video = probe.streams[0];
const factor = 256 / Math.max(video.width, video.height);
const width = Math.max(1, Math.round(video.width * factor));
const height = Math.max(1, Math.round(video.height * factor));
const bytesPerFrame = width * height * 4;
const pixels = execFileSync('ffmpeg', [
  '-v','error','-noautorotate','-threads','2','-i',clip,'-map','0:v:0','-frames:v','180',
  '-vf','scale='+width+':'+height,'-pix_fmt','rgba','-threads','1','-f','rawvideo','-'
], {maxBuffer:185 * bytesPerFrame});
const frames = pixels.length / bytesPerFrame;
if (!Number.isInteger(frames) || frames < 3) throw Error('At least three decoded video frames are needed.');
const frameAt = i => ({width, height, rgba:pixels.subarray(i*bytesPerFrame, (i+1)*bytesPerFrame)});

const first = frameAt(0), marks = [];
const spacing = Math.sqrt(width * height / 10000);
for (let y=spacing/2; y<height; y+=spacing) {
  for (let x=spacing/2; x<width; x+=spacing) {
    const k=4*(Math.floor(y)*width+Math.floor(x));
    if (Math.min(first.rgba[k],first.rgba[k+1],first.rgba[k+2])>247) continue;
    marks.push({x, y, index:marks.length%27, size:spacing*1.3, angle:0, scale:1});
  }
}
const track = PlateEmojiMotion.start(first, marks);
const pose = track.initialGeometry(), previous = pose.slice(), earlier = pose.slice();
let samples=0, acceleration=0, distance=0;
for (let f=1; f<frames; f++) {
  track.updateGeometry(frameAt(f),pose);
  for (let k=0; k<pose.length; k+=4) {
    if (f<2 || pose[k+2]<=0 || previous[k+2]<=0 || earlier[k+2]<=0) continue;
    acceleration+=Math.abs(pose[k+2]-2*previous[k+2]+earlier[k+2])/spacing;
    distance+=Math.hypot(pose[k]-previous[k],pose[k+1]-previous[k+1])/spacing;
    samples++;
  }
  earlier.set(previous);
  previous.set(pose);
}
if (!samples) throw Error('No marks stayed visible for three consecutive frames.');
console.log(JSON.stringify({
  frames, marks:marks.length, samples, width, height,
  meanDiameterAccelerationInCellWidths:acceleration/samples,
  meanTravelInCellWidths:distance/samples
}, null, 2));
