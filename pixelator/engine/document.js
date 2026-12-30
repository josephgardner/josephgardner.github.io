import {makeGrid,colorAt} from './formats.js';
import {rgb} from '../modules/color.js';
export function applyEdits(grid,edits) {
  if(!edits.size) return grid;
  const data=grid.rgb.slice();
  for(const [i,color] of edits) if(Number.isInteger(i)&&i>=0&&i<grid.cols*grid.rows) data.set(rgb(color),i*3);
  return makeGrid(grid.cols,grid.rows,data);
}
export function usedColors(grid) {
  return new Set(Array.from({length:grid.cols*grid.rows},(_,i)=>colorAt(grid,i)));
}
