export function checkCapacity(width,height,count) {
  if (count>2000 || width*height*count>64000000) {
    throw new RangeError('GIF exceeds 64 million total pixels or 2,000 frames.');
  }
}

// Fit every still on the same canvas without stretching or cropping it.
export async function importStills(files, existing) {
  const frames=[];
  let {width,height}=existing?.frames[0].image ?? {};
  for (const file of files) {
    const bitmap=await createImageBitmap(file);
    try {
      if (!width) {
        const scale=Math.min(1,4096/Math.max(bitmap.width,bitmap.height),
          Math.sqrt(64000000/(files.length*bitmap.width*bitmap.height)));
        width=Math.max(1,Math.floor(bitmap.width*scale));
        height=Math.max(1,Math.floor(bitmap.height*scale));
      }
      checkCapacity(width,height,(existing?.frames.length??0)+files.length);
      const image=document.createElement('canvas');
      image.width=width;
      image.height=height;
      const scale=Math.min(width/bitmap.width,height/bitmap.height);
      const w=bitmap.width*scale,h=bitmap.height*scale;
      image.getContext('2d').drawImage(bitmap,(width-w)/2,(height-h)/2,w,h);
      frames.push({image,delay:100,edits:new Map(),history:[]});
    } finally { bitmap.close(); }
  }
  return frames;
}
