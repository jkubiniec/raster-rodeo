// Stream compressed chunks into immutable Blob parts. The final moov/mdat
// header patches replace Blob slices, so saving a long iPhone movie needs no
// second, contiguous allocation the size of the entire movie.
import {Muxer,ArrayBufferTarget,StreamTarget} from './vendor/mp4-muxer/mp4-muxer.mjs';

export function movieFile(width,height,frameCount) {
  const video={codec:'avc',width,height};
  if (!Number.isSafeInteger(frameCount) || frameCount<=0) {
    const target=new ArrayBufferTarget();
    const muxer=new Muxer({target,video,fastStart:'in-memory'});
    return {muxer,finish(){muxer.finalize();return new Blob([target.buffer],{type:'video/mp4'});}};
  }
  let parts=[],end=0;
  function write(data,position) {
    const next=position+data.byteLength,blob=new Blob([data]);
    if (position<end) {
      // Finalization rewrites headers at the beginning of the file.
      const updated=[];
      let inserted=false,offset=0;
      for (const part of parts) {
        const last=offset+part.size;
        if (last<=position || offset>=next) {
          if (!inserted && offset>=next) {updated.push(blob);inserted=true;}
          updated.push(part);
        } else {
          if (offset<position) updated.push(part.slice(0,position-offset));
          if (!inserted) {updated.push(blob);inserted=true;}
          if (last>next) updated.push(part.slice(next-offset));
        }
        offset=last;
      }
      parts=updated;
    } else {
      if (position>end) parts.push(new Blob([new Uint8Array(position-end)]));
      parts.push(blob);
    }
    end=Math.max(end,next);
  }
  const target=new StreamTarget({onData:write});
  const muxer=new Muxer({target,video,fastStart:{expectedVideoChunks:frameCount}});
  return {muxer,finish(){muxer.finalize();return new Blob(parts,{type:'video/mp4'});}};
}
