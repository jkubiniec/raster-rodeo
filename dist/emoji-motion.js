// Track the printed pigments in a video without running a new auction. Connected
// color patches carry the agents' relative positions through translation, scale
// and rotation. A covered patch can disappear without losing its assigned glyphs.
(() => {
  'use strict';
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const key=(r,g,b)=>((r>>6)<<4)|((g>>6)<<2)|(b>>6);
  function difference(r,g,b,u,v,w) {
    const dr=r-u,dg=g-v,db=b-w;
    return .25*dr*dr+.52*dg*dg+.16*db*db+.26*((dr-dg)**2+(db-dg)**2);
  }
  const rgbDistance=(a,b)=>difference(a[0],a[1],a[2],b[0],b[1],b[2]);
  const halfTurn=a=>a-Math.PI*Math.round(a/Math.PI);

  function field({width,height,rgba}) {
    if (!width || !height || rgba?.length!==4*width*height) throw Error('Tracking needs a complete RGBA frame.');
    const step=Math.max(1,Math.max(width,height)/144);
    const cols=Math.ceil(width/step), rows=Math.ceil(height/step), n=cols*rows;
    const sx=width/cols,sy=height/rows;
    const channels=Array.from({length:3},()=>new Float32Array(n));
    const weight=new Float32Array(n), labels=new Int32Array(n).fill(-1);
    const column=Int32Array.from({length:width},(_,x)=>Math.floor(x/sx));
    let mass=0;
    for (let y=0;y<height;y++) {
      const base=Math.floor(y/sy)*cols;
      for (let x=0;x<width;x++) {
        const i=(y*width+x)*4, r=rgba[i],g=rgba[i+1],b=rgba[i+2];
        const ink=rgba[i+3]/255*(255-(.2126*r+.7152*g+.0722*b));
        if (ink<.65) continue;
        const j=base+column[x]; weight[j]+=ink;mass+=ink;
        channels[0][j]+=ink*r;channels[1][j]+=ink*g;channels[2][j]+=ink*b;
      }
    }
    const [red,green,blue]=channels;
    for(let j=0;j<n;j++)if(weight[j]){
      red[j]/=weight[j];green[j]/=weight[j];blue[j]/=weight[j];
    }
    const parts=[],buckets=Array.from({length:64},()=>[]);
    const queue=new Int32Array(n);
    for (let first=0;first<n;first++) {
      if (!weight[first] || labels[first]!==-1) continue;
      const id=parts.length, seedR=red[first],seedG=green[first],seedB=blue[first];
      let tail=1,total=0,xsum=0,ysum=0,xx=0,yy=0,xy=0,r=0,g=0,b=0;
      queue[0]=first;labels[first]=id;
      const enqueue=j=>{
        if (labels[j]!==-1 || !weight[j] || difference(red[j],green[j],blue[j],seedR,seedG,seedB)>36**2) return;
        labels[j]=id;queue[tail++]=j;
      };
      for (let h=0;h<tail;h++) {
        const j=queue[h], col=j%cols, row=(j/cols)|0, x=(col+.5)*sx, y=(row+.5)*sy, w=weight[j];
        total+=w;xsum+=w*x;ysum+=w*y;xx+=w*x*x;yy+=w*y*y;xy+=w*x*y;
        r+=w*red[j];g+=w*green[j];b+=w*blue[j];
        if(col)enqueue(j-1);if(col+1<cols)enqueue(j+1);
        if(row)enqueue(j-cols);if(row+1<rows)enqueue(j+cols);
      }
      const x=xsum/total,y=ysum/total,a=Math.max(0,xx/total-x*x),c=Math.max(0,yy/total-y*y),cross=xy/total-x*y;
      const gap=Math.hypot(a-c,2*cross), angle=.5*Math.atan2(2*cross,a-c);
      const part={id,x,y,mass:total,units:tail,rgb:[r/total,g/total,b/total],angle,
        anisotropy:gap/Math.max(1,a+c),radius:Math.max(step,Math.sqrt(a+c)),
        major:Math.sqrt(Math.max(step*step/8,(a+c+gap)/2)),minor:Math.sqrt(Math.max(step*step/8,(a+c-gap)/2))};
      parts.push(part);buckets[key(...part.rgb)].push(part);
    }
    for(const bucket of buckets)bucket.sort((a,b)=>b.mass-a.mass || a.id-b.id);
    function at(x,y){return parts[labels[clamp(Math.floor(y/sy),0,rows-1)*cols+clamp(Math.floor(x/sx),0,cols-1)]];}
    function nearest(x,y) {
      const exact=at(x,y);
      if(exact)return exact;
      for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]){
        const match=at(x+dx*sx,y+dy*sy);if(match)return match;
      }
      return null;
    }
    return {at,nearest,step,parts,buckets,mass};
  }

  function sourcePixel(source,x,y) {
    const i=4*(clamp(Math.floor(y),0,source.height-1)*source.width+clamp(Math.floor(x),0,source.width-1));
    const {rgba}=source;
    const rgb=[rgba[i],rgba[i+1],rgba[i+2]];
    const tone=(255-.2126*rgb[0]-.7152*rgb[1]-.0722*rgb[2])*rgba[i+3]/65025;
    return {rgb,tone};
  }

  // Video codecs can change a handful of pixel values on a held frame.
  // Compare to the last accepted source, so small real motion accumulates.
  function unchanged(previous, current) {
    const pixels=current.length/4, limit=Math.min(12,Math.max(2,Math.ceil(pixels/60000)));
    let strong=0, total=0;
    for(let i=0;i<current.length;i+=4){
      const delta=Math.abs(previous[i]-current[i])+Math.abs(previous[i+1]-current[i+1])+
        Math.abs(previous[i+2]-current[i+2])+Math.abs(previous[i+3]-current[i+3]);
      total+=delta;
      if(delta>30 && ++strong>limit || total>pixels*.12)return false;
    }
    return true;
  }

  function start(source, placements) {
    const first=field(source), {width,height}=source;
    const tracks=new Map();
    const anchors=placements.map(pose=>{
      const part=first.nearest(pose.x,pose.y);
      if(!part)return null;
      if(!tracks.has(part.id)){
        tracks.set(part.id,{base:part,x:part.x,y:part.y,vx:0,vy:0,heading:0,sx:1,sy:1,rgb:part.rgb,
          missed:0,mass:part.mass,count:0,part:null});
      }
      const track=tracks.get(part.id);track.count++;
      const x=pose.x-part.x,y=pose.y-part.y,c=Math.cos(part.angle),s=Math.sin(part.angle);
      return {track,u:x*c+y*s,v:y*c-x*s,tone:Math.max(.015,sourcePixel(source,pose.x,pose.y).tone)};
    });
    const roster=[...tracks.values()].sort((a,b)=>b.count-a.count || a.base.id-b.base.id);
    let previousMass=first.mass, previousPixels=source.rgba, previousPoses=placements;

    // Candidate search uses a spatial prediction, local samples and a bounded
    // color index. It never builds an agents-by-agents or patches-by-patches table.
    function associate(grid) {
      const occupied=new Set();
      let query=0;
      function best(t,cut) {
        const visit=++query;
        const predX=t.x+t.vx,predY=t.y+t.vy, reach=Math.max(grid.step,t.base.radius*.7);
        let winner=null,score=Infinity;
        function consider(p) {
          if(!p || p.visit===visit || (!cut && occupied.has(p.id)))return;
          p.visit=visit;
          const color=rgbDistance(t.rgb,p.rgb), size=Math.abs(Math.log((p.mass+1)/(t.mass+1)));
          if(!cut && (color>77**2 || size>3.4))return;
          const spatial=Math.hypot(p.x-predX,p.y-predY)/Math.max(grid.step*4,t.base.radius);
          const cost=color/600+Math.min(12,spatial)*(.85/(1+Math.min(3,t.missed)*.2))+.7*size;
          if(cost<score){score=cost;winner=p;}
        }
        for(const dx of [-1,0,1])for(const dy of [-1,0,1])consider(grid.at(predX+dx*reach,predY+dy*reach));
        const bin=key(...t.rgb),cr=bin>>4,cg=(bin>>2)&3,cb=bin&3;
        for(let r=cut?0:Math.max(0,cr-1);r<=(cut?3:Math.min(3,cr+1));r++)
          for(let g=cut?0:Math.max(0,cg-1);g<=(cut?3:Math.min(3,cg+1));g++)
            for(let b=cut?0:Math.max(0,cb-1);b<=(cut?3:Math.min(3,cb+1));b++){
              const options=grid.buckets[(r<<4)|(g<<2)|b];
              for(let i=0;i<Math.min(options.length,5);i++)consider(options[i]);
            }
        return winner;
      }
      let found=0;
      for(const t of roster){
        t.part=best(t,false);
        if(t.part){occupied.add(t.part.id);found+=t.count;}
      }
      // An entirely different shot can contain none of the original pigments.
      // Reassign positions in that case, keeping each agent's original artwork.
      const cut=found<placements.length*.10 && grid.mass>Math.max(1,previousMass*.08);
      for(const t of roster){
        if(!t.part && cut)t.part=best(t,true);
        const p=t.part;
        if(!p){t.missed++;t.vx*=.72;t.vy*=.72;continue;}
        const partial=!cut&&!t.missed&&p.mass<t.mass*.74 && t.base.units>5;
        const x=partial ? .75*(t.x+t.vx)+.25*p.x : p.x;
        const y=partial ? .75*(t.y+t.vy)+.25*p.y : p.y;
        const fast=t.missed||cut;
        t.vx=fast?0:.4*t.vx+.6*(x-t.x);t.vy=fast?0:.4*t.vy+.6*(y-t.y);
        t.x=x;t.y=y;
        if(!partial) {
          t.sx=clamp(p.major/t.base.major,.22,4);t.sy=clamp(p.minor/t.base.minor,.22,4);
          if(p.anisotropy>.20 && t.base.anisotropy>.20) t.heading+=halfTurn(p.angle-t.base.angle-t.heading);
          t.mass=p.mass;
        }
        t.rgb=p.rgb;t.missed=0;
      }
      if(grid.mass>0)previousMass=grid.mass;
    }
    function initialGeometry() {
      const buffer=new Float64Array(placements.length*4);
      for(const [i,p] of placements.entries()) buffer.set([p.x,p.y,p.size,p.angle],i*4);
      return buffer;
    }
    // The worker returns this same buffer after each raster frame. SVG export
    // keeps the richer source RGB and per-agent scale for its inspection data.
    function update(frame, geometry) {
      if(frame.width!==width || frame.height!==height)throw Error('Video frame dimensions changed.');
      if(frame.rgba?.length!==previousPixels.length)throw Error('Tracking needs a complete RGBA frame.');
      if(unchanged(previousPixels,frame.rgba))return true;
      const grid=field(frame);
      associate(grid);
      previousPixels=frame.rgba;
      if(!geometry) previousPoses=new Array(placements.length).fill(null);
      for(const track of roster) {
        const theta=track.base.angle+track.heading;
        track.cos=Math.cos(theta); track.sin=Math.sin(theta);
        track.degrees=track.heading*180/Math.PI;
      }
      const pixels=frame.rgba;
      for(let i=0;i<placements.length;i++){
        const slot=i*4;
        if(geometry) geometry[slot+2]=0;
        const a=anchors[i],t=a?.track,p=t?.part;
        if(!p)continue;
        const x=t.x+a.u*t.sx*t.cos-a.v*t.sy*t.sin,y=t.y+a.u*t.sx*t.sin+a.v*t.sy*t.cos;
        if(x<0||x>=width||y<0||y>=height)continue;
        const pixel=4*(Math.floor(y)*width+Math.floor(x));
        const r=pixels[pixel],g=pixels[pixel+1],b=pixels[pixel+2];
        const tone=(255-.2126*r-.7152*g-.0722*b)*pixels[pixel+3]/65025;
        // A different pigment at the predicted location is an occluder. Do not
        // drag the hidden stamp onto the front object's nearest visible edge.
        if(tone<.003 || difference(r,g,b,...p.rgb)>84**2)continue;
        const base=placements[i];
        const gain=clamp(Math.sqrt(t.sx*t.sy*tone/a.tone),.25,3.5);
        const angle=base.angle+t.degrees,rad=angle*Math.PI/180;
        const room=2*Math.min(x,width-x,y,height-y)/(Math.abs(Math.cos(rad))+Math.abs(Math.sin(rad)));
        const size=Math.min(room,base.size*gain);
        if(geometry) {
          geometry[slot]=x; geometry[slot+1]=y; geometry[slot+2]=size; geometry[slot+3]=angle;
        } else {
          previousPoses[i]={index:base.index,x,y,size,angle,scale:base.scale*gain,rgb:[r,g,b]};
        }
      }
      return false;
    }
    function advance(frame) {
      update(frame,null);
      return previousPoses;
    }
    function updateGeometry(frame,geometry) {
      if (!(geometry instanceof Float64Array) || geometry.length!==placements.length*4) {
        throw Error('Tracked film coordinates must align with the initial auction.');
      }
      return update(frame,geometry);
    }
    return {advance,initialGeometry,updateGeometry};
  }
  globalThis.PlateEmojiMotion=Object.freeze({start});
})();
