// Each printed agent keeps its own trajectory and shares motion evidence with
// nearby agents on similar surfaces. Connected pigments supply absolute
// anchors for flat shapes, occlusion recovery and abrupt shot changes.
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
    let solid=0;
    for(let j=0;j<n;j++)if(weight[j]){
      red[j]/=weight[j];green[j]/=weight[j];blue[j]/=weight[j];
      if(weight[j]>12*sx*sy)solid++;
    }
    const parts=[],buckets=Array.from({length:64},()=>[]);
    const queue=new Int32Array(n);
    for (let first=0;first<n;first++) {
      if (!weight[first] || labels[first]!==-1) continue;
      const id=parts.length, seedR=red[first],seedG=green[first],seedB=blue[first];
      let tail=1,total=0,xsum=0,ysum=0,xx=0,yy=0,xy=0,r=0,g=0,b=0,colorEnergy=0;
      queue[0]=first;labels[first]=id;
      const enqueue=j=>{
        if (labels[j]!==-1 || !weight[j] || difference(red[j],green[j],blue[j],seedR,seedG,seedB)>36**2) return;
        labels[j]=id;queue[tail++]=j;
      };
      for (let h=0;h<tail;h++) {
        const j=queue[h], col=j%cols, row=(j/cols)|0, x=(col+.5)*sx, y=(row+.5)*sy, w=weight[j];
        total+=w;xsum+=w*x;ysum+=w*y;xx+=w*x*x;yy+=w*y*y;xy+=w*x*y;
        r+=w*red[j];g+=w*green[j];b+=w*blue[j];
        colorEnergy+=w*(red[j]*red[j]+green[j]*green[j]+blue[j]*blue[j]);
        if(col)enqueue(j-1);if(col+1<cols)enqueue(j+1);
        if(row)enqueue(j-cols);if(row+1<rows)enqueue(j+cols);
      }
      const x=xsum/total,y=ysum/total,a=Math.max(0,xx/total-x*x),c=Math.max(0,yy/total-y*y),cross=xy/total-x*y;
      const gap=Math.hypot(a-c,2*cross), angle=.5*Math.atan2(2*cross,a-c);
      const spread=Math.sqrt(Math.max(0,(colorEnergy/total-(r*r+g*g+b*b)/(total*total))/3));
      const part={id,x,y,mass:total,units:tail,rgb:[r/total,g/total,b/total],angle,spread,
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
    return {at,nearest,step,parts,buckets,mass,weight,channels,cols,rows,sx,sy,paper:1-solid/n};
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

  // A small spatial fingerprint recognizes a return to the original shot.
  // Four subcell samples reduce codec noise without discarding feature layout.
  function loopDetector(source) {
    const {width,height,rgba}=source, columns=Math.min(48,width),rows=Math.min(32,height);
    const locations=new Uint32Array(columns*rows*4), home=new Float32Array(columns*rows*3);
    for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
      const cell=row*columns+col;
      for(let tap=0;tap<4;tap++){
        const x=Math.floor((col+(.25+.5*(tap&1)))*width/columns);
        const y=Math.floor((row+(.25+.5*(tap>>1)))*height/rows);
        const i=4*(y*width+x);locations[cell*4+tap]=i;
        for(let c=0;c<3;c++)home[3*cell+c]+=(255-(255-rgba[i+c])*rgba[i+3]/255)*.25;
      }
    }
    let departed=false;
    return function returned(pixels) {
      let sum=0,strong=0;
      for(let cell=0;cell<columns*rows;cell++){
        let r=0,g=0,b=0;
        for(let k=cell*4;k<cell*4+4;k++){
          const i=locations[k],alpha=pixels[i+3]/255;
          r+=255-(255-pixels[i])*alpha;g+=255-(255-pixels[i+1])*alpha;b+=255-(255-pixels[i+2])*alpha;
        }
        const d=Math.max(Math.abs(r*.25-home[3*cell]),Math.abs(g*.25-home[3*cell+1]),Math.abs(b*.25-home[3*cell+2]));
        sum+=d;if(d>10)strong++;
      }
      const cells=columns*rows;
      if(sum>cells*5 || strong>cells*.08) departed=true;
      else if(departed && sum<cells*1.65 && strong<Math.max(2,cells*.012)) {
        departed=false;
        return true;
      }
      return false;
    };
  }

  function startTracked(source, placements) {
    const flowEngine=globalThis.PlateEmojiFlow;
    if (!flowEngine) throw Error('The local optical-flow module is required for video tracking.');
    let previousFlow=flowEngine.prepare(source);
    const first=field(source), {width,height}=source, returnedHome=loopDetector(source);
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
      return {track,u:x*c+y*s,v:y*c-x*s};
    });
    const roster=[...tracks.values()].sort((a,b)=>b.count-a.count || a.base.id-b.base.id);
    const flatPopulation=roster.reduce((n,t)=>n+(t.base.units>=5 && t.base.spread<1.8 ? t.count:0),0);
    let missed=0, framesSinceParts=0, acceptedFrames=0;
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
      return cut;
    }
    const count=placements.length;
    const sparse=first.paper>.35 && count>=96;
    const dense=first.paper<.30 && count>=512;
    function poseHistory() {
      return {x:new Float64Array(count),y:new Float64Array(count),angle:new Float64Array(count),
        logSize:new Float64Array(count),vx:new Float32Array(count),vy:new Float32Array(count),
        pigment:new Uint32Array(count),missing:new Uint16Array(count)};
    }
    let old=poseHistory(), next=poseHistory();
    const initialTone=new Float32Array(count);
    for(let i=0;i<count;i++){
      const p=placements[i], pixel=sourcePixel(source,p.x,p.y);
      old.x[i]=p.x;old.y[i]=p.y;
      initialTone[i]=Math.max(.015,dense ? interpolatedTone(source.rgba,p.x,p.y) : pixel.tone);
      old.pigment[i]=(pixel.rgb[0]<<16)|(pixel.rgb[1]<<8)|pixel.rgb[2];
    }
    // Filter the light sampled underneath an impression independently of its
    // geometric scale. Optical zoom and rotation still arrive on the current frame.
    const exposureGain=new Float32Array(dense ? count : 0).fill(1);
    const initialPigments=old.pigment.slice();
    const referencePigments=initialPigments.slice();
    const visibility=new Float32Array(count).fill(1);
    // Fixed-capacity spatial buckets prevent even coincident agents from
    // introducing an all-pairs pass. Each slot keeps its most reliable vote.
    const cellSize=clamp(Math.sqrt(width*height/Math.max(1,count))*2.4,5,Math.max(7,Math.max(width,height)/12));
    const columns=Math.ceil(width/cellSize),rows=Math.ceil(height/cellSize),slots=6;
    const voters=new Int32Array(columns*rows*slots);
    const proposal={dx:new Float32Array(count),dy:new Float32Array(count),weight:new Float32Array(count),
      logSize:new Float32Array(count),angle:new Float32Array(count),a:new Float32Array(count),b:new Float32Array(count)};
    const scratch={};
    const rgbDifference=(packed,r,g,b)=>difference(packed>>>16,packed>>8&255,packed&255,r,g,b);
    function pixelAt(x,y) {
      return x>=0&&y>=0&&x<width&&y<height ? 4*(Math.floor(y)*width+Math.floor(x)) : -1;
    }
    function collectVotes(flow,pixels) {
      voters.fill(-1);
      let reliable=0;
      for(let i=0;i<count;i++){
        proposal.weight[i]=0;
        if(old.missing[i]) continue;
        const x=old.x[i],y=old.y[i];
        const q=flow.sample(x,y,scratch);
        if(!(q.confidence>.035)) continue;
        const pixel=pixelAt(x+q.dx,y+q.dy);
        if(pixel<0 || !pixels[pixel+3]) continue;
        const error=rgbDifference(old.pigment[i],pixels[pixel],pixels[pixel+1],pixels[pixel+2]);
        const confidence=q.confidence/(1+error/(52*52));
        if(confidence<.035) continue;
        const scale=clamp(q.scale,.70,1.40),angle=clamp(q.angle,-.55,.55);
        proposal.dx[i]=q.dx; proposal.dy[i]=q.dy; proposal.weight[i]=confidence;
        proposal.logSize[i]=Math.log(scale);proposal.angle[i]=angle;
        proposal.a[i]=scale*Math.cos(angle)-1;proposal.b[i]=scale*Math.sin(angle);
        if(confidence>.27) reliable++;
        const bucket=(Math.floor(y/cellSize)*columns+Math.floor(x/cellSize))*slots;
        const slot=bucket+((Math.imul(i+1,0x9e3779b1)>>>12)%slots),other=voters[slot];
        if(other<0 || confidence>proposal.weight[other]) voters[slot]=i;
      }
      return reliable;
    }

    // Vote at the receiving agent's position. A neighbor's rotation and zoom
    // therefore predict a different displacement for each nearby agent.
    function consensus(i,pixels,out) {
      const x=old.x[i],y=old.y[i],own=proposal.weight[i],pigment=old.pigment[i];
      const column=Math.floor(x/cellSize),row=Math.floor(y/cellSize);
      const dx=proposal.dx[i],dy=proposal.dy[i];
      const weightOwn=own>0 ? own*own*(own>.55?4.0:1.8) : 0;
      let w=weightOwn, sumX=w*dx,sumY=w*dy,sz=w*proposal.logSize[i],ang=w*proposal.angle[i];
      let supporters=0;
      const limit=cellSize*cellSize*2.25;
      // Strong independent evidence only needs its own cell's corroboration.
      // Weakly textured agents can consult the eight surrounding cells too.
      const reach=own>=.55 ? 0 : 1;
      for(let yy=Math.max(0,row-reach);yy<=Math.min(rows-1,row+reach);yy++){
        for(let xx=Math.max(0,column-reach);xx<=Math.min(columns-1,column+reach);xx++){
          const start=(yy*columns+xx)*slots;
          for(let k=start;k<start+slots;k++){
            const j=voters[k];if(j<0 || j===i) continue;
            const ox=x-old.x[j],oy=y-old.y[j],distance=ox*ox+oy*oy;
            if(distance>limit) continue;
            const color=old.pigment[j];
            const appearance=rgbDifference(pigment,color>>>16,color>>8&255,color&255);
            if(appearance>56*56) continue;
            const vx=proposal.dx[j]+proposal.a[j]*ox-proposal.b[j]*oy;
            const vy=proposal.dy[j]+proposal.b[j]*ox+proposal.a[j]*oy;
            const disagreement=(vx-dx)**2+(vy-dy)**2;
            const tolerance=Math.max(1,cellSize*.32);
            if(own>.23 && disagreement>tolerance*tolerance*3) continue;
            const pixel=pixelAt(x+vx,y+vy);
            if(pixel<0) continue;
            const error=rgbDifference(pigment,pixels[pixel],pixels[pixel+1],pixels[pixel+2]);
            // Prior color and forward appearance both guard motion boundaries.
            const support=proposal.weight[j]**2*(1-distance/limit)/
              ((1+appearance/410)*(1+error/520)*(1+own*disagreement/(tolerance*tolerance)));
            if(support<.012)continue;
            supporters+=support;
            w+=support;sumX+=support*vx;sumY+=support*vy;
            sz+=support*proposal.logSize[j];ang+=support*proposal.angle[j];
          }
        }
      }
      out.weight=Math.max(own,Math.min(.85,supporters*.85));
      if(w>0){out.dx=sumX/w;out.dy=sumY/w;out.logSize=sz/w;out.angle=ang/w;}
      else {out.dx=out.dy=out.logSize=out.angle=0;}
    }

    function initialGeometry() {
      const buffer=new Float64Array(count*4);
      for(const [i,p] of placements.entries()) buffer.set([p.x,p.y,p.size,p.angle],i*4);
      return buffer;
    }
    // Sparse subjects can fold and reveal ink faster than point trajectories
    // spread. Count the actual marks on each source cell, then let crowded
    // neighbors move toward nearby unclaimed ink of the same pigment.

    const occupancy=new Int32Array(sparse?first.weight.length:0);
    const demand=new Float32Array(occupancy.length);
    let densityFrame=0;
    function balance(grid,pixels) {
      const {cols,rows,sx,sy,weight,channels}=grid;
      const [red,green,blue]=channels,area=sx*sy;
      const cellAt=(x,y)=>Math.floor(y/sy)*cols+Math.floor(x/sx);
      occupancy.fill(0);
      let mass=0,available=0;
      for(let i=0;i<weight.length;i++){
        // A dark-edge cell has less printable area than a solid cell of
        // equal pigment. Estimate its covered fraction from ink-weighted RGB.
        const shade=255-(.2126*red[i]+.7152*green[i]+.0722*blue[i]);
        const fraction=Math.min(1,weight[i]/(area*Math.max(1,shade)));
        demand[i]=shade>10 ? fraction*Math.sqrt(shade) : 0;
        mass+=demand[i];
      }
      if(!mass) return;
      for(let i=0;i<count;i++){
        if(next.missing[i])continue;
        const c=cellAt(next.x[i],next.y[i]);occupancy[c]++;
        if(demand[c]>0)available++;
      }
      const normal=available/mass;
      for(let i=0;i<demand.length;i++)demand[i]*=normal;
      const frame=densityFrame++;
      for(let n=0;n<count;n++){
        // Rotate a stable traversal to give every crowded mark a turn.
        const i=(n+frame*149)%count,t=anchors[i]?.track;
        if(!t || (t.base.units>=5 && t.base.spread<1.8)) continue;
        const missing=next.missing[i];
        if(missing && !old.missing[i])continue;
        const x=next.x[i],y=next.y[i],cx=Math.floor(x/sx),cy=Math.floor(y/sy),c=cy*cols+cx;
        const crowded=occupancy[c]>Math.max(2,demand[c]*1.12+.35);
        const part=t.part, anchor=anchors[i];
        const rgb=missing ? old.pigment[i] : next.pigment[i];
        const r=rgb>>>16,g=rgb>>8&255,b=rgb&255;
        if(255-(.2126*r+.7152*g+.0722*b)<12)continue;
        const compatible=part && difference(r,g,b,part.rgb[0],part.rgb[1],part.rgb[2])<52*52;
        // Surface boundaries provide a long-lived size reference for sparse
        // pigments. A genuinely enlarging surface increases that reference.
        if(!missing && compatible){
          const ref=.5*Math.log(t.sx*t.sy);
          const delta=ref-next.logSize[i];
          next.logSize[i]+=clamp(delta,-.2,.2)*(crowded?.32:.11);
        }
        if(!missing && !crowded)continue;
        const ax=compatible?t.x+anchor.u*t.sx*t.cos-anchor.v*t.sy*t.sin:x;
        const ay=compatible?t.y+anchor.u*t.sx*t.sin+anchor.v*t.sy*t.cos:y;
        let best=-1,score=0,bx=0,by=0;
        function check(xx,yy){
          if(xx<0||yy<0||xx>=cols||yy>=rows)return;
          const j=yy*cols+xx,need=demand[j];
          if(need<.40||j===c&&!missing)return;
          const gap=(need-occupancy[j])/(1+need);
          if(gap<.16)return;
          const err=difference(r,g,b,red[j],green[j],blue[j]);
          if(err>52*52)return;
          const dx=xx-cx,dy=yy-cy;
          const candidate=gap/(1+err/650+.032*(dx*dx+dy*dy));
          if(candidate<=score)return;
          // Stable offsets distribute marks inside the cell without flicker.
          const mix=Math.imul(i+1,0x9e3779b1)>>>0;
          const tx=(xx+.14+.72*(mix&255)/255)*sx,ty=(yy+.14+.72*(mix>>>16&255)/255)*sy;
          const pixel=pixelAt(tx,ty);
          if(pixel<0 || !pixels[pixel+3] || difference(r,g,b,pixels[pixel],pixels[pixel+1],pixels[pixel+2])>64*64)return;
          score=candidate;best=j;bx=tx;by=ty;
        }
        // Search four short rings in a deterministic, staggered order.
        for(let radius=1;radius<=5;radius++){
          const phase=(i+frame+radius)&3,skew=((i*7+frame)%3)-1;
          for(let side=0;side<4;side++){
            const v=(side+phase)&3;
            check(cx+(v===0?radius:v===1?-radius:skew),cy+(v===2?radius:v===3?-radius:skew));
          }
        }
        if(compatible){
          const xx=Math.floor(ax/sx),yy=Math.floor(ay/sy);
          check(xx,yy);check(xx+1,yy);check(xx-1,yy);check(xx,yy+1);check(xx,yy-1);
        }
        if(best<0)continue;
        if(!missing){
          // Never walk a visible agent across a paper gap. The correction is
          // bounded in source pixels and does not change the agent's identity.
          const dx=bx-x,dy=by-y,d=Math.hypot(dx,dy),step=Math.min(1,grid.step*.85/Math.max(.01,d));
          bx=x+dx*step;by=y+dy*step;
          const mid=pixelAt((x+bx)*.5,(y+by)*.5);
          if(mid<0||difference(r,g,b,pixels[mid],pixels[mid+1],pixels[mid+2])>55*55)continue;
        }
        const pixel=pixelAt(bx,by);
        if(pixel<0||!pixels[pixel+3]||difference(r,g,b,pixels[pixel],pixels[pixel+1],pixels[pixel+2])>60*60)continue;
        const target=cellAt(bx,by);
        if(!missing && target!==c && occupancy[target]>demand[target]+1)continue;
        if(!missing)occupancy[c]--;
        occupancy[target]++;
        next.x[i]=bx;next.y[i]=by;next.missing[i]=0;
        next.pigment[i]=(pixels[pixel]<<16)|(pixels[pixel+1]<<8)|pixels[pixel+2];
        // Keep optical velocity separate from the spacing correction.
        if(missing){
          missed--;next.vx[i]=next.vy[i]=0;
          if(compatible){next.logSize[i]=.5*Math.log(t.sx*t.sy);next.angle[i]=t.heading;}
        }
      }
    }
    // On continuous-tone footage, neighboring flow vectors can all point into
    // the same fold. Recheck the first-frame pigment and maintain the observed
    // density at the scale of a few stamps, including newly exposed surfaces.

    // A video position is continuous, while decoded pixels are centered at
    // half coordinates. Interpolate their ink to avoid popping at pixel edges.
    function toneAtPixel(pixels,index) {
      return (255-.2126*pixels[index]-.7152*pixels[index+1]-.0722*pixels[index+2])*pixels[index+3]/65025;
    }
    function interpolatedTone(pixels,x,y) {
      x=clamp(x-.5,0,width-1);y=clamp(y-.5,0,height-1);
      const col=Math.floor(x),row=Math.floor(y),fx=x-col,fy=y-row;
      const left=4*(row*width+col);
      const right=col+1<width ? left+4 : left, below=row+1<height ? 4*width : 0;
      const top=toneAtPixel(pixels,left)*(1-fx)+toneAtPixel(pixels,right)*fx;
      const bottom=toneAtPixel(pixels,left+below)*(1-fx)+toneAtPixel(pixels,right+below)*fx;
      return top*(1-fy)+bottom*fy;
    }
    const spacing=Math.max(3,Math.sqrt(width*height/count)*2.7);
    const tileCols=Math.ceil(width/spacing),tileRows=Math.ceil(height/spacing);
    const tileW=width/tileCols,tileH=height/tileRows;
    const tileAt=(x,y)=>Math.floor(y/tileH)*tileCols+Math.floor(x/tileW);
    const tileCount=tileCols*tileRows;
    const filled=new Int32Array(dense?tileCount:0);
    const initialDensity=new Float32Array(64), samples=new Float32Array(64);
    if(dense){
      for(const p of placements){
        const k=pixelAt(p.x,p.y);
        if(k>=0)initialDensity[key(source.rgba[k],source.rgba[k+1],source.rgba[k+2])]++;
      }
      for(let k=0;k<source.rgba.length;k+=4)samples[key(source.rgba[k],source.rgba[k+1],source.rgba[k+2])]++;
    }
    const targetDensity=new Float32Array(filled.length);
    const targetColor=new Uint32Array(filled.length);
    const transferCell=new Int32Array(dense?count:0).fill(-1);
    const fadeSteps=new Uint8Array(transferCell.length);
    const vacancies=Array.from({length:64},()=>[]);
    function pigmentDensity(pigment,mean){
      return clamp((initialDensity[pigment]+mean)/(samples[pigment]+tileW*tileH)*tileW*tileH,mean*.35,mean*3);
    }
    // Reserve uncovered parts of the current frame before choosing donors.
    // The short fade reaches zero at the old location before a distant move.
    function replenish(pixels,phase) {
      const mean=count/tileCount;
      let mass=0,budget=Math.ceil(count*.012);
      for(const bucket of vacancies)bucket.length=0;
      for(let j=0;j<tileCount;j++){
        const x=((j%tileCols)+.5)*tileW,y=(Math.floor(j/tileCols)+.5)*tileH,k=pixelAt(x,y);
        const r=pixels[k],g=pixels[k+1],b=pixels[k+2];
        targetColor[j]=(r<<16)|(g<<8)|b;
        targetDensity[j]=pixels[k+3] && Math.min(r,g,b)<245 ? pigmentDensity(key(r,g,b),mean) : 0;
        mass+=targetDensity[j];
      }
      if(!mass)return;
      for(let j=0;j<tileCount;j++){
        targetDensity[j]*=count/mass;
        if(targetDensity[j]>1 && filled[j]<targetDensity[j]*.68){
          const rgb=targetColor[j];
          vacancies[key(rgb>>>16,rgb>>8&255,rgb&255)].push(j);
        }
      }
      for(let n=0;n<count;n++){
        const i=(n+phase*149)%count;
        const dest=transferCell[i],cell=tileAt(next.x[i],next.y[i]);
        if(dest>=0){
          if(--fadeSteps[i]){visibility[i]=fadeSteps[i]/4;continue;}
          // Render one fully hidden frame at the transfer, then grow in place.
          const mix=Math.imul(i+1,0x9e3779b1)>>>0;
          const x=((dest%tileCols)+.12+.76*(mix&255)/255)*tileW;
          const y=(Math.floor(dest/tileCols)+.12+.76*((mix>>>16)&255)/255)*tileH,k=pixelAt(x,y);
          if(!next.missing[i])filled[cell]--;else missed--;
          next.x[i]=x;next.y[i]=y;next.missing[i]=0;
          next.pigment[i]=(pixels[k]<<16)|(pixels[k+1]<<8)|pixels[k+2];
          next.logSize[i]=0;next.vx[i]=next.vy[i]=0;
          transferCell[i]=-1;visibility[i]=0;
          continue;
        }
        if(!budget||visibility[i]<1||next.missing[i]||filled[cell]<Math.max(3,targetDensity[cell]*1.65))continue;
        // Preserve the trajectories of textured marks. Blank background patches
        // supply vacancies on a fast pan without spending a dancer's identity.
        if(!flatGuide[i] || proposal.weight[i]>.82 && Math.hypot(next.vx[i],next.vy[i])>tileW*.24)continue;
        const color=referencePigments[i],r=color>>>16,g=color>>8&255,b=color&255;
        const local=vacancies[key(r,g,b)];
        if(!local.length)continue;
        let best=-1,cost=Infinity;
        const start=(Math.imul(i+phase+1,2654435761)>>>0)%local.length;
        for(let k=0;k<Math.min(6,local.length);k++){
          const j=local[(start+k)%local.length];
          if(filled[j]>=targetDensity[j]*.72)continue;
          const clr=targetColor[j],err=rgbDifference(color,clr>>>16,clr>>8&255,clr&255);
          if(err>45*45)continue;
          const dx=j%tileCols-cell%tileCols,dy=Math.floor(j/tileCols)-Math.floor(cell/tileCols);
          const score=filled[j]/targetDensity[j]+err/1900+.00012*(dx*dx+dy*dy);
          if(score<cost){cost=score;best=j;}
        }
        if(best>=0){
          transferCell[i]=best;fadeSteps[i]=3;visibility[i]=.75;
          filled[best]++;budget--;
        }
      }
    }
    // A featureless part of the stage contains no recoverable velocity.
    // Its first-frame sample stays a spatial reference while the same patch
    // is still present. A performer entering the patch releases the guide.
    const flatGuide=new Uint8Array(dense?count:0);
    const guideSamples=new Int32Array(dense?count*5:0);
    const guideRadius=Math.max(2,Math.round(Math.max(width,height)/110));
    if(dense)for(let i=0;i<count;i++){
      const p=placements[i],color=initialPigments[i];
      let contrast=0,n=0;
      for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
        const k=pixelAt(p.x+u*guideRadius,p.y+v*guideRadius);
        if(k<0)continue;
        contrast+=rgbDifference(color,source.rgba[k],source.rgba[k+1],source.rgba[k+2]);n++;
      }
      flatGuide[i]=contrast/Math.max(1,n)<18**2 ? 1:0;
      if(flatGuide[i])for(let k=0;k<5;k++){
        const u=k===0?-guideRadius:k===1?guideRadius:0,v=k===2?-guideRadius:k===3?guideRadius:0;
        guideSamples[5*i+k]=pixelAt(p.x+u,p.y+v);
      }
    }
    function guideMatches(i,pixels){
      const color=referencePigments[i];
      let err=0,n=0;
      for(let k=5*i;k<5*i+5;k++){
        const j=guideSamples[k];
        if(j<0)continue;
        err+=rgbDifference(color,pixels[j],pixels[j+1],pixels[j+2]);n++;
      }
      return err/Math.max(1,n)<18**2;
    }
    let denseFrame=0;
    function balanceFootage(pixels) {
      filled.fill(0);
      for(let i=0;i<count;i++){
        if(!next.missing[i])filled[tileAt(next.x[i],next.y[i])]++;
        if(transferCell[i]>=0)filled[transferCell[i]]++;
      }
      const mean=count/tileCount;
      const phase=denseFrame++;
      replenish(pixels,phase);
      for(let n=0;n<count;n++){
        const i=(n+phase*149)%count;
        if(transferCell[i]>=0||!visibility[i])continue;
        const x=next.x[i],y=next.y[i],cell=tileAt(x,y);
        const home=referencePigments[i],r=home>>>16,g=home>>8&255,b=home&255;
        const pigment=key(r,g,b);
        const expected=pigmentDensity(pigment,mean);
        if(!next.missing[i]){
          // Local spacing gives an absolute scale reference when small errors
          // in the frame-to-frame zoom have compounded for several seconds.
          const scaleRef=.5*Math.log((expected+2)/(filled[cell]+2));
          next.logSize[i]+=.035*clamp(scaleRef-next.logSize[i],-.36,.36);
        }
        const at=pixelAt(x,y);
        // Chroma is more stable than intensity under stage lighting.
        function error(k){
          const dr=pixels[k]-r,dg=pixels[k+1]-g,db=pixels[k+2]-b;
          return .065*(dr*dr+dg*dg+db*db)+.55*((dr-dg)**2+(db-dg)**2);
        }
        const lost=next.missing[i] || error(at)>34**2;
        if(!lost && (filled[cell]<Math.max(3,expected*1.48) || (i+phase)%3))continue;
        const col=cell%tileCols,row=Math.floor(cell/tileCols);
        const mix=Math.imul(i+1,0x9e3779b1)>>>0;
        const ox=.12+.76*(mix&255)/255,oy=.12+.76*((mix>>>16)&255)/255;
        let best=-1,bx=0,by=0,bestScore=Infinity;
        const reach=lost?3:2;
        for(let dy=-reach;dy<=reach;dy++)for(let dx=-reach;dx<=reach;dx++){
          const cx=col+dx,cy=row+dy;
          if(cx<0||cy<0||cx>=tileCols||cy>=tileRows)continue;
          const j=cy*tileCols+cx;
          if(!lost && (filled[j]+1>=filled[cell] || filled[j]>=expected))continue;
          const u=(cx+ox)*tileW,v=(cy+oy)*tileH,k=pixelAt(u,v);
          if(!pixels[k+3])continue;
          const e=error(k);
          if(e>(lost?30:23)**2)continue;
          const d=(u-x)**2+(v-y)**2;
          const score=e/420+d/(tileW*tileH)*.18+filled[j]/expected;
          if(score<bestScore){bestScore=score;best=j;bx=u;by=v;}
        }
        if(best<0)continue;
        if(!next.missing[i]){
          // Density is a slow correction to measured motion. Never move an
          // entire tile in one frame just because its neighbor is vacant.
          const dx=bx-x,dy=by-y;
          const limit=Math.min(tileW*.72,Math.max(1.5,Math.max(width,height)/83)+.5*Math.hypot(old.vx[i],old.vy[i]));
          const fraction=Math.min(1,limit/Math.max(.001,Math.hypot(dx,dy)));
          bx=x+fraction*dx;by=y+fraction*dy;
          filled[cell]--;
        }else missed--;
        filled[tileAt(bx,by)]++;
        const k=pixelAt(bx,by);
        next.x[i]=bx;next.y[i]=by;next.missing[i]=0;
        next.pigment[i]=(pixels[k]<<16)|(pixels[k+1]<<8)|pixels[k+2];
        next.vx[i]=next.x[i]-old.x[i];next.vy[i]=next.y[i]-old.y[i];
      }
    }
    const vote={};
    function update(frame, geometry) {
      if(frame.width!==width || frame.height!==height)throw Error('Video frame dimensions changed.');
      if(frame.rgba?.length!==previousPixels.length)throw Error('Tracking needs a complete RGBA frame.');
      if(unchanged(previousPixels,frame.rgba))return true;
      const pixels=frame.rgba,currentFlow=flowEngine.prepare(frame);
      // On an actual loop closure we know every stamp's location directly.
      // Restoring that measured keyframe avoids accumulated integration drift.
      if(returnedHome(pixels)){
        visibility.fill(1);exposureGain.fill(1);transferCell.fill(-1);referencePigments.set(initialPigments);
        for(let i=0;i<count;i++){
          const base=placements[i],slot=4*i;
          old.x[i]=base.x;old.y[i]=base.y;old.angle[i]=old.logSize[i]=old.vx[i]=old.vy[i]=old.missing[i]=0;
          old.pigment[i]=initialPigments[i];
          if(geometry){geometry[slot]=base.x;geometry[slot+1]=base.y;geometry[slot+2]=base.size;geometry[slot+3]=base.angle;}
        }
        for(const t of roster){
          t.x=t.base.x;t.y=t.base.y;t.sx=t.sy=1;t.heading=t.vx=t.vy=t.missed=0;
          t.rgb=t.base.rgb;t.mass=t.base.mass;t.part=t.base;
        }
        previousMass=first.mass;previousPixels=pixels;previousFlow=currentFlow;
        previousPoses=placements;missed=framesSinceParts=densityFrame=denseFrame=acceptedFrames=0;
        return false;
      }
      const flow=flowEngine.solve(previousFlow,currentFlow),reliable=collectVotes(flow,pixels);
      // In strongly textured shots most agents have a direct local observation.
      // Refresh absolute pigment anchors periodically or promptly after a loss;
      // a flat subject's boundary remains a frame-by-frame source of evidence.
      const sparseRecovery=sparse && flow.cameraConfidence<.50;
      const recover=sparseRecovery || flatPopulation>count*.05 || reliable<count*.54 || missed>count*.065 ||
        ++framesSinceParts>=12 || (missed>0 && framesSinceParts>=4);
      const grid=recover ? field(frame) : null;
      const cut=grid ? associate(grid) && reliable<count*.20 : false;
      if(grid) framesSinceParts=0;
      missed=0;
      const lastPixels=previousPixels;
      previousFlow=currentFlow;previousPixels=pixels;
      if(!geometry) previousPoses=new Array(count).fill(null);
      if(grid) for(const t of roster) {
        const theta=t.base.angle+t.heading;
        t.cos=Math.cos(theta);t.sin=Math.sin(theta);
      }
      for(let i=0;i<count;i++){
        const slot=i*4,base=placements[i],anchor=anchors[i],t=anchor?.track,part=grid && t?.part;
        if(geometry) geometry[slot+2]=0;
        const priorX=old.x[i],priorY=old.y[i],rgb=old.pigment[i];
        let x=priorX,y=priorY,logSize=old.logSize[i],heading=old.angle[i];
        let ink=-1,fromAnchor=false;
        // Large uniform pigments lack interior texture. Their measured boundary
        // supplies a precise pose and keeps a partially covered region coherent.
        const uniform=!dense && part && t.base.units>=5 && t.base.spread<1.8 && part.spread<4;
        // Keep a stable subset of each sparse pigment tied to its measured
        // shape boundary. The surrounding flow-tracked marks can then follow
        // local texture while those guides also cover newly revealed ink.
        let scaffold=false;
        if(sparseRecovery && part && (Math.imul(i+1,0x9e3779b1)>>>29)<4) {
          const hx=t.x+anchor.u*t.sx*t.cos-anchor.v*t.sy*t.sin, hy=t.y+anchor.u*t.sx*t.sin+anchor.v*t.sy*t.cos;
          const hp=pixelAt(hx,hy);
          scaffold=hp>=0 && pixels[hp+3]>200 && difference(pixels[hp],pixels[hp+1],pixels[hp+2],part.rgb[0],part.rgb[1],part.rgb[2])<48**2;
        }
        if(!cut && !old.missing[i] && !uniform && !scaffold) {
          consensus(i,pixels,vote);
          if (vote.weight>.095) {
            x=priorX+vote.dx;y=priorY+vote.dy;
            const idx=pixelAt(x,y);
            if(idx>=0 && rgbDifference(rgb,pixels[idx],pixels[idx+1],pixels[idx+2])<105**2) {
              ink=idx;
              logSize=clamp(logSize+vote.logSize,-1.2,1.35);
              heading+=vote.angle;
            }
          }
          // Weak local texture can ride the previous velocity across a short
          // gap if that location still has the agent's pigment.
          if(ink<0 && reliable>count*.20) {
            x=priorX+old.vx[i];y=priorY+old.vy[i];
            const idx=pixelAt(x,y);
            if(idx>=0 && rgbDifference(rgb,pixels[idx],pixels[idx+1],pixels[idx+2])<39**2) ink=idx;
          }
        }
        if(ink<0 && part) {
          x=t.x+anchor.u*t.sx*t.cos-anchor.v*t.sy*t.sin;
          y=t.y+anchor.u*t.sx*t.sin+anchor.v*t.sy*t.cos;
          const idx=pixelAt(x,y);
          if(idx>=0 && difference(pixels[idx],pixels[idx+1],pixels[idx+2],part.rgb[0],part.rgb[1],part.rgb[2])<84**2) {
            ink=idx;fromAnchor=true;
            logSize=.5*Math.log(t.sx*t.sy);heading=t.heading;
          }
        }
        if(fromAnchor && !cut && (dense || sparseRecovery) && !uniform && !old.missing[i]){
          const dx=x-priorX,dy=y-priorY,reach=grid.step*3.5;
          // A changing connected component can offer a distant copy of a
          // similar pigment. Keep an already visible agent on its current
          // surface; if that surface is occluded, allow a hidden frame before
          // its ID is eligible to reacquire a distant location.
          if(dx*dx+dy*dy>reach*reach){
            const home=pixelAt(priorX,priorY);
            if(home>=0 && pixels[home+3] && rgbDifference(rgb,pixels[home],pixels[home+1],pixels[home+2])<52*52){
              const step=reach/Math.hypot(dx,dy),u=priorX+dx*step,v=priorY+dy*step;
              const mid=pixelAt((priorX+u)*.5,(priorY+v)*.5),end=pixelAt(u,v);
              if(end>=0 && mid>=0 && rgbDifference(rgb,pixels[mid],pixels[mid+1],pixels[mid+2])<55*55 &&
                rgbDifference(rgb,pixels[end],pixels[end+1],pixels[end+2])<55*55){
                x=u;y=v;ink=end;
              }else{x=priorX;y=priorY;ink=home;}
              heading=old.angle[i];logSize=old.logSize[i];
            }else ink=-1;
          }
        }
        if(denseFrame && flatGuide[i] && !cut && transferCell[i]<0){
          const dx=base.x-priorX,dy=base.y-priorY,distance2=dx*dx+dy*dy;
          if(distance2<4*tileW*tileW && guideMatches(i,pixels)){
            const limit=Math.max(1,tileW*.32);
            const blend=distance2<=(limit/.42)**2 ? .42 : limit/Math.hypot(dx,dy);
            x=priorX+dx*blend;y=priorY+dy*blend;
            ink=pixelAt(x,y);logSize*=.91;heading*=.95;
          }
        }
        if(dense && ink>=0 && !cut && !old.missing[i]){
          const vx=x-priorX,vy=y-priorY,ax=vx-old.vx[i],ay=vy-old.vy[i];
          const change=Math.hypot(ax,ay),unit=Math.max(1,Math.max(width,height)/230);
          if(change>2.8*unit){
            // An untextured stage can match many distant positions equally
            // well. Demand a patch improvement before accelerating a mark.
            const px=clamp(priorX+old.vx[i],0,width-.001),py=clamp(priorY+old.vy[i],0,height-.001);
            const radius=Math.max(1,Math.round(unit*2));
            let moving=0,coasting=0;
            for(let k=0;k<5;k++){
              const u=k===0?-radius:k===1?radius:0,v=k===2?-radius:k===3?radius:0;
              const src=pixelAt(priorX+u,priorY+v),a=pixelAt(x+u,y+v),b=pixelAt(px+u,py+v);
              if(src<0||a<0||b<0)continue;
              for(let c=0;c<3;c++){moving+=Math.abs(lastPixels[src+c]-pixels[a+c]);coasting+=Math.abs(lastPixels[src+c]-pixels[b+c]);}
            }
            const benefit=clamp((coasting-moving)/180,0,1);
            const allowed=unit*(1.45+benefit*5),fraction=Math.min(1,allowed/change);
            const u=clamp(px+ax*fraction,0,width-.001),v=clamp(py+ay*fraction,0,height-.001);
            const mid=pixelAt(u,v);
            if(pixels[mid+3]){x=u;y=v;ink=mid;}
          }
        }
        const tone=ink<0 ? 0 : (255-.2126*pixels[ink]-.7152*pixels[ink+1]-.0722*pixels[ink+2])*pixels[ink+3]/65025;
        if(tone<.003) {
          missed++;
          if(dense)visibility[i]=0;
          next.x[i]=priorX;next.y[i]=priorY;next.angle[i]=old.angle[i];next.logSize[i]=old.logSize[i];
          next.vx[i]=old.vx[i]*.6;next.vy[i]=old.vy[i]*.6;next.pigment[i]=rgb;
          next.missing[i]=Math.min(65535,old.missing[i]+1);
          continue;
        }
        const r=pixels[ink],g=pixels[ink+1],b=pixels[ink+2];
        next.x[i]=x;next.y[i]=y;next.angle[i]=heading;next.logSize[i]=logSize;
        next.pigment[i]=(r<<16)|(g<<8)|b;next.missing[i]=0;
        next.vx[i]=old.missing[i] || (fromAnchor&&cut) ? 0 : x-priorX;
        next.vy[i]=old.missing[i] || (fromAnchor&&cut) ? 0 : y-priorY;
      }
      if(sparseRecovery && grid && grid.paper>.30 && !cut)balance(grid,pixels);
      if(dense){
        for(let i=0;i<count;i++)if(!next.missing[i] && transferCell[i]<0)visibility[i]=Math.min(1,visibility[i]+.28);
        if(cut){referencePigments.set(next.pigment);transferCell.fill(-1);visibility.fill(1);}
        else if(++acceptedFrames>8)balanceFootage(pixels);
      }
      for(let i=0;i<count;i++){
        if(next.missing[i])continue;
        const slot=4*i,base=placements[i],x=next.x[i],y=next.y[i],logSize=next.logSize[i],heading=next.angle[i];
        const ink=pixelAt(x,y),r=pixels[ink],g=pixels[ink+1],b=pixels[ink+2];
        const tone=dense ? interpolatedTone(pixels,x,y) : toneAtPixel(pixels,ink);
        let exposure=Math.sqrt(tone/initialTone[i]);
        if(dense) {
          const prior=exposureGain[i];
          if(!cut && !old.missing[i] && visibility[i]>=1) {
            // Small exposure oscillations at an edge are common with compression
            // and grain. Follow a sustained light change, accelerating on a step.
            const delta=exposure-prior;
            const change=Math.abs(delta)/Math.max(.2,prior);
            exposure=prior+delta*(.35+.65*Math.min(1,change/.45));
          }
          exposureGain[i]=exposure;
        }
        const gain=clamp(Math.exp(logSize)*exposure,.25,3.5);
        const angle=base.angle+heading*180/Math.PI,clearance=2*Math.min(x,width-x,y,height-y);
        let size=base.size*gain*visibility[i];
        if(size*Math.SQRT2>clearance) {
          const rad=angle*Math.PI/180;
          size=Math.min(size,clearance/(Math.abs(Math.cos(rad))+Math.abs(Math.sin(rad))));
        }
        if(geometry) {
          geometry[slot]=x;geometry[slot+1]=y;geometry[slot+2]=size;geometry[slot+3]=angle;
        } else previousPoses[i]={index:base.index,x,y,size,angle,scale:base.scale*gain,rgb:[r,g,b]};
      }
      [old,next]=[next,old];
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
  function continuousGray(frame,checkPaper=false){
    const pixels=frame.rgba,step=Math.max(1,Math.floor(frame.width*frame.height/1600));
    let total=0,colored=0,paper=0;
    for(let k=0;k<pixels.length;k+=4*step){
      const r=pixels[k],g=pixels[k+1],b=pixels[k+2];
      if(Math.max(r,g,b)-Math.min(r,g,b)>10)colored++;
      if(pixels[k+3]<32||Math.min(r,g,b)>247)paper++;
      total++;
    }
    return colored<total*.025 && (!checkPaper||paper<total*.30);
  }

  // On grayscale footage a foreground fold and the stage can have exactly the
  // same pigment. Keep a spatial halftone lattice and let measured flow move
  // each impression inside its cell. Re-expose the lattice from current light.
  function start(source,placements,{lockGlyphs=false}={}){
    if(placements.length<512 || !continuousGray(source,true))return startTracked(source,placements);
    const engine=globalThis.PlateEmojiFlow,{width,height}=source,count=placements.length;
    let previous=source,pyramid=engine.prepare(source),colorTracker=null,changed=false;
    const home=new Float32Array(count),light=new Float32Array(count),glyphs=Uint32Array.from(placements,p=>p.index);
    const geom=new Float64Array(count*4),radius=Math.max(1,Math.sqrt(width*height/count)*.48);
    const bands=Array.from({length:32},()=>[]),vote={};
    function grayAt(pixels,x,y){
      const col=clamp(Math.floor(x),0,width-1),row=clamp(Math.floor(y),0,height-1),k=4*(row*width+col);
      return 255-(255-(pixels[k]+2*pixels[k+1]+pixels[k+2])*.25)*pixels[k+3]/255;
    }
    function shade(pixels,x,y){
      const a=radius*.70;
      return (4*grayAt(pixels,x,y)+grayAt(pixels,x-a,y)+grayAt(pixels,x+a,y)+
        grayAt(pixels,x,y-a)+grayAt(pixels,x,y+a))*.125;
    }
    for(let i=0;i<count;i++){
      const p=placements[i];
      home[i]=light[i]=shade(source.rgba,p.x,p.y);
      geom.set([p.x,p.y,p.size,p.angle],i*4);
      const band=bands[clamp(Math.floor(light[i]/8),0,31)];
      if(!band.includes(p.index)&&band.length<16)band.push(p.index);
    }
    const palette=bands.map((bucket,i)=>{
      if(bucket.length)return bucket;
      for(let d=1;d<32;d++)for(const b of [bands[i-d],bands[i+d]])if(b?.length)return b;
      return bucket;
    });
    function poses(){
      return placements.map((p,i)=>{
        const k=4*i,l=Math.round(light[i]);
        return geom[k+2]>0?{index:glyphs[i],x:geom[k],y:geom[k+1],size:geom[k+2],
          scale:p.scale*geom[k+2]/Math.max(.001,p.size),angle:geom[k+3],rgb:[l,l,l]}:null;
      });
    }
    function update(frame){
      if(frame.width!==width||frame.height!==height||frame.rgba?.length!==source.rgba.length)throw Error('Tracking needs a complete RGBA frame of the original dimensions.');
      if(unchanged(previous.rgba,frame.rgba))return true;
      if(!continuousGray(frame)){
        const last=poses().map((p,i)=>p||{...placements[i],index:glyphs[i]});
        colorTracker=startTracked(previous,last);
        return false;
      }
      const next=engine.prepare(frame),flow=engine.solve(pyramid,next);
      for(let i=0;i<count;i++){
        const p=placements[i],k=i*4;
        flow.sample(geom[k],geom[k+1],vote);
        const dx=.58*(geom[k]-p.x)+vote.dx*vote.confidence*.55,dy=.58*(geom[k+1]-p.y)+vote.dy*vote.confidence*.55;
        const weight=Math.min(1,radius/Math.max(.001,Math.hypot(dx,dy)));
        const x=clamp(p.x+dx*weight,0,width-.001),y=clamp(p.y+dy*weight,0,height-.001);
        const l=shade(frame.rgba,x,y),oldLight=light[i];
        // Retain the artwork while its sampled light level fits.
        if(lockGlyphs)light[i]=l;
        else if(Math.abs(l-oldLight)>11 || (glyphs[i]!==p.index && Math.abs(l-home[i])<6)){
          const band=palette[clamp(Math.floor(l/8),0,31)];
          const index=Math.abs(l-home[i])<8?p.index:band[(Math.imul(i+1,0x9e3779b1)>>>0)%band.length];
          changed ||= index!==glyphs[i];glyphs[i]=index;light[i]=l;
        }
        const angle=p.angle+.45*(geom[k+3]-p.angle)+clamp(vote.angle,-.25,.25)*vote.confidence*20;
        const gain=clamp(((259-l)/(259-home[i]))**(lockGlyphs?1.12:.82),.18,2.5);
        const rad=angle*Math.PI/180,room=2*Math.min(x,width-x,y,height-y)/(Math.abs(Math.sin(rad))+Math.abs(Math.cos(rad)));
        geom[k]=x;geom[k+1]=y;geom[k+2]=Math.min(room,p.size*gain);geom[k+3]=angle;
      }
      pyramid=next;previous=frame;return false;
    }
    return {
      initialGeometry:()=>geom.slice(),
      advance(frame){
        if(!colorTracker)update(frame);
        return colorTracker?colorTracker.advance(frame):poses();
      },
      updateGeometry(frame,out){
        if(!(out instanceof Float64Array)||out.length!==geom.length)throw Error('Tracked film coordinates must align with the initial auction.');
        if(colorTracker)return colorTracker.updateGeometry(frame,out);
        const held=update(frame);
        if(colorTracker)return colorTracker.updateGeometry(frame,out);
        out.set(geom);return held;
      },
      takeGlyphs(){if(!changed)return null;changed=false;return glyphs.slice();}
    };
  }
  globalThis.PlateEmojiMotion=Object.freeze({start});
})();
