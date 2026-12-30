import { hex } from './modules/color.js';
import { preciseColor } from './ui/color-input.js';
import { sampleImage, cellRect as rectForCell, drawPixels, drawOutput } from './renderers/canvas.js';
import { createEngine } from './engine/pipeline.js';
import { readParameters, mountShapeControls, resetParameters } from './ui/controls.js';
import { toSVG } from './renderers/svg.js';
const $ = id => document.getElementById(id);
const original = $('original');
const result = $('result');
const grid = $('grid');
const effectHint = $('effectHint');
const effectPalette = $('effectPalette');
const ctx = result.getContext('2d');
const edits = new Map();
const history = [];
let source, filename, view = 'compare', sampleKey;
let palette = ['#201b3c', '#514371', '#ac647e', '#ee956c', '#ffdc98'];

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
const size = id => Math.max(1, Math.min(160, Math.floor(Number($(id).value) || 1), id === 'cols' ? (source?.width ?? 160) : (source?.height ?? 160)));

const engine = createEngine(sampleImage);
let editRevision = 0;
let currentOutput;
function cellRect(index,cols,rows) {
  return rectForCell(index,cols,rows,result.width,result.height);
}

function hasFewMatchingNeighbors({cols, rows, rgb}) {
  const neighborPairs = rows * (cols - 1) + cols * (rows - 1);
  if (!neighborPairs) return false;
  const matches = (a, b) => rgb[a] === rgb[b] && rgb[a + 1] === rgb[b + 1] && rgb[a + 2] === rgb[b + 2];
  let matchingPairs = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const offset = (y * cols + x) * 3;
      if (x > 0 && matches(offset, offset - 3)) matchingPairs++;
      if (y > 0 && matches(offset, offset - cols * 3)) matchingPairs++;
    }
  }
  return matchingPairs / neighborPairs < 0.1;
}

function render() {
  if (!source) return;
  const cols=size('cols'), rows=size('rows');
  const key=`${cols}×${rows}`;
  if (sampleKey!==key) {
    sampleKey=key; edits.clear(); history.length=0; editRevision++;
    drawGrid(cols,rows);
  }
  const params=readParameters();
  currentOutput=engine.run({source,cols,rows,params:{...params,palette},edits,editRevision});
  let hint = '';
  if ((params.shape === 'smooth' || params.shape === 'liquid') && hasFewMatchingNeighbors(currentOutput.grid)) {
    hint = params.mode === 'palette'
      ? 'Few neighboring cells share a color. Try fewer palette colors.'
      : 'Few neighboring cells share a color.';
  }
  if (effectHint.textContent !== hint) effectHint.textContent = hint;
  effectPalette.hidden = !hint || params.mode === 'palette';
  drawOutput(result,currentOutput);
  usedColors=currentOutput.usedColors;
  updateUsedColors();
  $('dimensions').textContent=`${key} cells · ${source.width} × ${source.height} px`;
  $('undo').disabled=history.length===0;
  $('svgDownload').hidden=!currentOutput.scene;
}

function drawGrid(cols, rows) {
  const c = grid.getContext('2d');
  c.clearRect(0,0,grid.width,grid.height);
  c.fillStyle = '#ffffff45';
  const thickness = Math.max(1,grid.width/1200);
  for (let x=1; x<cols; x++) c.fillRect(Math.floor(x*grid.width/cols),0,thickness,grid.height);
  for (let y=1; y<rows; y++) c.fillRect(0,Math.floor(y*grid.height/rows),grid.width,thickness);
}

function load(image, name, initialView = 'compare') {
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
  engine.clear();
  $('cols').value = Math.min(48,image.width);
  $('rows').value = Math.max(1,Math.min(160,image.height,Math.round(Number($('cols').value)*image.height/image.width)));
  press('paint',false);
  setView(initialView);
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
effectPalette.onclick = () => {
  const mode = $('mode');
  mode.value = 'palette';
  settings();
  mode.focus();
};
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
  editRevision++;
  if (readParameters().shape !== 'pixels') { render(); return; }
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
  render();
  $('undo').disabled = history.length === 0;
};
$('undo').onclick = () => {
  editRevision++;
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
  render();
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
$('svgDownload').onclick = () => {
  render();
  if (!currentOutput?.scene) return;
  const url=URL.createObjectURL(new Blob([toSVG(currentOutput.scene,result.width,result.height)],{type:'image/svg+xml'}));
  const link=document.createElement('a'); link.href=url; link.download=filename.replace(/\.[^.]+$/,'')+'-smooth.svg'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('reset').onclick = () => {
  if (!source) return;
  press('paint',false);
  for (const id of ['showGrid','usedOnly']) $(id).checked = false;
  resetParameters();
  $('brush').value = '#fbc383';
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
async function loadSample(initialView = 'compare') {
  const sequence = ++importSequence;
  announce('');
  try {
    await landscape.decode();
    if (sequence === importSequence) load(landscape, 'Yuanyang at sunset', initialView);
  } catch {
    if (sequence === importSequence) announce('Could not load the sample photo.');
  }
}
$('demo').onclick = () => loadSample();
$('settingsToggle').onclick = () => {
  const toggle = $('settingsToggle');
  const expanded = toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', !expanded);
  toggle.querySelector('span').textContent = expanded ? '+' : '−';
};
mountShapeControls($('shapeControls'),render);
paletteUI();
const demo = new URLSearchParams(location.search).get('demo');
const showEffectDemo = demo === 'blobs' || demo === 'smooth';
if (showEffectDemo) {
  $('mode').value = 'palette';
  settings();
  $('shape').value = demo === 'smooth' ? 'smooth' : 'liquid';
  $('shape').dispatchEvent(new Event('change'));
}
loadSample(showEffectDemo ? 'pixelated' : 'compare');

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
