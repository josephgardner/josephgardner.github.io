const $ = id => document.getElementById(id);
const original = $('original');
const result = $('result');
const grid = $('grid');
const ctx = result.getContext('2d');
const edits = new Map();
const history = [];
let source, filename, view = 'compare', samples, sampleKey;
let palette = ['#201b3c', '#514371', '#ac647e', '#ee956c', '#ffdc98'];

const rgb = hex => hex.slice(1).match(/../g).map(value => parseInt(value, 16));
const hex = channels => '#' + channels.map(value => value.toString(16).padStart(2,'0')).join('');
function parseColor(value) {
  const text = value.trim();
  const h = text.match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (h) return '#' + (h[1].length === 3 ? [...h[1]].map(c => c+c).join('') : h[1]).toLowerCase();
  const match = text.match(/^(?:rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)|(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3}))$/i);
  if (!match) return null;
  const channels = (match[1] === undefined ? match.slice(4,7) : match.slice(1,4)).map(Number);
  return channels.every(n => n <= 255) ? hex(channels) : null;
}
function preciseColor(input, onChange) {
  const field = document.createElement('input');
  field.type = 'text';
  field.className = 'color-value';
  field.value = input.value;
  field.placeholder = '#RRGGBB or R,G,B';
  field.setAttribute('aria-label', (input.getAttribute('aria-label') || 'Base color') + ' HEX or RGB');
  field.autocomplete = 'off';
  field.autocapitalize = 'off';
  field.spellcheck = false;
  input.after(field);
  const sync = () => { field.value = input.value; field.removeAttribute('aria-invalid'); };
  input.addEventListener('input', () => { sync(); onChange(); });
  field.addEventListener('input', () => {
    const value = parseColor(field.value);
    field.setAttribute('aria-invalid', String(!value));
    if (value) { input.value = value; onChange(); }
  });
  field.addEventListener('blur', () => { if (parseColor(field.value)) sync(); });
  field.addEventListener('keydown', e => { if (e.key === 'Enter') field.blur(); });
  return sync;
}
let usedColors = new Set();
function updateUsedColors() {
  const filter = $('usedOnly').checked;
  let hidden = 0;
  $('palette').querySelectorAll('.color-editor').forEach((item,i) => {
    const focused = item.contains(document.activeElement);
    item.hidden = filter && !focused && !usedColors.has(palette[i]);
    if (item.hidden) hidden++;
  });
  $('paletteSummary').hidden = !filter;
  $('paletteSummary').textContent = hidden + ' unused colors hidden. Turn off this setting to edit all colors.';
}
const brightness = ([r,g,b]) => .299*r + .587*g + .114*b;
const distance = (a,b) => a.reduce((sum, value, i) => sum + (value-b[i])**2, 0);
const size = id => Math.max(1, Math.min(160, Math.floor(Number($(id).value) || 1), id === 'cols' ? (source?.width ?? 160) : (source?.height ?? 160)));

function sample(cols, rows) {
  // Downsample before reading pixels so large uploads have bounded preview work.
  const small = document.createElement('canvas');
  small.width = cols;
  small.height = rows;
  const c = small.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.fillStyle = '#ffffff';
  c.fillRect(0,0,cols,rows);
  c.drawImage(source,0,0,cols,rows);
  const {data} = c.getImageData(0,0,cols,rows);
  return Array.from({length:cols*rows}, (_, i) => Array.from(data.subarray(i*4,i*4+3)));
}

function paletteColors(colors) {
  const balancing = $('balance').checked;
  const mix = balancing ? Number($('mix').value)/100 : 0;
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

function cellRect(index, cols, rows) {
  const x = index % cols, y = Math.floor(index / cols);
  const left = Math.floor(x * result.width / cols), top = Math.floor(y * result.height / rows);
  return [left, top, Math.floor((x+1)*result.width/cols)-left, Math.floor((y+1)*result.height/rows)-top];
}

function render() {
  if (!source) return;
  const cols = size('cols'), rows = size('rows');
  const key = `${cols}×${rows}`;
  if (sampleKey !== key) {
    samples = sample(cols,rows);
    sampleKey = key;
    edits.clear();
    history.length = 0;
    drawGrid(cols, rows);
  }
  const mode = $('mode').value;
  const tint = rgb($('tint').value);
  const colors = mode === 'palette' ? paletteColors(samples) : samples;
  usedColors = new Set();
  colors.forEach((color,i) => {
    if (mode === 'tint') color = tint.map(value => Math.round(value * brightness(color)/255));
    if (active('mono')) color = color.map(() => Math.round(brightness(color)));
    if (active('invert')) color = color.map(value => 255-value);
    ctx.fillStyle = edits.get(i) ?? hex(color);
    usedColors.add(edits.get(i) ?? hex(color));
    ctx.fillRect(...cellRect(i, cols, rows));
  });
  updateUsedColors();
  $('dimensions').textContent = `${key} cells · ${source.width} × ${source.height} px`;
  $('undo').disabled = history.length === 0;
}

function drawGrid(cols, rows) {
  const c = grid.getContext('2d');
  c.clearRect(0,0,grid.width,grid.height);
  c.fillStyle = '#ffffff45';
  const thickness = Math.max(1,grid.width/1200);
  for (let x=1; x<cols; x++) c.fillRect(Math.floor(x*grid.width/cols),0,thickness,grid.height);
  for (let y=1; y<rows; y++) c.fillRect(0,Math.floor(y*grid.height/rows),grid.width,thickness);
}

function load(image, name) {
  source = image;
  filename = name;
  for (const canvas of [original,result,grid]) {
    canvas.width = image.width;
    canvas.height = image.height;
  }
  $('frame').style.setProperty('--image-ratio',image.width / image.height);
  original.getContext('2d').drawImage(image,0,0);
  $('filename').textContent = name;
  sampleKey = undefined;
  $('cols').value = Math.min(48,image.width);
  $('rows').value = Math.max(1,Math.min(160,image.height,Math.round(Number($('cols').value)*image.height/image.width)));
  press('paint',false);
  setView('compare');
  render();
}

const active = id => $(id).getAttribute('aria-pressed') === 'true';
const press = (id,value) => $(id).setAttribute('aria-pressed',value);
function setView(next) {
  view = next;
  if (view !== 'pixelated') press('paint', false);
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed',button.dataset.view===view));
  refreshView();
}
function refreshView() {
  const compare = view === 'compare';
  const clip = compare ? 'inset(0 0 0 var(--split))' : '';
  result.hidden = view === 'original';
  result.style.clipPath = grid.style.clipPath = clip;
  grid.hidden = view === 'original' || !$('showGrid').checked;
  for (const id of ['split','divider']) $(id).hidden = !compare;
  document.querySelector('.before').hidden = !compare;
  document.querySelector('.after').hidden = !compare;
  result.classList.toggle('painting',active('paint'));
}
function split(value) {
  $('split').value = value;
  $('frame').style.setProperty('--split', `${$('split').value}%`);
}
$('split').addEventListener('input', e => split(e.target.value));
$('split').addEventListener('pointerdown', e => {
  const slider = e.currentTarget;
  slider.focus();
  slider.setPointerCapture(e.pointerId);
  moveSplit(e);
  e.preventDefault();
});
function moveSplit(e) {
  const rect = $('frame').getBoundingClientRect();
  split((e.clientX-rect.left)/rect.width*100);
}
$('split').addEventListener('pointermove', e => {
  if (e.currentTarget.hasPointerCapture(e.pointerId)) moveSplit(e);
});
document.querySelectorAll('[data-view]').forEach(button => button.onclick = () => setView(button.dataset.view));

function paletteUI() {
  $('palette').replaceChildren(...palette.map((value,i) => {
    const item = document.createElement('div');
    item.className = 'color-editor';
    const input = document.createElement('input');
    input.type = 'color';
    input.value = value;
    input.setAttribute('aria-label',`Palette color ${i+1}`);

    const remove = document.createElement('button');
    remove.textContent = '×';
    remove.setAttribute('aria-label',`Remove palette color ${i+1}`);
    remove.disabled = palette.length === 1;
    remove.onclick = () => { palette.splice(i,1); paletteUI(); updatePalettePreview(); };
    item.append(input,remove);
    preciseColor(input, () => { palette[i] = input.value; updatePalettePreview(); });
    item.addEventListener('focusout', () => setTimeout(updateUsedColors, 0));
    return item;
  }));
  $('add').disabled = palette.length >= 24;
  updateUsedColors();
}
function settings() {
  $('paletteBox').hidden = $('mode').value !== 'palette';
  $('tintBox').hidden = $('mode').value !== 'tint';
  $('mixLabel').hidden = !$('balance').checked;
  $('mixValue').value = `${$('mix').value}%`;
  refreshView();
  render();
}
const syncTint = preciseColor($('tint'), settings);
const syncBrush = preciseColor($('brush'), () => {});
$('usedOnly').onchange = updateUsedColors;
for (const id of ['mode','balance','mix','showGrid']) $(id).addEventListener('input',settings);
for (const id of ['cols','rows']) {
  $(id).addEventListener('input', () => { if ($(id).valueAsNumber >= 1) render(); });
  $(id).addEventListener('change', () => { $(id).value = size(id); render(); });
}
for (const id of ['mono','invert']) $(id).onclick = () => { press(id,!active(id)); render(); };
function updatePalettePreview() {
  if (view === 'original') setView('pixelated');
  render();
}
$('add').onclick = () => {
  $('usedOnly').checked = false;
  palette.push('#ffffff');
  paletteUI();
  $('palette').querySelector('.color-editor:last-child .color-value').focus();
  updatePalettePreview();
};
$('paint').onclick = () => {
  if (!active('paint')) setView('pixelated');
  press('paint',!active('paint'));
  refreshView();
};
let stroke;
function paint(e) {
  const rect = result.getBoundingClientRect();
  const cols = size('cols'), rows = size('rows');
  const x = Math.floor((e.clientX-rect.left)*cols/rect.width);
  const y = Math.floor((e.clientY-rect.top)*rows/rect.height);
  if (x<0 || x>=cols || y<0 || y>=rows) return;
  const i = y*cols+x;
  const cell = cellRect(i,cols,rows);
  if (e.shiftKey) {
    $('brush').value = hex(Array.from(ctx.getImageData(cell[0],cell[1],1,1).data).slice(0,3));
    syncBrush();
    return;
  }
  if (!stroke.has(i)) stroke.set(i,edits.get(i));
  edits.set(i,$('brush').value);
  ctx.fillStyle = $('brush').value;
  ctx.fillRect(...cell);
}
result.onpointerdown = e => {
  if (!active('paint') || e.button !== 0) return;
  stroke = new Map();
  result.setPointerCapture(e.pointerId);
  paint(e);
};
result.onpointermove = e => { if (stroke && result.hasPointerCapture(e.pointerId)) paint(e); };
result.onlostpointercapture = () => {
  if (stroke?.size) history.push(stroke);
  stroke = undefined;
  if ($('usedOnly').checked) render();
  $('undo').disabled = history.length === 0;
};
$('undo').onclick = () => {
  for (const [index,color] of history.pop()) {
    if (color === undefined) edits.delete(index);
    else edits.set(index,color);
  }
  render();
};

const announce = message => { $('notice').textContent = message; };
let importSequence = 0;
async function importFile(file) {
  if (!file) return;
  const sequence = ++importSequence;
  announce('');
  try {
    const image = await createImageBitmap(file);
    if (sequence !== importSequence) { image.close(); return; }
    const scale = Math.min(1,4096/Math.max(image.width,image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(image.width*scale));
    canvas.height = Math.max(1,Math.round(image.height*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    image.close();
    load(canvas,file.name);
    if (scale < 1) announce('Large image resized to a maximum of 4,096 pixels per side.');
  } catch {
    if (sequence === importSequence) announce('Could not open that image. Try PNG, JPEG, or WebP.');
  }
}
$('open').onclick = () => $('file').click();
$('file').onchange = e => { importFile(e.target.files[0]); e.target.value = ''; };
const drop = $('drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('drag'); };
drop.ondragleave = e => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('drag'); };
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('drag'); importFile(e.dataTransfer.files[0]); };
document.addEventListener('paste', e => {
  const file = Array.from(e.clipboardData?.files ?? []).find(item => item.type.startsWith('image/'));
  if (file) { e.preventDefault(); importFile(file); }
});
$('download').onclick = () => {
  if (!source) return;
  const name = filename.replace(/\.[^.]+$/, '');
  result.toBlob(blob => {
    if (!blob) { announce('Could not export this image.'); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}-pixelated.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  });
};
$('reset').onclick = () => {
  if (!source) return;
  for (const id of ['mono','invert','paint']) press(id,false);
  for (const id of ['showGrid','balance','usedOnly']) $(id).checked = false;
  $('mode').value = 'original';
  $('mix').value = 65;
  $('brush').value = '#fbc383';
  $('tint').value = '#e7a879';
  syncBrush(); syncTint();
  palette = ['#201b3c', '#514371', '#ac647e', '#ee956c', '#ffdc98'];
  paletteUI();
  split(48);
  load(source,filename);
  settings();
  announce('');
};
const landscape = new Image();
landscape.src = './landscape.jpg';
$('demo').onclick = async () => {
  const sequence = ++importSequence;
  announce('');
  try {
    await landscape.decode();
    if (sequence === importSequence) load(landscape, 'Yuanyang at sunset');
  } catch {
    if (sequence === importSequence) announce('Could not load the sample photo.');
  }
};
$('settingsToggle').onclick = () => {
  const toggle = $('settingsToggle');
  const expanded = toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', !expanded);
  toggle.querySelector('span').textContent = expanded ? '+' : '−';
};
paletteUI();
$('demo').click();

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  press('theme', theme === 'dark');
  $('theme').textContent = theme === 'dark' ? '☾' : '☀';
}
try {
  setTheme(localStorage.getItem('pixelator-theme') === 'light' ? 'light' : 'dark');
} catch {
  setTheme('dark');
}
$('theme').onclick = () => {
  const theme = active('theme') ? 'light' : 'dark';
  setTheme(theme);
  try { localStorage.setItem('pixelator-theme', theme); } catch {}
};
