import { makeGrid } from '../engine/formats.js';
export const rgb = hex => hex.slice(1).match(/../g).map(value => parseInt(value, 16));
export const hex = channels => '#' + channels.map(value => value.toString(16).padStart(2,'0')).join('');
export function parseColor(value) {
  const text = value.trim();
  const h = text.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (h) return '#' + (h[1].length === 3 ? [...h[1]].map(c => c+c).join('') : h[1]).toLowerCase();
  const match = text.match(/^(?:rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)|(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3}))$/i);
  if (!match) return null;
  const channels = (match[1] === undefined ? match.slice(4,7) : match.slice(1,4)).map(Number);
  return channels.every(n => n <= 255) ? hex(channels) : null;
}
export const brightness = ([r,g,b]) => .299*r + .587*g + .114*b;
const distance = (a,b) => a.reduce((sum, value, i) => sum + (value-b[i])**2, 0);
export function paletteColors(colors, palette, balancing, amount) {
  const mix = balancing ? amount/100 : 0;
  if (balancing && mix === 0) return colors;
  const entries = palette.map(rgb);
  const counts = entries.map(() => 0);
  const ranked = colors.map(color => {
    const options = entries.map((entry, index) => ({index, cost: distance(color, entry)})).sort((a,b) => a.cost-b.cost);
    counts[options[0].index]++;
    return options;
  });
  if (!mix) return ranked.map(options => entries[options[0].index]);
  const targets = counts.map(count => count*(1-mix) + colors.length/entries.length*mix);
  const quotas = targets.map(Math.floor);
  const remainder = colors.length - quotas.reduce((a,b) => a+b,0);
  targets.map((target,i) => ({i, fraction:target-quotas[i]}))
    .sort((a,b) => b.fraction-a.fraction).slice(0,remainder).forEach(({i}) => quotas[i]++);
  const assignments = ranked.map(options => options[0].index);
  const deficits = quotas.map((quota, index) => quota - counts[index]);
  // In the desktop algorithm, only initially overfull colors can donate cells.
  // Sort candidates for each recipient once, then select the cheapest legal move.
  const candidates = deficits.map((deficit, target) => {
    if (deficit <= 0) return [];
    return ranked.flatMap((options, cell) => {
      const original = options[0];
      if (deficits[original.index] >= 0) return [];
      const cost = options.find(option => option.index === target).cost - original.cost;
      return [{ cell, cost, donor: original.index, target }];
    }).sort((a, b) => a.cost - b.cost || a.cell - b.cell);
  });
  const offsets = candidates.map(() => 0);
  while (true) {
    let best;
    candidates.forEach((options, target) => {
      if (deficits[target] <= 0) return;
      while (offsets[target] < options.length) {
        const candidate = options[offsets[target]];
        if (deficits[candidate.donor] < 0 && assignments[candidate.cell] === candidate.donor) break;
        offsets[target]++;
      }
      const next = options[offsets[target]];
      if (next && (!best || next.cost < best.cost ||
          (next.cost === best.cost && next.cell < best.cell))) best = next;
    });
    if (!best) break;
    assignments[best.cell] = best.target;
    deficits[best.target]--;
    deficits[best.donor]++;
  }
  return assignments.map(index => entries[index]);
}


/** @param {import('../engine/formats.js').CellGrid} grid */
export function applyColor(grid, {mode, palette, balance, mix, tint, mono, invert}) {
  const samples = Array.from({length:grid.cols*grid.rows}, (_,i) => Array.from(grid.rgb.subarray(i*3,i*3+3)));
  const colors = mode === 'palette' ? paletteColors(samples,palette,balance,mix) : samples;
  const tintRGB = rgb(tint);
  const output = new Uint8Array(grid.rgb.length);
  colors.forEach((color,i) => {
    if (mode === 'tint') color = tintRGB.map(value => Math.round(value * brightness(color)/255));
    if (mono) color = color.map(() => Math.round(brightness(color)));
    if (invert) color = color.map(value => 255-value);
    output.set(color,i*3);
  });
  return makeGrid(grid.cols,grid.rows,output);
}
