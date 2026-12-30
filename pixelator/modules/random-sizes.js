import {hex} from './color.js';

function generator(seed) {
  let state = Math.imul(seed, 0x9e3779b9);
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

function offset(direction, x, y, cols, rows, distance, rotation) {
  if (direction === 'radial') {
    return [distance * (2*x + 1 - cols) / cols, distance * (2*y + 1 - rows) / rows];
  }
  const angle = direction === 'random' ? rotation * 2 * Math.PI : -3 * Math.PI / 4;
  return [distance * Math.cos(angle), distance * Math.sin(angle)];
}

const round = n => Math.round(n * 1000) / 1000;

export function randomSizes({cols, rows, rgb}, {
  sizeVariation = 70, sizeSeed = 1, size3D = false, sizeDirection = 'radial',
  sizeDepth = 50, sizeBorder = false, sizeBorderColor = '#241925'
} = {}) {
  // Separate streams keep sizes stable when the direction changes.
  const random = generator(sizeSeed), angle = generator(sizeSeed + 101);
  const cells = Array.from({length:cols * rows}, (_,i) => ({
    i, rotation:angle(), growth:Math.round(random() * sizeVariation * 5) / 1000
  }));
  if (size3D) {
    // Paint taller blocks last so their tops hide the sides of shorter ones.
    cells.sort((a,b)=>a.growth-b.growth);
  } else {
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
  }

  const shapes = [];
  for (const {i,growth,rotation} of cells) {
    const x = i % cols, y = Math.floor(i / cols);
    const channels = [...rgb.subarray(i * 3, i * 3 + 3)];
    const [dx,dy] = size3D ? offset(sizeDirection,x,y,cols,rows,growth * sizeDepth / 15,rotation) : [0,0];
    const left = round(x + dx - growth), top = round(y + dy - growth);
    const right = round(x + 1 + dx + growth), bottom = round(y + 1 + dy + growth);
    // Only the trailing edges expose a side. The viewport clips projected faces.
    const side = (light,d) => shapes.push({color:hex(channels.map(c=>Math.round(c*light))),d});
    if (left > x) side(.78,`M${x} ${y}L${left} ${top}V${bottom}L${x} ${y+1}Z`);
    if (right < x+1) side(.54,`M${x+1} ${y}L${right} ${top}V${bottom}L${x+1} ${y+1}Z`);
    if (top > y) side(.88,`M${x} ${y}L${left} ${top}H${right}L${x+1} ${y}Z`);
    if (bottom < y+1) side(.42,`M${x} ${y+1}L${left} ${bottom}H${right}L${x+1} ${y+1}Z`);
    const l = size3D ? left : Math.max(0,left), t = size3D ? top : Math.max(0,top);
    const r = size3D ? right : Math.min(cols,right), b = size3D ? bottom : Math.min(rows,bottom);
    shapes.push({color:hex(channels),d:`M${l} ${t}H${r}V${b}H${l}Z`});
  }
  const scene = {cols,rows,shapes};
  if (sizeBorder) scene.stroke = {color:sizeBorderColor,width:0.055};
  return scene;
}
