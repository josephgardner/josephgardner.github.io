import {rgb,hex} from './color.js';

// Index is relative to the checked frames, regardless of gaps in the timeline.
export function trackValue({type,start,end,step,min,max},index,count) {
  const t=count===1?0:index/(count-1);
  if(type==='number') return Math.max(min,Math.min(max,Math.round(start+index*step)));
  if(type==='color') {
    const to=rgb(end);
    return hex(rgb(start).map((v,i)=>Math.round(v+(to[i]-v)*t)));
  }
  const value=t<.5?start:end;
  return type==='checkbox'?value==='on':value;
}
