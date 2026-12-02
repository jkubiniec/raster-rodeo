// Sparse color-patch tracking on an image pyramid. Nearby correspondences vote
// for a local similarity transform once per grid cell, shared by every agent.
(() => {
  'use strict';
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  // A 5×5 checkerboard samples edge orientation while limiting patch comparisons.
  const patch=[];
  for (let y=-2;y<=2;y++) for (let x=-2;x<=2;x++) if ((x+y)%2===0) patch.push([x,y]);

  const littleEndian=new Uint32Array(new Uint8Array([1,0,0,0]).buffer)[0]===1;
  function prepare({width,height,rgba}) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || rgba?.length!==width*height*4) {
      throw Error('Motion matching requires a complete RGBA frame.');
    }
    const factor=Math.min(1,256/Math.max(width,height));
    const w=Math.max(1,Math.round(width*factor)), h=Math.max(1,Math.round(height*factor));
    const rgb=new Uint8Array(w*h*3),sx=width/w,sy=height/h;
    let paper=0;
    const bx=Int32Array.from({length:w+1},(_,i)=>Math.round(i*sx));
    // The standard 768-pixel film field reduces by three. Sum red and blue in
    // separate 16-bit lanes, preserving the generic box filter's exact rounding.
    const bytePixels=rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray;
    const packed=littleEndian && width===3*w && height===3*h && bytePixels && rgba.byteOffset%4===0
      ? new Uint32Array(rgba.buffer,rgba.byteOffset,width*height) : null;
    for (let y=0;y<h;y++) {
      const y0=Math.round(y*sy),y1=Math.round((y+1)*sy);
      for (let x=0;x<w;x++) {
        if(packed){
          let rb=0,green=0,opaque=-1;
          for(let k=y0*width+3*x,end=k+3*width;k<end;k+=width){
            const a=packed[k],b=packed[k+1],c=packed[k+2];
            rb+=(a&0xff00ff)+(b&0xff00ff)+(c&0xff00ff);
            green+=(a&0xff00)+(b&0xff00)+(c&0xff00);
            opaque&=a&b&c;
          }
          if((opaque>>>24)===255){
            const at=3*(y*w+x);
            rgb[at]=255-Math.round((2295-(rb&65535))/9);
            rgb[at+1]=255-Math.round((2295-(green>>>8))/9);
            rgb[at+2]=255-Math.round((2295-(rb>>>16))/9);
            if(Math.min(rgb[at],rgb[at+1],rgb[at+2])>247)paper++;
            continue;
          }
        }
        let r=0,g=0,b=0;
        for (let j=y0;j<y1;j++) for (let i=j*width+bx[x];i<j*width+bx[x+1];i++) {
          const at=i*4,alpha=rgba[at+3];
          r+=(255-rgba[at])*alpha;g+=(255-rgba[at+1])*alpha;b+=(255-rgba[at+2])*alpha;
        }
        const n=255*(y1-y0)*(bx[x+1]-bx[x]),at=3*(y*w+x);
        rgb[at]=255-Math.round(r/n);rgb[at+1]=255-Math.round(g/n);rgb[at+2]=255-Math.round(b/n);
        if(Math.min(rgb[at],rgb[at+1],rgb[at+2])>247)paper++;
      }
    }
    const levels=[];
    function level(w,h,rgb) {
      const offsets=Int32Array.from(patch,([x,y])=>(x+y*w)*3);
      return {w,h,rgb,offsets};
    }
    levels.push(level(w,h,rgb));
    while (levels.length<3 && Math.min(levels.at(-1).w,levels.at(-1).h)>=24) {
      const p=levels.at(-1),nw=Math.ceil(p.w/2),nh=Math.ceil(p.h/2);
      const next=new Uint8Array(3*nw*nh);
      for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
        const a=3*(y*2*p.w+x*2),b=x*2+1<p.w?a+3:a,c=y*2+1<p.h?a+p.w*3:a;
        const d=c+b-a,dest=3*(y*nw+x);
        for(let k=0;k<3;k++)next[dest+k]=(p.rgb[a+k]+p.rgb[b+k]+p.rgb[c+k]+p.rgb[d+k]+2)>>2;
      }
      levels.push(level(nw,nh,next));
    }
    const step=clamp(Math.floor(Math.min(w,h)/8),5,paper>w*h*.35?9:7);
    const cols=Math.ceil(w/step),rows=Math.ceil(h/step),features=new Array(rows*cols);
    // Integral structure tensor: a patch with two independent image gradients
    // constrains both directions, unlike a long straight edge.
    const stride=w+1,xx=new Float32Array(stride*(h+1)),xy=new Float32Array(xx.length),yy=new Float32Array(xx.length);
    for(let y=1;y<h-1;y++) {
      let ax=0,ay=0,ac=0;
      for(let x=1;x<w-1;x++) {
        const at=3*(y*w+x);
        for(let k=0;k<3;k++) {
          const gx=rgb[at+k+3]-rgb[at+k-3],gy=rgb[at+k+w*3]-rgb[at+k-w*3];
          ax+=gx*gx;ay+=gy*gy;ac+=gx*gy;
        }
        const t=(y+1)*stride+x+1;xx[t]=xx[t-stride]+ax;xy[t]=xy[t-stride]+ac;yy[t]=yy[t-stride]+ay;
      }
    }
    // Smooth colored strokes on paper may have strong one-directional edges
    // but little evidence for motion along those edges. Retain their measured
    // two-directional texture so the tracker can rely on pigment boundaries.
    const support=paper>w*h*.35 ? new Uint8Array(w*h) : null;
    const sum=(a,lo,hi)=>a[hi]-a[hi-5]-a[lo+5]+a[lo];
    for(let cy=0;cy<rows;cy++)for(let cx=0;cx<cols;cx++) {
      let best=8,point=null;
      const left=cx*step,top=cy*step;
      for(let y=Math.max(3,top);y<Math.min(h-3,top+step);y++)for(let x=Math.max(3,left);x<Math.min(w-3,left+step);x++){
        const lo=(y-2)*stride+x-2,hi=(y+3)*stride+x+3;
        const a=sum(xx,lo,hi),b=sum(xy,lo,hi),c=sum(yy,lo,hi);
        const eig=Math.max(0,(a+c-Math.sqrt((a-c)*(a-c)+4*b*b))/150);
        // A slight center preference spreads points along broad textured runs.
        if(support)support[y*w+x]=Math.min(255,Math.sqrt(eig)*8);
        const rank=eig/(1+.018*((x-left-step/2)**2+(y-top-step/2)**2));
        if(rank>best){best=rank;point={x,y,texture:Math.sqrt(eig),channel:0};}
      }
      // Match the channel with the clearest edge across the patch. The RGB
      // center remains part of the cost so equal-brightness hues stay distinct.
      if(point) {
        const at=3*(point.y*w+point.x);
        let strongest=0;
        for(let k=0;k<3;k++) {
          const strength=Math.abs(rgb[at+k-6]-rgb[at+k+6])+Math.abs(rgb[at+k-6*w]-rgb[at+k+6*w])+
            Math.abs(rgb[at+k-6*w-6]-rgb[at+k+6*w+6])+Math.abs(rgb[at+k-6*w+6]-rgb[at+k+6*w-6]);
          if(strength>strongest){point.channel=k;strongest=strength;}
        }
      }
      features[cy*cols+cx]=point;
    }
    return {width,height,w,h,sx,sy,levels,features,step,cols,rows,support};
  }

  function patchCost(a,b,origin,x,y,ch) {
    const center=3*(y*b.w+x),src=a.rgb,dst=b.rgb,off=a.offsets;
    const q=origin+ch,t=center+ch;
    let error=Math.abs(src[origin]-dst[center])+Math.abs(src[origin+1]-dst[center+1])+Math.abs(src[origin+2]-dst[center+2]);
    for(let n=0;n<off.length;n++) error+=Math.abs(src[q+off[n]]-dst[t+off[n]]);
    return error/16;
  }
  function match(p,q,f) {
    let dx=0,dy=0,started=false,quality=0;
    for(let l=p.levels.length-1;l>=0;l--) {
      const a=p.levels[l],b=q.levels[l],unit=2**l;
      const x=Math.round((f.x+.5)/unit-.5),y=Math.round((f.y+.5)/unit-.5);
      if(x<2||x>=a.w-2||y<2||y>=a.h-2)continue;
      const predictedX=x+Math.round(dx/unit),predictedY=y+Math.round(dy/unit);
      const radius=started?2:6,origin=3*(y*a.w+x);
      const left=Math.max(2,predictedX-radius),right=Math.min(b.w-3,predictedX+radius);
      const top=Math.max(2,predictedY-radius),bottom=Math.min(b.h-3,predictedY+radius);
      let best=Infinity,bx=0,by=0;
      for(let cy=top;cy<=bottom;cy++) for(let cx=left;cx<=right;cx++) {
        const error=patchCost(a,b,origin,cx,cy,f.channel)+.025*(Math.abs(cx-predictedX)+Math.abs(cy-predictedY));
        if(error<best){best=error;bx=cx;by=cy;}
      }
      if(!Number.isFinite(best))return null;
      dx=(bx-x)*unit;dy=(by-y)*unit;started=true;
      if(l===0) {
        const center=patchCost(a,b,origin,bx,by,f.channel);
        if(x>=4 && x<a.w-4 && y>=4 && y<a.h-4 && bx>=4 && bx<b.w-4 && by>=4 && by<b.h-4) {
          // Symmetric image gradients estimate signed subpixel shifts. Fitting
          // the absolute-error scores instead biases tiny video motions to zero.
          const dst=3*(by*b.w+bx),row=a.w*3;
          // Blend three- and five-point derivatives: fine texture needs the
          // wider stencil, but an unfiltered fourth-order derivative amplifies
          // codec noise. Both stencils have unit gain on a linear ramp.
          let xx=0,yy=0,xy=0,xt=0,yt=0;
          for(const off of a.offsets) for(let c=0;c<3;c++){
            const i=origin+off+c,j=dst+off+c;
            const gx=.3*(a.rgb[i+3]-a.rgb[i-3]+b.rgb[j+3]-b.rgb[j-3])-(a.rgb[i+6]-a.rgb[i-6]+b.rgb[j+6]-b.rgb[j-6])/40;
            const gy=.3*(a.rgb[i+row]-a.rgb[i-row]+b.rgb[j+row]-b.rgb[j-row])-(a.rgb[i+2*row]-a.rgb[i-2*row]+b.rgb[j+2*row]-b.rgb[j-2*row])/40;
            const dt=a.rgb[i]-b.rgb[j];
            xx+=gx*gx;yy+=gy*gy;xy+=gx*gy;xt+=gx*dt;yt+=gy*dt;
          }
          const determinant=xx*yy-xy*xy;
          if(determinant>1e-4*(xx+yy)**2 && determinant>1) {
            dx+=clamp((yy*xt-xy*yt)/determinant,-.8,.8);
            dy+=clamp((xx*yt-xy*xt)/determinant,-.8,.8);
          }
        }
        // Reject a feature that no longer resembles its original neighborhood.
        const tolerance=10+.28*Math.min(f.texture,55);
        quality=Math.exp(-.65*(center/tolerance)**2)*Math.min(1,f.texture/12);
      }
    }
    return quality>.09 ? {x:f.x,y:f.y,dx,dy,weight:quality} : null;
  }
  // A camera move may carry broad, featureless areas. Accept a whole-frame
  // prior only if independent landmarks in at least half the image sectors
  // agree. Two points determine a similarity; score widely separated pairs.
  function cameraModel(matches,w,h) {
    const pts=matches.filter(p=>p && p.weight>.22);
    if(pts.length<12)return null;
    const n=pts.length,threshold=2.0;
    let best=0,tx=0,ty=0,a=0,b=0,total=0;
    for(const p of pts)total+=p.weight*p.weight;
    for(let i=0;i<32;i++){
      const p=pts[(i*37)%n],q=pts[(i*61+Math.floor(n*.43))%n];
      const rx=q.x-p.x,ry=q.y-p.y,span=rx*rx+ry*ry;
      if(span<Math.min(w,h)**2*.045)continue;
      const vx=q.dx-p.dx,vy=q.dy-p.dy,ca=(vx*rx+vy*ry)/span,cb=(vy*rx-vx*ry)/span;
      const cx=p.dx-ca*p.x+cb*p.y,cy=p.dy-cb*p.x-ca*p.y;
      let score=0;
      for(const v of pts){
        const ex=v.dx-cx-ca*v.x+cb*v.y,ey=v.dy-cy-cb*v.x-ca*v.y;
        score+=v.weight*v.weight*Math.max(0,1-(ex*ex+ey*ey)/threshold);
      }
      if(score>best){best=score;tx=cx;ty=cy;a=ca;b=cb;}
    }
    if(best<total*.57)return null;
    let sectors=0,fit=0;
    for(let pass=0;pass<2;pass++){
      let weight=0,px=0,py=0,vx=0,vy=0,rad=0,dot=0,cross=0,mask=0;
      for(const r of pts){
        const ex=r.dx-tx-a*r.x+b*r.y,ey=r.dy-ty-b*r.x-a*r.y;
        const residual=ex*ex+ey*ey;
        if(residual>=threshold)continue;
        const z=r.weight*r.weight*(1-residual/threshold)**2;
        weight+=z;px+=z*r.x;py+=z*r.y;vx+=z*r.dx;vy+=z*r.dy;
        rad+=z*(r.x*r.x+r.y*r.y);dot+=z*(r.x*r.dx+r.y*r.dy);cross+=z*(r.x*r.dy-r.y*r.dx);
        if(r.weight>.3)mask|=1<<((4*r.x/w|0)+4*(4*r.y/h|0));
      }
      if(weight<1)return null;
      px/=weight;py/=weight;vx/=weight;vy/=weight;
      const spread=rad-weight*(px*px+py*py);
      if(spread<weight*.018*Math.min(w,h)**2)return null;
      a=(dot-weight*(px*vx+py*vy))/spread;b=(cross-weight*(px*vy-py*vx))/spread;
      tx=vx-a*px+b*py;ty=vy-b*px-a*py;
      sectors=0;for(;mask;mask&=mask-1)sectors++;
      fit=weight/total;
    }
    if(sectors<8 || fit<.53)return null;
    return {tx,ty,a,b,weight:clamp((fit-.47)/.21,0,1)*Math.min(1,sectors/11)};
  }
  function solve(prev,curr) {
    if (prev.width!==curr.width || prev.height!==curr.height) throw Error('Motion frame dimensions changed.');
    const {w,h,sx,sy,step,rows,cols}=prev,marked=prev.features.map(f=>f && match(prev,curr,f));
    const global=cameraModel(marked,w,h);
    const n=rows*cols;
    // Each cell stores displacement at its own center and the real/imaginary
    // parts of the local similarity derivative. Coordinates use pyramid pixels.
    const ux=new Float32Array(n),uy=new Float32Array(n),real=new Float32Array(n),imag=new Float32Array(n),confidence=new Float32Array(n);
    const points=[],weights=[],order=[];
    for(let gy=0;gy<rows;gy++)for(let gx=0;gx<cols;gx++) {
      const cell=gy*cols+gx,x=(gx+.5)*step-.5,y=(gy+.5)*step-.5;
      points.length=weights.length=order.length=0;
      for(let j=Math.max(0,gy-3);j<=Math.min(rows-1,gy+3);j++)for(let i=Math.max(0,gx-3);i<=Math.min(cols-1,gx+3);i++){
        const r=marked[j*cols+i];if(!r)continue;
        const distance=(r.x-x)**2+(r.y-y)**2;
        if(distance>10*step*step)continue;
        const weight=r.weight*r.weight*Math.exp(-distance/(2.6*step*step));
        order.push(points.length);points.push(r);weights.push(weight);
      }
      if(!points.length)continue;
      function median(key) {
        order.sort((i,j)=>points[i][key]-points[j][key]);
        let total=0,acc=0;for(const k of order)total+=weights[k];
        for(const k of order){acc+=weights[k];if(acc>=total/2)return points[k][key];}
      }
      let dx=median('dx'),dy=median('dy'),a=0,b=0,total=0,nearness=0,agreement=0;
      // Fit rotation and scale around the query by weighted least squares.
      // Reweight twice by reprojection error to reject occlusion/bad matches.
      for(let pass=0;pass<2;pass++){
        let px=0,py=0,vx=0,vy=0,rad=0,dot=0,cross=0;
        total=nearness=agreement=0;
        const tolerance=pass===0?3.2:1.6;
        for(let k=0;k<points.length;k++){
          const r=points[k],rx=r.x-x,ry=r.y-y;
          const residual=(r.dx-dx-a*rx+b*ry)**2+(r.dy-dy-b*rx-a*ry)**2;
          const robust=1/(1+residual/(tolerance*tolerance))**2;
          const weight=weights[k]*robust;
          total+=weight;px+=weight*rx;py+=weight*ry;vx+=weight*r.dx;vy+=weight*r.dy;
          rad+=weight*(rx*rx+ry*ry);dot+=weight*(rx*r.dx+ry*r.dy);cross+=weight*(rx*r.dy-ry*r.dx);
          nearness=Math.max(nearness,r.weight*Math.exp(-(rx*rx+ry*ry)/(4.2*step*step))*robust);
          agreement+=weights[k];
        }
        if(total<.015)break;
        px/=total;py/=total;vx/=total;vy/=total;
        const spread=Math.max(0,rad-total*(px*px+py*py));
        // Degenerate support can only determine translation.
        const divisor=spread+total*step*step*.014;
        a=clamp((dot-total*(px*vx+py*vy))/divisor,-.5,.65);
        b=clamp((cross-total*(px*vy-py*vx))/divisor,-.7,.7);
        dx=vx-a*px+b*py;dy=vy-b*px-a*py;
      }
      if(total<.015)continue;
      ux[cell]=dx;uy[cell]=dy;real[cell]=a;imag[cell]=b;
      confidence[cell]=nearness*Math.min(1,.37+Math.sqrt(total)*.44)*Math.min(1,.55+.55*total/Math.max(agreement,.0001));
    }
    const src=prev.levels[0].rgb,dst=curr.levels[0].rgb;
    function sample(x,y,out) {
      out.dx=out.dy=out.angle=out.confidence=0;out.scale=1;
      if(!(x>=0&&x<prev.width&&y>=0&&y<prev.height))return out;
      const px=x/sx-.5,py=y/sy-.5;
      const fx=clamp((px+.5)/step-.5,0,cols-1),fy=clamp((py+.5)/step-.5,0,rows-1);
      const ix=Math.floor(fx),iy=Math.floor(fy),tx=fx-ix,ty=fy-iy;
      let total=0,dx=0,dy=0,a=0,b=0,c=0;
      for(let j=0;j<=1;j++)for(let i=0;i<=1;i++){
        const cx=Math.min(cols-1,ix+i),cy=Math.min(rows-1,iy+j),cell=cy*cols+cx;
        const blend=(i?tx:1-tx)*(j?ty:1-ty),conf=confidence[cell],weight=blend*conf;
        const rx=px-((cx+.5)*step-.5),ry=py-((cy+.5)*step-.5);
        dx+=weight*(ux[cell]+real[cell]*rx-imag[cell]*ry);
        dy+=weight*(uy[cell]+imag[cell]*rx+real[cell]*ry);
        a+=weight*real[cell];b+=weight*imag[cell];total+=weight;c+=blend*conf;
      }
      if(total>=.015) {dx/=total;dy/=total;a/=total;b/=total;}
      else if(!global) return out;
      if(global) {
        const cx=global.tx+global.a*px-global.b*py,cy=global.ty+global.b*px+global.a*py;
        const disagreement=(cx-dx)**2+(cy-dy)**2;
        // Strongly supported camera motion fills empty cells. A disagreeing
        // nearby feature keeps its own object's motion.
        const localOdds=total/(1.15-total);
        const agreement=(total>.30 && disagreement>1.15) ? 0 : 1/(1+.25*disagreement*disagreement*localOdds*localOdds);
        const mix=total<.015 ? 1 : global.weight*Math.max(1-total/.36,agreement);
        dx+=mix*(cx-dx);dy+=mix*(cy-dy);
        a+=mix*(global.a-a);b+=mix*(global.b-b);
        c=Math.max(c,mix*global.weight*.87);
      }
      // A minority surface (a moving sleeve in front of a static stage) can
      // have a well-matched feature and still lose the cell's majority fit.
      // Compare the nearby measured displacements using the agent's own patch.
      if (!prev.support) {
        const ox=Math.round(px),oy=Math.round(py);
        if(ox>=1 && oy>=1 && ox<w-1 && oy<h-1){
          const origin=3*(oy*w+ox);
          function residual(vx,vy){
            const u=Math.round(px+vx),v=Math.round(py+vy);
            if(u<1||v<1||u>=w-1||v>=h-1)return Infinity;
            const target=3*(v*w+u), stride=3*w;
            let err=0;
            for(let ch=0;ch<3;ch++){
              const i=origin+ch,j=target+ch;
              err+=Math.abs(src[i]-dst[j])*2+Math.abs(src[i-3]-dst[j-3])+
                Math.abs(src[i+3]-dst[j+3])+Math.abs(src[i-stride]-dst[j-stride])+Math.abs(src[i+stride]-dst[j+stride]);
            }
            return err/18;
          }
          let best=residual(dx,dy);
          if(best>4){
            let vx=dx,vy=dy;
            for(let gy=Math.max(0,iy-1);gy<=Math.min(rows-1,iy+1);gy++)for(let gx=Math.max(0,ix-1);gx<=Math.min(cols-1,ix+1);gx++){
              const f=marked[gy*cols+gx];
              if(!f || f.weight<.25 || Math.abs(f.dx-dx)+Math.abs(f.dy-dy)<.8)continue;
              const d=(f.x-px)**2+(f.y-py)**2;
              const score=residual(f.dx,f.dy)+1.8+.025*d/step+2*(1-f.weight);
              if(score<best){best=score;vx=f.dx;vy=f.dy;}
            }
            if(vx!==dx||vy!==dy){dx=vx;dy=vy;a=b=0;c=Math.max(c,.60);}
          }
        }
      }
      const nx=px+dx,ny=py+dy;
      if(nx<-.5||nx>=w-.5||ny<-.5||ny>=h-.5)return out;
      const origin=3*(clamp(Math.round(py),0,h-1)*w+clamp(Math.round(px),0,w-1));
      const target=3*(clamp(Math.round(ny),0,h-1)*w+clamp(Math.round(nx),0,w-1));
      const difference=(Math.abs(src[origin]-dst[target])+Math.abs(src[origin+1]-dst[target+1])+Math.abs(src[origin+2]-dst[target+2]))/3;
      const texture=prev.support && !global ? clamp((prev.support[origin/3]/8-2)/9,0,1) : 1;
      out.confidence=c*texture/(1+(difference/44)**2);
      out.dx=dx*sx;out.dy=dy*sy;out.scale=Math.hypot(1+a,b);out.angle=Math.atan2(b,1+a);
      return out;
    }
    return {sample,cameraConfidence:global?.weight || 0};
  }
  globalThis.PlateEmojiFlow=Object.freeze({prepare,solve});
})();
