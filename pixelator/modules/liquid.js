// Continuous color field: Gaussian-weighted neighboring cells, with adjustable
// soft winner selection. Bounded working resolution independent of source size.
export function liquid(grid,{flow=50,blend=25}={}) {
  const {cols,rows,rgb}=grid;
  const scale=Math.max(2,Math.min(12,Math.floor(640/Math.max(cols,rows))));
  const width=cols*scale,height=rows*scale,data=new Uint8ClampedArray(width*height*4);
  const sigma=.32+flow/100*1.15, radius=Math.ceil(sigma*2.5);
  const power=1+Math.pow(1-blend/100,3)*15;
  const weights=new Map();
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const gx=(x+.5)/scale-.5,gy=(y+.5)/scale-.5;
    const cx=Math.round(gx),cy=Math.round(gy);
    weights.clear();
    if(flow===0){
      const i=(Math.floor(y/scale)*cols+Math.floor(x/scale))*3;
      data.set([rgb[i],rgb[i+1],rgb[i+2],255],(y*width+x)*4);continue;
    }
    for(let j=Math.max(0,cy-radius);j<=Math.min(rows-1,cy+radius);j++)
      for(let i=Math.max(0,cx-radius);i<=Math.min(cols-1,cx+radius);i++){
        const k=(j*cols+i)*3,c=(rgb[k]<<16)|(rgb[k+1]<<8)|rgb[k+2];
        const w=Math.exp(-((gx-i)**2+(gy-j)**2)/(2*sigma*sigma));
        weights.set(c,(weights.get(c)||0)+w);
      }
    let best=0,max=-1;
    for(const [c,w] of weights) if(w>max){best=c;max=w;}
    let r=0,g=0,b=0,total=0;
    if(blend===0){r=best>>16;g=(best>>8)&255;b=best&255;total=1;}
    else for(const [c,w] of weights){
      const v=(w/max)**power;total+=v;
      r+=(c>>16)*v;g+=((c>>8)&255)*v;b+=(c&255)*v;
    }
    const p=(y*width+x)*4;data[p]=r/total;data[p+1]=g/total;data[p+2]=b/total;data[p+3]=255;
  }
  return {width,height,data};
}
