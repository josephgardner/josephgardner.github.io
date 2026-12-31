import {trackValue} from '../modules/automation.js';
import {PALETTE_PRESETS} from '../modules/palette.js';

// Compile from the current order and saved tracks only. Frame objects are keys,
// never destinations for computed values.
export function compileTimeline(frames,groups) {
  const positions=new Map(frames.map((frame,i)=>[frame,i]));
  const patches=new Map();
  for(const group of groups) {
    const members=[...group.frames].filter(f=>positions.has(f)).sort((a,b)=>positions.get(a)-positions.get(b));
    members.forEach((frame,index)=>{
      const patch={};
      let effect;
      for(const [key,track] of group.tracks) {
        const value=trackValue(track,index,members.length);
        if(key==='sizeSeedRandomizer') {
          // Use a deterministic permutation of the seed range for repeatable playback.
          if(value) patch.sizeSeed=1+((frame.params.sizeSeed??1)+index*37)%100;
        } else if(track.swatch===undefined) patch[key]=value;
        else (patch.swatches??=[]).push([track.swatch,value]);
        effect??=track.shape;
      }
      if(effect) patch.shape??=effect;
      if('sizeDepth' in patch || 'sizeDirection' in patch) patch.size3D??=true;
      if('sizeBorderColor' in patch) patch.sizeBorder??=true;
      if('mix' in patch) patch.balance??=true;
      if('paletteCount' in patch) patch.paletteSource??='image';
      if('paletteSource' in patch || 'balance' in patch || patch.swatches) patch.mode??='palette';
      if('tint' in patch) patch.mode??='tint';
      patches.set(frame,patch);
    });
  }
  return patches;
}

export function resolveFrame(base,patch,imageColors) {
  if(!patch) return base;
  const {cols,rows,delay,paletteCount,paletteSource,swatches,...overrides}=patch;
  const params={...base.params,...overrides};
  const frame={...base,params};
  if(cols!==undefined) frame.cols=Math.min(cols,base.image.width);
  if(rows!==undefined) frame.rows=Math.min(rows,base.image.height);
  if(delay!==undefined) frame.delay=Math.round(delay/10)*10;
  frame.choice=paletteSource??base.choice;
  frame.requestedPaletteSize=paletteCount??base.requestedPaletteSize;
  if(frame.choice==='image' && params.mode==='palette') {
    params.palette=imageColors(base.image,frame.requestedPaletteSize);
  } else if(paletteSource) params.palette=PALETTE_PRESETS[paletteSource];
  if(swatches) {
    const colors=[...params.palette];
    for(const [index,color] of swatches) {
      while(colors.length<=index) colors.push('#ffffff');
      colors[index]=color;
    }
    frame.choice='edited';
    params.palette=frame.editedPalette=colors;
  }
  return frame;
}
