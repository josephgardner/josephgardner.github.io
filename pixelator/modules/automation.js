import {rgb,hex} from './color.js';

// Index is relative to the checked frames, regardless of gaps in the timeline.
export function trackValue({type,start,end,step,min,max,colors,motion},index,count) {
  const t=count===1?0:index/(count-1);
  if(type==='number') {
    let value=start+index*step;
    if(motion==='ramp') value=start+(end-start)*t;
    if(motion==='pulse') value=start+(end-start)*(1-Math.abs(2*t-1));
    if(motion==='random') {
      const low=Math.round(Math.min(start,end));
      const high=Math.round(Math.max(start,end));
      const fraction=((Math.imul(index+1,0x9e3779b9)>>>0)/0x100000000);
      value=low+Math.floor(fraction*(high-low+1));
    }
    return Math.max(min,Math.min(max,Math.round(value)));
  }
  if(type==='color') {
    const stops=colors??[start,end];
    const position=t*(stops.length-1);
    const fromIndex=Math.floor(position);
    const to=rgb(stops[Math.min(fromIndex+1,stops.length-1)]);
    return hex(rgb(stops[fromIndex]).map((v,i)=>Math.round(v+(to[i]-v)*(position-fromIndex))));
  }
  const value=t<.5?start:end;
  if(type==='seed-randomizer') return value==='on';
  return type==='checkbox'?value==='on':value;
}
