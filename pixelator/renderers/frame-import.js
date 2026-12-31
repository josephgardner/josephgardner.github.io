const MAX_GIF_PIXELS=64000000;
const MAX_GIF_SIDE=4096;

export function checkFrameCount(count) {
  if(count>2000) throw new RangeError('GIF exceeds the 2,000-frame limit.');
}

export function checkCapacity(width,height,count) {
  checkFrameCount(count);
  if(Math.max(width,height)>MAX_GIF_SIDE) {
    throw new RangeError('GIF exceeds 4,096 pixels per side.');
  }
  if(width*height*count>MAX_GIF_PIXELS) {
    throw new RangeError('GIF exceeds 64 million total pixels. Try smaller images or fewer frames.');
  }
}

export function gifDimensions(width,height,count) {
  const scale=Math.min(1,MAX_GIF_SIDE/Math.max(width,height),Math.sqrt(MAX_GIF_PIXELS/(width*height*count)));
  return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))};
}

// Fit every still on the same canvas without stretching or cropping it.
export async function importStills(files, existing) {
  const frames=[];
  let {width,height}=existing?.frames[0].image ?? {};
  for (const file of files) {
    const bitmap=await createImageBitmap(file);
    try {
      if (!width) {
        ({width,height}=gifDimensions(bitmap.width,bitmap.height,files.length));
      }
      checkCapacity(width,height,(existing?.frames.length??0)+files.length);
      const image=document.createElement('canvas');
      image.width=width;
      image.height=height;
      const scale=Math.min(width/bitmap.width,height/bitmap.height);
      const w=bitmap.width*scale,h=bitmap.height*scale;
      image.getContext('2d').drawImage(bitmap,(width-w)/2,(height-h)/2,w,h);
      frames.push({image,delay:100,edits:new Map()});
    } finally { bitmap.close(); }
  }
  return frames;
}
