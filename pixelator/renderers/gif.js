import {checkCapacity,checkFrameCount,gifDimensions} from './frame-import.js';
import { GifReader } from '../modules/vendor/gif-reader.js';
import { GIFEncoder, quantize, applyPalette } from '../modules/vendor/gifenc.js';

export function decodeGif(bytes) {
  const reader = new GifReader(bytes);
  const {width, height} = reader;
  const count = reader.numFrames();
  if (!width || !height || !count) throw Error('Empty GIF');
  checkCapacity(width,height,count);
  const pixels = new ImageData(width, height);
  const frames = [];
  for (let i = 0; i < count; i++) {
    const info = reader.frameInfo(i);
    const {x,y,disposal,delay} = info;
    if (x + info.width > width || y + info.height > height) throw Error('Invalid frame');
    const previous = disposal === 3 ? pixels.data.slice() : null;
    reader.decodeAndBlitFrameRGBA(i, pixels.data);
    const image = document.createElement('canvas');
    image.width = width;
    image.height = height;
    image.getContext('2d').putImageData(pixels, 0, 0);
    frames.push({image, delay: delay * 10, edits: new Map()});
    if (previous) pixels.data.set(previous);
    if (disposal === 2) {
      for (let row = y; row < y + info.height; row++) {
        const start = (row * width + x) * 4;
        pixels.data.fill(0, start, start + info.width * 4);
      }
    }
  }
  return {frames, repeat: reader.loopCount() ?? -1};
}

export async function encodeGif({frames, repeat}, draw) {
  const encoder = GIFEncoder();
  checkFrameCount(frames.length);
  const image=frames[0].image;
  const {width,height}=gifDimensions(image.width,image.height,frames.length);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', {willReadFrequently:true});
  for (const frame of frames) {
    context.clearRect(0,0,width,height);
    draw(canvas,frame);
    const {data} = context.getImageData(0,0,width,height);
    const palette = quantize(data,256);
    encoder.writeFrame(applyPalette(data,palette),width,height,{palette,delay:frame.delay,repeat});
    await new Promise(resolve => setTimeout(resolve,0));
  }
  encoder.finish();
  return new Blob([encoder.bytesView()], {type:'image/gif'});
}
