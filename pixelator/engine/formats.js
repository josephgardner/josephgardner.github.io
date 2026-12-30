/**
 * @typedef {{cols:number,rows:number,rgb:Uint8Array}} CellGrid
 * Row-major RGB8, packed, immutable by convention; one triplet per cell.
 * @typedef {{width:number,height:number}} RasterSource
 * Browser adapter accepts an image/canvas with these dimensions.
 * @typedef {{color:string,loops:number[][][]}} Region
 * @typedef {{cols:number,rows:number,regions:Region[],degree:Uint8Array}} RegionMap
 * @typedef {{color:string,d:string}} VectorShape
 * @typedef {{cols:number,rows:number,shapes:VectorShape[],stroke?:{color:string,width:number}}} VectorScene
 * Paths are in grid units, closed, with even-odd fill.
 */
export function makeGrid(cols,rows,rgb) {
  if(!Number.isInteger(cols)||!Number.isInteger(rows)||cols<1||rows<1||
     !(rgb instanceof Uint8Array)||rgb.length!==cols*rows*3) throw new TypeError('Invalid RGB cell grid');
  return {cols,rows,rgb};
}
export function colorAt(grid,i) {
  const p=i*3;
  return '#' + Array.from(grid.rgb.subarray(p,p+3),v=>v.toString(16).padStart(2,'0')).join('');
}

/** @typedef {{width:number,height:number,data:Uint8ClampedArray}} RasterImage */
