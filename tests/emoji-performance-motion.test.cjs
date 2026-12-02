const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/emoji-flow.js');
require('../dist/emoji-motion.js');

// A dancer's two sleeves swing in opposite directions across a patterned
// backdrop. Lighting and small camera movements change throughout the shot.
function performanceFrame(t) {
  const width=192,height=120,rgba=new Uint8ClampedArray(width*height*4);
  const sleeve=new Uint8Array(width*height);
  const cx=94+12*Math.sin(t*.065),cy=52+4*Math.sin(t*.11);
  const light=12*Math.sin(t*.15),pan=2*Math.sin(t*.09);
  const arms=[-1,1].map(sign=>{
    const angle=sign*(.55+.95*Math.sin(t*.105+sign*.4));
    return {sign,c:Math.cos(angle),s:Math.sin(angle)};
  });
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x,pattern=9*Math.sin((x-pan)*.28)+8*Math.cos(y*.31+(x-pan)*.09);
    let r=48+pattern,g=54+pattern,b=73+pattern;
    if(((x-cx)/14)**2+((y-cy-5)/27)**2<1){r=108;g=70;b=128;}
    for(const {sign,c,s} of arms){
      const dx=x-cx-sign*9,dy=y-cy+9;
      const u=sign*dx*c+dy*s,v=-sign*dx*s+dy*c;
      if(u<0||u>45||Math.abs(v)>5.5-1.2*u/45)continue;
      const cloth=12*Math.sin(u*.45)+6*Math.sin(v*.82+u*.29);
      r=183+cloth;g=65+cloth;b=47+cloth;sleeve[i]=1;
    }
    rgba.set([r+light,g+light*.78,b+light*.9,255],i*4);
  }
  return {width,height,rgba,sleeve};
}

test('sleeves stay covered late in a lit, articulated performance',()=>{
  const first=performanceFrame(0),marks=[],{width,height}=first;
  for(let y=1;y<height;y+=2)for(let x=1;x<width;x+=2){
    const i=y*width+x;
    marks.push({x:x+.1,y:y+.1,size:3,index:first.sleeve[i],angle:0,scale:1});
  }
  const tracker=PlateEmojiMotion.start(first,marks),geom=tracker.initialGeometry();
  let reached=0,total=0,correct=0,visible=0;
  for(let t=1;t<=120;t++){
    const frame=performanceFrame(t);tracker.updateGeometry(frame,geom);
    if(t<72||t%6)continue;
    const hit=new Uint8Array(width*height);
    for(let i=0;i<marks.length;i++){
      if(!marks[i].index||!geom[4*i+2])continue;
      const x=Math.floor(geom[4*i]),y=Math.floor(geom[4*i+1]);
      visible++;correct+=frame.sleeve[y*width+x];
      for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)
        if(dx*dx+dy*dy<=4)hit[(y+dy)*width+x+dx]=1;
    }
    for(let i=0;i<hit.length;i++)if(frame.sleeve[i]){total++;reached+=hit[i];}
  }
  const coverage=reached/total,precision=correct/visible;
  assert.ok(coverage>.84 && precision>.94,'late sleeve coverage '+coverage.toFixed(3)+', precision '+precision.toFixed(3));
});

test('an achromatic subject can illuminate a previously dark site and release it as it passes',()=>{
  const width=112,height=70;
  function scene(left,blue=0){
    const rgba=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const light=x>=left&&x<left+21&&y>15&&y<58?164:43;
      rgba.set([light,light,light+blue,255],4*(y*width+x));
    }
    return {width,height,rgba};
  }
  const original=scene(12),marks=[];
  for(let y=1;y<height;y+=2)for(let x=1;x<width;x+=2){
    const light=original.rgba[4*(y*width+x)];
    marks.push({x,y,index:light>100?1:0,size:2.5,scale:1,angle:0,rgb:[light,light,light]});
  }
  const moving=PlateEmojiMotion.start(original,marks),out=moving.initialGeometry();
  let glyphs=Uint32Array.from(marks,p=>p.index);
  for(const left of [20,32,48,62]){
    const frame=scene(left);moving.updateGeometry(frame,out);
    glyphs=moving.takeGlyphs()||glyphs;
    let seen=0,correct=0;
    for(let i=0;i<marks.length;i++){
      const p=marks[i],x=Math.floor(out[4*i]),y=Math.floor(out[4*i+1]);
      assert.ok(Math.hypot(out[4*i]-p.x,out[4*i+1]-p.y)<=1.002);
      if(y>18&&y<54&&x>=left+2&&x<left+19){seen++;correct+=glyphs[i]===1;}
      if(y>18&&y<54&&x>=13&&x<left-2)assert.equal(glyphs[i],0);
    }
    assert.ok(correct/seen>.96);
    const held=out.slice();assert.equal(moving.updateGeometry(frame,out),true);
    assert.deepEqual(out,held);assert.equal(moving.takeGlyphs(),null);
  }
  const locked=PlateEmojiMotion.start(original,marks,{lockGlyphs:true});
  const owned=locked.advance(scene(62));
  assert.ok(owned.every((p,i)=>p.index===marks[i].index));
  assert.equal(locked.takeGlyphs(),null);
  const robe=marks.findIndex(p=>p.x===65&&p.y===31);
  assert.ok(owned[robe].size<marks[robe].size*.7);

  const colored=scene(64,32);
  assert.equal(moving.updateGeometry(colored,out),false);
  assert.equal(moving.updateGeometry(colored,out),true);
});

test('minor exposure oscillations remain subdued while a lighting cue changes stamp size on its first frame',()=>{
  const width=80,height=64,marks=[];
  for(let y=3;y<height-3;y+=2.5)for(let x=3;x<width-3;x+=2.5){
    marks.push({x,y,angle:0,index:3,size:2,scale:1});
  }
  function stage(light){
    const rgba=new Uint8ClampedArray(4*width*height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const texture=15*Math.sin(x/5)+9*Math.cos(y/4)+5*Math.cos((x+2*y)/3);
      rgba.set([70+texture+light,135+texture+light,175+texture+light,255],4*(y*width+x));
    }
    return {width,height,rgba};
  }
  const tracker=PlateEmojiMotion.start(stage(0),marks),poses=tracker.initialGeometry();
  const center=marks.map((p,i)=>({p,i})).filter(({p})=>p.x>13&&p.x<width-13&&p.y>10&&p.y<height-10);
  function averageSize(light){
    tracker.updateGeometry(stage(light),poses);
    const visible=center.filter(({i})=>poses[4*i+2]>0);
    assert.ok(visible.length>0);
    return visible.reduce((sum,{p,i})=>sum+poses[4*i+2]/p.size,0)/visible.length;
  }
  const quiet=Array.from({length:12},(_,i)=>averageSize(i%2?-9:9));
  const flicker=quiet.slice(1).reduce((sum,size,i)=>sum+Math.abs(size-quiet[i]),0)/(quiet.length-1);
  assert.ok(flicker<.03,'mean diameter change '+flicker);
  const bright=averageSize(88);
  assert.ok(bright<quiet.at(-1)*.6);
  assert.equal(averageSize(88),bright);
});
