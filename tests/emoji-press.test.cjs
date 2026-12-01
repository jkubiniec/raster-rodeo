const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/vector-press.js');
require('../dist/emoji-press.js');

function source(width,height,color) {
  const rgba=new Uint8ClampedArray(width*height*4), tones=new Uint8Array(width*height);
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const [r,g,b,a=255]=color(x,y), i=y*width+x;
    rgba.set([r,g,b,a],4*i);
    tones[i]=Math.round((255-(0.2126*r+0.7152*g+0.0722*b))*a/255);
  }
  return {width,height,rgba,tones};
}
function entry(name,rgb,coverage=.6) { return {id:name,name,group:'test group',rgb,coverage}; }
function render(image,count,entries,seed=8) {
  const analysis=PlateVectorPress.analyze(image,count,3);
  const moves=analysis.regions.map((s,i)=>({region:s.id,agent:(i+1)%Math.max(1,count),family:i%3}));
  return {analysis,moves,result:PlateEmojiPress.render(analysis,moves,image,entries,{seed,markScale:1.3})};
}

test('matching preserves hue across equal-luminance surfaces and considers late catalog entries',()=>{
  const red=[230,30,32],green=[20,92,31];
  const luma=rgb=>.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
  assert.ok(Math.abs(luma(red)-luma(green))<1);
  const colors=Array.from({length:100},(_,i)=>entry('blue-'+i,[10,20,130+i]));
  colors.push(entry('red',red),entry('green',green));
  const im=source(100,40,x=>x<50?red:green),{result}=render(im,350,colors);
  for(const p of result.filter(p=>Math.abs(p.x-50)>4)) {
    assert.deepEqual(p.rgb,p.x<50?red:green);
    assert.equal(p.index,p.x<50?100:101);
  }
});

test('partial and transparent pixels retain source pigments without white paper contamination',()=>{
  const foreground=[210,20,30];
  const im=source(5,5,(x,y)=>x===2&&y===2?[...foreground,70]:[0,220,150,0]);
  const palette=[entry('original',foreground),entry('red-on-white',[245,185,190]),entry('transparent RGB',[0,220,150])];
  const {result}=render(im,10,palette);
  assert.ok(result.every(p=>p.index===0 && p.rgb.join()===foreground.join()));
  assert.deepEqual(render(source(4,3,()=>[255,255,255]),10,palette).result,[]);
});

test('neutral samples avoid equally bright saturated emoji, with reproducible per-agent variation in flat color',()=>{
  const palette=[entry('blue',[25,96,217]),entry('green',[35,130,50]),
    ...Array.from({length:40},(_,i)=>entry('gray variant '+i,[115,115,115],.55))];
  const im=source(90,66,()=>[115,115,115]);
  const {analysis,moves,result}=render(im,300,palette);
  assert.ok(result.every(p=>p.index>=2));
  assert.ok(new Set(result.map(p=>p.index)).size>16);
  assert.ok(new Set(result.map(p=>p.angle)).size>40);
  assert.ok(Math.max(...result.map(p=>p.scale))-Math.min(...result.map(p=>p.scale))>.4);
  assert.ok(new Set(result.map(p=>p.size)).size>100);
  const same=PlateEmojiPress.render(analysis,[...moves].reverse(),im,palette,{seed:8,markScale:1.3});
  assert.deepEqual(same,result);
  const changed=PlateEmojiPress.render(analysis,moves,im,palette,{seed:928,markScale:1.3});
  assert.notDeepEqual(changed.map(p=>[p.index,p.angle,p.size]),result.map(p=>[p.index,p.angle,p.size]));
});

test('a chromatic edge rotates a mark with its contour and returns the sampled local mixture',()=>{
  const red=[230,30,32], green=[20,92,31];
  const palette=[entry('red',red),entry('green',green),entry('mixed',[125,61,31])];
  const site={id:0,x:32,y:32,tone:.65,edge:0,pitch:8};
  const analysis={width:64,height:64,regions:[site]}, moves=[{region:0,agent:13,family:1}];
  const proofFor=horizontal=>PlateEmojiPress.render(analysis,moves,source(64,64,(x,y)=>(horizontal ? y : x)<32?red:green),
    palette,{seed:24})[0];
  const h=proofFor(true),v=proofFor(false);
  assert.ok(Math.abs(h.angle)<6 && Math.abs(Math.abs(v.angle)-90)<6);
  assert.ok(h.rgb.every((n,i)=>Math.abs(n-(red[i]+green[i])/2)<=.5)); assert.equal(h.index,2);
  assert.deepEqual(v.rgb,h.rgb);
});

test('10,000 owned poses search a 4,096-color catalog and rotated vectors remain inside printable bounds',()=>{
  const palette=Array.from({length:4096},(_,i)=>entry('color '+i,
    [(i>>8)*17,((i>>4)&15)*17,(i&15)*17],.35+(i%10)*.05));
  const im=source(120,72,(x,y)=>[x*2,Math.round(y*3.5),(3*x+2*y)%255]);
  const {result,analysis}=render(im,10000,palette);
  assert.equal(result.length,10000);
  const selected=new Set();
  for(const p of result) {
    const half=p.size*(Math.abs(Math.cos(Math.PI*p.angle/180))+Math.abs(Math.sin(Math.PI*p.angle/180)))/2;
    assert.ok(p.size>0 && half<=analysis.field.room(p.x,p.y)+.000001);
    assert.ok(p.index>=0 && p.index<4096);selected.add(p.index);
  }
  assert.ok(selected.size>550);
});
