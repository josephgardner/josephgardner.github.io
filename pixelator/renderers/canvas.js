import { makeGrid } from '../engine/formats.js';
import { hex } from '../modules/color.js';

export function sampleImage(source, cols, rows) {
  const small = document.createElement('canvas');
  small.width = cols; small.height = rows;
  const c = small.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.fillStyle = '#ffffff';
  c.fillRect(0,0,cols,rows);
  c.drawImage(source,0,0,cols,rows);
  const {data} = c.getImageData(0,0,cols,rows);
  const rgb = new Uint8Array(cols*rows*3);
  for (let i=0;i<cols*rows;i++) rgb.set(data.subarray(i*4,i*4+3),i*3);
  return makeGrid(cols,rows,rgb);
}

export function samplePalettePixels(source) {
  const scale = Math.min(1, 96 / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

export function cellRect(index, cols, rows, width, height) {
  const x=index%cols, y=Math.floor(index/cols);
  const left=Math.floor(x*width/cols), top=Math.floor(y*height/rows);
  return [left,top,Math.floor((x+1)*width/cols)-left,Math.floor((y+1)*height/rows)-top];
}

export function drawPixels(canvas, grid) {
  const c=canvas.getContext('2d');
  for(let i=0;i<grid.cols*grid.rows;i++) {
    c.fillStyle=hex(Array.from(grid.rgb.subarray(i*3,i*3+3)));
    c.fillRect(...cellRect(i,grid.cols,grid.rows,canvas.width,canvas.height));
  }
}
export function drawScene(canvas, scene, grid) {
  // The opaque pixel base prevents transparent antialias seams between shared paths.
  drawPixels(canvas,grid);
  const c=canvas.getContext('2d');
  c.save(); c.scale(canvas.width/scene.cols,canvas.height/scene.rows);
  if(scene.stroke) {
    c.strokeStyle=scene.stroke.color;
    c.lineWidth=scene.stroke.width;
    c.lineJoin='round';
  }
  for(const shape of scene.shapes) {
    c.fillStyle=shape.color;
    const path=new Path2D(shape.d);
    c.fill(path,'evenodd');
    if(scene.stroke) c.stroke(path);
  }
  c.restore();
}

export function drawRaster(canvas,raster) {
  const buffer=document.createElement('canvas');
  buffer.width=raster.width;buffer.height=raster.height;
  buffer.getContext('2d').putImageData(new ImageData(raster.data,raster.width,raster.height),0,0);
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=true;
  ctx.drawImage(buffer,0,0,canvas.width,canvas.height);
}
export function drawOutput(canvas,output) {
  if(output.raster) drawRaster(canvas,output.raster);
  else if(output.scene) drawScene(canvas,output.scene,output.grid);
  else drawPixels(canvas,output.grid);
}
