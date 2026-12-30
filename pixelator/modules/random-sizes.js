import {hex} from './color.js';

export function randomSizes({cols, rows, rgb}, {sizeVariation = 70, sizeSeed = 1} = {}) {
  // Restart the same sequence for every frame and export.
  let state = Math.imul(sizeSeed, 0x9e3779b9);
  function random() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  }

  const shapes = [];
  for (let i = 0; i < cols * rows; i++) {
    const growth = Math.round(random() * sizeVariation * 5) / 1000;
    const x = i % cols, y = Math.floor(i / cols);
    const left = Math.max(0, x - growth), top = Math.max(0, y - growth);
    const right = Math.min(cols, x + 1 + growth), bottom = Math.min(rows, y + 1 + growth);
    shapes.push({
      color:hex([...rgb.subarray(i * 3, i * 3 + 3)]),
      d:`M${left} ${top}H${right}V${bottom}H${left}Z`
    });
  }

  // Shuffle paint order so overlaps don't always favor the bottom right.
  for (let i = shapes.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shapes[i], shapes[j]] = [shapes[j], shapes[i]];
  }
  return {cols, rows, shapes};
}
