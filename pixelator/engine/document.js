import {makeGrid,colorAt} from './formats.js';
import {rgb} from '../modules/color.js';
export function applyEdits(grid,edits) {
  if(!edits.size) return grid;
  const data=grid.rgb.slice();
  // Store strokes by cell center in image space. If points coincide on a
  // coarser grid the most recent wins, but both survive a later resize.
  for(const [point,color] of edits) {
    let i=point;
    if(typeof point==='string') {
      const [x,y]=point.split(',').map(Number);
      i=Math.floor(y*grid.rows)*grid.cols+Math.floor(x*grid.cols);
    }
    if(Number.isInteger(i)&&i>=0&&i<grid.cols*grid.rows) data.set(rgb(color),i*3);
  }
  return makeGrid(grid.cols,grid.rows,data);
}
export function usedColors(grid) {
  return new Set(Array.from({length:grid.cols*grid.rows},(_,i)=>colorAt(grid,i)));
}
