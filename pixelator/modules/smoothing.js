import {colorAt} from '../engine/formats.js';

// Directed boundary edges (interior on right). Trace each color separately; at
// checkerboard junctions turn right first to keep diagonally touching cells distinct.
export function traceRegions(grid) {
  const {cols,rows}=grid, stride=cols+1;
  const degree=new Uint8Array((cols+1)*(rows+1));
  const buckets=new Map(), undirected=new Set();
  const colors=Array.from({length:cols*rows},(_,i)=>colorAt(grid,i));
  function edge(color,a,b,dir) {
    if(!buckets.has(color)) buckets.set(color,[]);
    buckets.get(color).push({a,b,dir});
    const key=a<b?a+':'+b:b+':'+a;
    if(!undirected.has(key)){undirected.add(key);degree[a]++;degree[b]++;}
  }
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++) {
    const i=y*cols+x, color=colors[i], a=y*stride+x;
    if(y===0||colors[i-cols]!==color) edge(color,a,a+1,0);
    if(x===cols-1||colors[i+1]!==color) edge(color,a+1,a+stride+1,1);
    if(y===rows-1||colors[i+cols]!==color) edge(color,a+stride+1,a+stride,2);
    if(x===0||colors[i-1]!==color) edge(color,a+stride,a,3);
  }
  const regions=[];
  for(const [color,edges] of buckets) {
    const outgoing=new Map();
    edges.forEach(e=>{if(!outgoing.has(e.a))outgoing.set(e.a,[]);outgoing.get(e.a).push(e);});
    const visited=new Set(), loops=[];
    for(const start of edges) {
      if(visited.has(start)) continue;
      const loop=[]; let e=start;
      do {
        visited.add(e); loop.push([e.a%stride,Math.floor(e.a/stride)]);
        const candidates=outgoing.get(e.b)||[];
        const next=[1,0,3,2].map(turn=>candidates.find(c=>c.dir===(e.dir+turn)%4)).find(Boolean);
        if(!next|| (visited.has(next)&&next!==start)) throw new Error('Invalid contour');
        e=next;
      } while(e!==start);
      loops.push(loop);
    }
    regions.push({color,loops});
  }
  return {cols,rows,regions,degree};
}
const point=p=>p.map(n=>Number(n.toFixed(5))).join(' ');
const lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
export function smoothRegions(map,{smoothing=65}={}) {
  const {cols,rows,degree}=map, radius=Math.max(0,Math.min(100,smoothing))/200;
  function path(loop) {
    const corners=loop.map((p,i)=>{
      const before=loop[(i+loop.length-1)%loop.length], after=loop[(i+1)%loop.length];
      const [x,y]=p;
      const corner=before[0]!==after[0]&&before[1]!==after[1];
      // Shared boundaries use identical curve endpoints in either direction.
      // Junctions and the outer frame remain fixed to preserve topology.
      const r=corner&&x>0&&x<cols&&y>0&&y<rows&&degree[y*(cols+1)+x]===2?radius:0;
      return {p,a:lerp(p,before,r),b:lerp(p,after,r),r};
    });
    let d='M '+point(corners[0].a);
    corners.forEach(({p,a,b,r},i)=>{
      if(i) d+=' L '+point(a);
      if(r) d+=' Q '+point(p)+' '+point(b);
    });
    return d+' Z';
  }
  return {cols,rows,shapes:map.regions.map(({color,loops})=>({color,d:loops.map(path).join(' ')}))};
}
