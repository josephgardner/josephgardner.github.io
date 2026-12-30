// Each subpixel phase repeats across the grid. Index the exact floating-point
// offsets (including edge rounding) so equal-weight ties keep their old order.
function axis(length, scale, radius, offsets) {
  const spans = [];
  for (let x=0; x<length*scale; x++) {
    const g=(x+.5)/scale-.5, center=Math.round(g);
    const start=Math.max(0,center-radius), end=Math.min(length-1,center+radius);
    const indices=[];
    for(let i=start;i<=end;i++) {
      const square=(g-i)**2;
      if(!offsets.has(square)) offsets.set(square,offsets.size);
      indices.push(offsets.get(square));
    }
    spans.push({start,indices});
  }
  return spans;
}

export function liquid({cols,rows,rgb},{flow=50,blend=25}={}) {
  const scale=Math.max(2,Math.min(12,Math.floor(640/Math.max(cols,rows))));
  const width=cols*scale,height=rows*scale,data=new Uint8ClampedArray(width*height*4);
  const sigma=.32+flow/100*1.15, radius=flow===0?0:Math.ceil(sigma*2.5);
  const offsets=new Map();
  const xs=axis(cols,scale,radius,offsets), ys=axis(rows,scale,radius,offsets);
  const squares=[...offsets.keys()];
  const kernels=squares.map(y=>Float64Array.from(squares,x=>Math.exp(-(x+y)/(2*sigma*sigma))));
  const power=1+Math.pow(1-blend/100,3)*15;
  // Intern colors once, then reuse dense accumulators for each neighborhood.
  const colors=new Map(), ids=new Uint32Array(cols*rows);
  for(let i=0;i<ids.length;i++){
    const k=i*3,c=(rgb[k]<<16)|(rgb[k+1]<<8)|rgb[k+2];
    if(!colors.has(c)) colors.set(c,colors.size);
    ids[i]=colors.get(c);
  }
  const palette=[...colors.keys()], weights=new Float64Array(colors.size);
  const touched=new Uint32Array((2*radius+1)**2);
  let p=0;
  for(const y of ys) for(const x of xs) {
    let count=0;
    for(let j=0;j<y.indices.length;j++) {
      const kernel=kernels[y.indices[j]];
      let k=(y.start+j)*cols+x.start;
      for(let i=0;i<x.indices.length;i++) {
        const id=ids[k++];
        if(!weights[id]) touched[count++]=id;
        weights[id]+=kernel[x.indices[i]];
      }
    }
    let best=0,max=-1;
    for(let i=0;i<count;i++) {
      const id=touched[i],w=weights[id];
      if(w>max){best=palette[id];max=w;}
      if(!blend) weights[id]=0;
    }
    if(!blend) {
      data[p++]=best>>16;data[p++]=(best>>8)&255;data[p++]=best&255;
    } else {
      let r=0,g=0,b=0,total=0;
      for(let i=0;i<count;i++) {
        const id=touched[i],c=palette[id],v=(weights[id]/max)**power;
        weights[id]=0;total+=v;
        r+=(c>>16)*v;g+=((c>>8)&255)*v;b+=(c&255)*v;
      }
      data[p++]=r/total;data[p++]=g/total;data[p++]=b/total;
    }
    data[p++]=255;
  }
  return {width,height,data};
}
