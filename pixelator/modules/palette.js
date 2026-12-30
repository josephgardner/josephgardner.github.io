import { hex } from './color.js';

export const MAX_PALETTE_COLORS = 24;
export const PALETTE_PRESETS = {
  sunset: ['#201b3c', '#514371', '#ac647e', '#ee956c', '#ffdc98'],
  earth: ['#282824', '#4e5735', '#8c593d', '#b1945a', '#ebddbe'],
  ice: ['#101b37', '#304766', '#587e9d', '#9bd4e0', '#edf6f2'],
  retro: ['#143738', '#366f6b', '#b9503c', '#dda936', '#f2e5c5'],
};

function colorGroup(colors) {
  const totals = [0, 0, 0];
  const squares = [0, 0, 0];
  let weight = 0;
  for (const color of colors) {
    weight += color.weight;
    for (let channel = 0; channel < 3; channel++) {
      const value = color.rgb[channel];
      totals[channel] += value * color.weight;
      squares[channel] += value * value * color.weight;
    }
  }
  const center = totals.map(total => total / weight);
  const spread = squares.map((square, axis) => square - totals[axis] * center[axis]);
  const priority = Math.max(...spread);
  return { colors, weight, center, priority, axis: spread.indexOf(priority) };
}

function splitGroup(group) {
  const { colors, axis, weight, center } = group;
  colors.sort((a, b) => a.rgb[axis] - b.rgb[axis] || a.key - b.key);
  const total = center[axis] * weight;
  let cut = 1;
  let bestScore = -1;
  let leftWeight = 0;
  let leftTotal = 0;
  for (let i = 0; i < colors.length - 1; i++) {
    const color = colors[i];
    const value = color.rgb[axis];
    leftWeight += color.weight;
    leftTotal += value * color.weight;
    if (value === colors[i + 1].rgb[axis]) continue;
    const rightWeight = weight - leftWeight;
    const difference = leftTotal / leftWeight - (total - leftTotal) / rightWeight;
    const score = leftWeight * rightWeight * difference ** 2;
    if (score > bestScore) {
      cut = i + 1;
      bestScore = score;
    }
  }
  return [colorGroup(colors.slice(0, cut)), colorGroup(colors.slice(cut))];
}

function representative({ colors, center }) {
  let closest = colors[0];
  let bestDistance = Infinity;
  for (const color of colors) {
    const distance = (color.rgb[0] - center[0]) ** 2 +
      (color.rgb[1] - center[1]) ** 2 + (color.rgb[2] - center[2]) ** 2;
    if (distance < bestDistance || (distance === bestDistance && color.weight > closest.weight)) {
      closest = color;
      bestDistance = distance;
    }
  }
  return hex(closest.rgb);
}

// Split the most varied groups first, then rank the representative colors by coverage.
export function extractPalette(pixels, count = 5) {
  const histogram = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (alpha === 0) continue;
    const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    histogram.set(key, (histogram.get(key) ?? 0) + alpha);
  }
  if (!histogram.size) return [];

  const colors = Array.from(histogram, ([key, weight]) => ({
    key, weight, rgb: [key >> 16, (key >> 8) & 255, key & 255],
  }));
  const groups = [colorGroup(colors)];
  while (groups.length < Math.min(count, colors.length)) {
    let widest = -1;
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].colors.length > 1 && (widest < 0 || groups[i].priority > groups[widest].priority)) {
        widest = i;
      }
    }
    groups.splice(widest, 1, ...splitGroup(groups[widest]));
  }
  return groups.sort((a, b) => b.weight - a.weight).map(representative);
}
