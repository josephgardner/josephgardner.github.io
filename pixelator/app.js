import { decodeGif, encodeGif } from './renderers/gif.js';
import { hex } from './modules/color.js';
import { extractPalette, MAX_PALETTE_COLORS, PALETTE_PRESETS } from './modules/palette.js';
import { preciseColor } from './ui/color-input.js';
import { sampleImage, samplePalettePixels, cellRect as rectForCell, drawPixels, drawOutput } from './renderers/canvas.js';
import { createEngine } from './engine/pipeline.js';
import { readParameters, mountShapeControls, resetParameters } from './ui/controls.js';
import { toSVG } from './renderers/svg.js';
const $ = id => document.getElementById(id);
const original = $('original');
const result = $('result');
const grid = $('grid');
const effectHint = $('effectHint');
const effectPalette = $('effectPalette');
const paletteSource = $('paletteSource');
const paletteCount = $('paletteCount');
const editedPaletteOption = $('editedPaletteOption');
const ctx = result.getContext('2d');
let animation, selectedFrame;
const selection = new Set();
let edits = new Map();
let history = [];
let source, filename, view = 'compare', sampleKey;
let palette = PALETTE_PRESETS.sunset;
let palettePixels, editedPalette;
let requestedPaletteSize = paletteCount.valueAsNumber;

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

function render(resetGroup = false) {
  stopPreview();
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
  if (selectedFrame) {
    if (selection.size > 1) applyGroupSettings(cols,rows,params,resetGroup === true);
    Object.assign(selectedFrame, {
      cols, rows, params: {...params,palette}, editedPalette, requestedPaletteSize,
      choice: paletteSource.value
    });
    updateThumbnail(selectedFrame,result);
  }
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

function load(image, name, initialView = 'compare', gif) {
  stopPreview();
  $('playback').hidden = !gif || gif.frames.length < 2;
  selection.clear();
  pendingThumbnails.clear();
  animation = gif;
  selectedFrame = gif?.frames[0];
  edits = selectedFrame?.edits ?? new Map();
  history = selectedFrame?.history ?? [];
  $('animation').hidden = !gif;
  $('frames').replaceChildren();
  $('download').querySelector('.action-detail').textContent = gif ? ' GIF' : ' PNG';
  if (gif) {
    selection.add(selectedFrame);
    mountFrames(gif);
    syncSelection();
  }
  if (source !== image) palettePixels = undefined;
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
  if ($('mode').value === 'palette') selectPalette();
  render();
  if (gif) {
    for (const frame of gif.frames.slice(1)) {
      const {cols,rows,params,choice} = selectedFrame;
      let colors = palette;
      if (choice === 'image' && params.mode === 'palette') {
        colors = extractPalette(samplePalettePixels(frame.image), requestedPaletteSize);
        if (!colors.length) colors = ['#ffffff'];
      }
      Object.assign(frame, {cols,rows,params:{...params,palette:colors},choice,editedPalette,requestedPaletteSize});
    }
  }
}

function updateThumbnail(frame, image) {
  const canvas = frame.thumbnail;
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
}

const preview = $('gifPreview');
const previewEngine = createEngine(sampleImage);
let playbackTimer;
let previewIndex = 0;

function stopPreview() {
  if (preview.hidden) return;
  clearTimeout(playbackTimer);
  playbackTimer = undefined;
  preview.hidden = true;
  preview.width = preview.height = 0;
  previewEngine.clear();
  $('playGif').textContent = '▶ Play GIF';
  $('stopGif').hidden = true;
  $('playPosition').textContent = '';
}

function showPreviewFrame() {
  const {frames} = animation;
  const frame = frames[previewIndex];
  const output = previewEngine.run({...frame, source:frame.image});
  drawOutput(preview,output);
  $('playPosition').textContent = (previewIndex + 1) + ' / ' + frames.length;
  return frame;
}

function playFrame() {
  const start = performance.now();
  const frame = showPreviewFrame();
  const {frames} = animation;
  // Browsers typically display zero and one-centisecond GIF delays for 100 ms.
  const delay = frame.delay < 20 ? 100 : frame.delay;
  playbackTimer = setTimeout(() => {
    previewIndex = (previewIndex + 1) % frames.length;
    playFrame();
  }, Math.max(0,delay - (performance.now() - start)));
}

function pausePreview() {
  clearTimeout(playbackTimer);
  playbackTimer = undefined;
  $('playGif').textContent = '▶ Resume';
}

function openPreview(index) {
  if (!preview.hidden) return;
  previewIndex = index;
  preview.width = result.width;
  preview.height = result.height;
  preview.hidden = false;
  $('stopGif').hidden = false;
}

function stepFrame(direction) {
  const {frames} = animation;
  openPreview(frames.indexOf(selectedFrame));
  pausePreview();
  previewIndex = (previewIndex + direction + frames.length) % frames.length;
  showPreviewFrame();
}

$('prevFrame').onclick = () => stepFrame(-1);
$('nextFrame').onclick = () => stepFrame(1);
$('playGif').onclick = () => {
  if (playbackTimer !== undefined) return pausePreview();
  openPreview(0);
  $('playGif').textContent = 'Ⅱ Pause';
  playFrame();
};
$('stopGif').onclick = stopPreview;
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') return stopPreview();
  if (!animation || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || stroke) return;
  if (event.target.isContentEditable || event.target.matches('select, textarea, input:not([type=checkbox])')) return;
  const {frames} = animation;
  if (frames.length < 2) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    stepFrame(event.key === 'ArrowLeft' ? -1 : 1);
    return;
  }
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  const index = preview.hidden ? frames.indexOf(selectedFrame) : previewIndex;
  const direction = event.key === 'ArrowDown' ? 1 : -1;
  const frame = frames[(index + direction + frames.length) % frames.length];
  if (!event.shiftKey) selection.clear();
  selection.add(frame);
  selectFrame(frame);
  syncSelection();
  frame.button.focus({preventScroll:true});
  frame.button.scrollIntoView({block:'nearest'});
});

const pendingThumbnails = new Set();
const thumbnailEngine = createEngine(sampleImage);
function queueThumbnail(frame) {
  if (!pendingThumbnails.size) requestAnimationFrame(refreshThumbnails);
  pendingThumbnails.add(frame);
}
function refreshThumbnails() {
  const start = performance.now();
  for (const frame of pendingThumbnails) {
    pendingThumbnails.delete(frame);
    thumbnailEngine.clear();
    const output = thumbnailEngine.run({...frame,source:frame.image});
    drawOutput(frame.thumbnail,output);
    if (performance.now() - start > 12) break;
  }
  if (pendingThumbnails.size) requestAnimationFrame(refreshThumbnails);
}

function applyGroupSettings(cols,rows,params,reset) {
  const prev = selectedFrame;
  const changed = Object.entries(params).filter(([key,value]) => reset || prev.params[key] !== value);
  const patch = Object.fromEntries(changed);
  if ('tint' in patch || 'balance' in patch || 'mix' in patch) patch.mode = params.mode;
  if ('flow' in patch || 'smoothing' in patch || 'sizeVariation' in patch || 'sizeSeed' in patch) patch.shape = params.shape;
  const updatePalette = reset || paletteSource.value !== prev.choice ||
    requestedPaletteSize !== prev.requestedPaletteSize || editedPalette !== prev.editedPalette ||
    (params.mode === 'palette' && patch.mode === 'palette');
  const resize = reset || cols !== prev.cols || rows !== prev.rows;
  if (!changed.length && !updatePalette && !resize) return;
  for (const frame of selection) {
    if (frame === prev) continue;
    frame.params = {...frame.params,...patch};
    if (resize) {
      if (reset || cols !== prev.cols) frame.cols = cols;
      if (reset || rows !== prev.rows) frame.rows = rows;
      frame.edits.clear();
      frame.history.length = 0;
    }
    if (updatePalette) {
      frame.params.mode = params.mode;
      frame.choice = paletteSource.value;
      frame.requestedPaletteSize = requestedPaletteSize;
      frame.editedPalette = editedPalette;
      frame.params.palette = palette;
      if (frame.choice === 'image') {
        const colors = extractPalette(samplePalettePixels(frame.image),requestedPaletteSize);
        frame.params.palette = colors.length ? colors : ['#ffffff'];
      }
    }
    queueThumbnail(frame);
  }
}

function syncSelection() {
  stopPreview();
  for (const frame of animation.frames) frame.checkbox.checked = selection.has(frame);
  $('selectionCount').textContent = selection.size + ' / ' + animation.frames.length;
  $('selectAll').textContent = selection.size === animation.frames.length ? 'Only this frame' : 'Select all';
  $('selectAll').hidden = animation.frames.length === 1;
}
$('selectAll').onclick = () => {
  if (selection.size === animation.frames.length) {
    selection.clear();
    selection.add(selectedFrame);
  } else {
    for (const frame of animation.frames) selection.add(frame);
  }
  syncSelection();
};

function mountFrames(gif) {
  gif.frames.forEach((frame,index) => {
    const button = document.createElement('button');
    const thumbnail = document.createElement('canvas');
    const scale = Math.min(96/frame.image.width,72/frame.image.height);
    thumbnail.width = Math.max(1,Math.round(frame.image.width*scale));
    thumbnail.height = Math.max(1,Math.round(frame.image.height*scale));
    frame.thumbnail = thumbnail;
    frame.button = button;
    updateThumbnail(frame,frame.image);
    const timing = document.createElement('small');
    timing.textContent = frame.delay + ' ms';
    button.append(thumbnail, 'Frame ' + (index+1), timing);
    button.setAttribute('aria-pressed',index === 0);
    const row = document.createElement('div');
    const checkbox = document.createElement('input');
    frame.checkbox = checkbox;
    checkbox.type = 'checkbox';
    checkbox.setAttribute('aria-label','Select frame ' + (index+1));
    checkbox.onchange = () => {
      if (checkbox.checked) selection.add(frame);
      else if (selection.size > 1) selection.delete(frame);
      if (!selection.has(selectedFrame)) selectFrame(selection.values().next().value);
      syncSelection();
    };
    button.onclick = () => {
      if (selection.size === 1) selection.clear();
      selection.add(frame);
      selectFrame(frame);
      syncSelection();
    };
    row.append(checkbox,button);
    $('frames').append(row);
  });
}

function selectFrame(frame) {
  if (frame === selectedFrame) return;
  selectedFrame.button.setAttribute('aria-pressed',false);
  selectedFrame = frame;
  frame.button.setAttribute('aria-pressed',true);
  source = frame.image;
  edits = frame.edits;
  history = frame.history;
  original.getContext('2d').clearRect(0,0,source.width,source.height);
  original.getContext('2d').drawImage(source,0,0);
  $('cols').value = frame.cols;
  $('rows').value = frame.rows;
  sampleKey = frame.cols + '×' + frame.rows;
  drawGrid(frame.cols,frame.rows);
  resetParameters(frame.params);
  syncTint();
  palettePixels = undefined;
  editedPalette = frame.editedPalette;
  editedPaletteOption.hidden = editedPaletteOption.disabled = !editedPalette;
  paletteSource.value = frame.choice;
  paletteCount.value = requestedPaletteSize = frame.requestedPaletteSize;
  selectPalette();
  settings();
}

const active = id => $(id).getAttribute('aria-pressed') === 'true';
const press = (id,value) => $(id).setAttribute('aria-pressed',value);
function setView(next) {
  stopPreview();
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

function selectPalette({rebuild = true} = {}) {
  const choice = paletteSource.value;
  const fromImage = choice === 'image';
  $('paletteCountField').hidden = !fromImage;
  let note = '';
  if (fromImage && source) {
    palettePixels ??= samplePalettePixels(original);
    palette = extractPalette(palettePixels, requestedPaletteSize);
    if (!palette.length) {
      palette = ['#ffffff'];
      note = 'This image has no visible colors to extract.';
    } else if (palette.length < requestedPaletteSize) {
      note = palette.length === 1 ? 'Found one color in this image.' : `Found ${palette.length} colors in this image.`;
    }
  } else {
    palette = choice === 'edited' ? editedPalette : (PALETTE_PRESETS[choice] ?? PALETTE_PRESETS.sunset);
  }
  const status = $('paletteExtractionNote');
  if (status.textContent !== note) status.textContent = note;
  if (rebuild) paletteUI();
}

function useEditedPalette(colors, options) {
  editedPalette = colors;
  editedPaletteOption.hidden = editedPaletteOption.disabled = false;
  paletteSource.value = 'edited';
  selectPalette(options);
  updatePalettePreview();
}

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
    remove.onclick = () => useEditedPalette(palette.filter((_, index) => index !== i));
    item.append(input,remove);
    preciseColor(input, () => {
      if (palette[i] === input.value) return;
      const colors = [...palette];
      colors[i] = input.value;
      useEditedPalette(colors, {rebuild: false});
    });
    item.addEventListener('focusout', () => setTimeout(updateUsedColors, 0));
    return item;
  }));
  $('add').disabled = palette.length >= MAX_PALETTE_COLORS;
  updateUsedColors();
}
function settings(resetGroup = false) {
  $('paletteBox').hidden = $('mode').value !== 'palette';
  $('tintBox').hidden = $('mode').value !== 'tint';
  if (!$('paletteBox').hidden && paletteSource.value === 'image' && !palettePixels && source) selectPalette();
  $('mixLabel').hidden = !$('balance').checked;
  $('mixValue').value = `${$('mix').value}%`;
  refreshView();
  render(resetGroup === true);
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
paletteSource.onchange = () => {
  selectPalette();
  updatePalettePreview();
};
function updatePaletteCount(count) {
  if (count === requestedPaletteSize) return;
  requestedPaletteSize = count;
  selectPalette();
  updatePalettePreview();
}
paletteCount.oninput = () => {
  const count = paletteCount.valueAsNumber;
  if (Number.isInteger(count) && count >= 1 && count <= MAX_PALETTE_COLORS) updatePaletteCount(count);
};
paletteCount.onchange = () => {
  const count = paletteCount.valueAsNumber;
  if (Number.isFinite(count)) updatePaletteCount(Math.max(1, Math.min(MAX_PALETTE_COLORS, Math.round(count))));
  paletteCount.value = requestedPaletteSize;
};
$('add').onclick = () => {
  $('usedOnly').checked = false;
  useEditedPalette([...palette, '#ffffff']);
  $('palette').querySelector('.color-editor:last-child .color-value').focus();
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
  if (stroke?.size) {
    history.push(stroke);
    for (const frame of selection) {
      if (frame === selectedFrame) continue;
      const changes = new Map();
      for (const index of stroke.keys()) {
        const x = (index % selectedFrame.cols + 0.5) / selectedFrame.cols;
        const y = (Math.floor(index / selectedFrame.cols) + 0.5) / selectedFrame.rows;
        const target = Math.floor(y * frame.rows) * frame.cols + Math.floor(x * frame.cols);
        if (!changes.has(target)) changes.set(target,frame.edits.get(target));
        frame.edits.set(target,edits.get(index));
      }
      frame.history.push(changes);
      queueThumbnail(frame);
    }
  }
  stroke = undefined;
  render();
  $('undo').disabled = history.length === 0;
};
$('undo').onclick = () => {
  editRevision++;
  const targets = animation ? selection : [{history,edits}];
  for (const frame of targets) {
    for (const [index,color] of frame.history.pop() ?? []) {
      if (color === undefined) frame.edits.delete(index);
      else frame.edits.set(index,color);
    }
    if (animation && frame !== selectedFrame) queueThumbnail(frame);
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
    if (file.type === 'image/gif' || /[.]gif$/i.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (sequence !== importSequence) return;
      const gif = decodeGif(bytes);
      load(gif.frames[0].image,file.name,'pixelated',gif);
      return;
    }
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
  } catch (error) {
    if (sequence === importSequence) announce(error instanceof RangeError ? error.message : 'Could not open that image. Try PNG, JPEG, GIF, or WebP.');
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
$('download').onclick = async () => {
  if (!source) return;
  const name = filename.replace(/\.[^.]+$/, '');
  render();
  function save(blob, extension) {
    if (!blob) { announce('Could not export this image.'); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}-pixelated.${extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  }
  if (!animation) {
    result.toBlob(blob => save(blob,'png'));
    return;
  }
  const snapshot = animation.frames.map(({image,delay,params,cols,rows,edits}) => ({
    image,delay,params,cols,rows,edits:new Map(edits)
  }));
  $('download').disabled = true;
  announce('Encoding GIF…');
  try {
    const exporter = createEngine(sampleImage);
    const blob = await encodeGif({frames:snapshot,repeat:animation.repeat}, (canvas,frame) => {
      drawOutput(canvas,exporter.run({...frame,source:frame.image,editRevision:0}));
    });
    save(blob,'gif');
    announce('');
  } catch {
    announce('Could not export this GIF.');
  } finally {
    $('download').disabled = false;
  }
};
$('svgDownload').onclick = () => {
  render();
  if (!currentOutput?.scene) return;
  const url=URL.createObjectURL(new Blob([toSVG(currentOutput.scene,result.width,result.height)],{type:'image/svg+xml'}));
  const link=document.createElement('a'); link.href=url; link.download=filename.replace(/\.[^.]+$/,'')+'-'+readParameters().shape+'.svg'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('reset').onclick = () => {
  if (!source) return;
  press('paint',false);
  for (const id of ['showGrid','usedOnly']) $(id).checked = false;
  resetParameters();
  $('brush').value = '#fbc383';
  syncBrush(); syncTint();
  paletteSource.value = 'image';
  paletteCount.value = paletteCount.defaultValue;
  requestedPaletteSize = paletteCount.valueAsNumber;
  palettePixels = undefined;
  editedPalette = undefined;
  editedPaletteOption.hidden = editedPaletteOption.disabled = true;
  split(48);
  if (selectedFrame) {
    sampleKey = undefined;
    $('cols').value = Math.min(48,source.width);
    $('rows').value = Math.max(1,Math.min(160,Math.round(size('cols')*source.height/source.width)));
    selectPalette();
  } else load(source,filename);
  settings(true);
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
$('demo').onchange = async event => {
  const choice = event.target.value;
  event.target.value = '';
  if (choice === 'photo') return loadSample();
  const sequence = ++importSequence;
  announce('Loading sample GIF…');
  try {
    const response = await fetch('./sunset-sail.gif');
    if (!response.ok) throw Error('Sample unavailable');
    const blob = await response.blob();
    if (sequence !== importSequence) return;
    await importFile(new File([blob], 'Sunset sail.gif', {type:'image/gif'}));
    if (document.activeElement === $('demo') && selectedFrame) {
      selectedFrame.button.focus({preventScroll:true});
      if (document.activeElement === $('demo')) $('playGif').focus({preventScroll:true});
    }
  } catch {
    if (sequence === importSequence) announce('Could not load the sample GIF.');
  }
};
$('settingsToggle').onclick = () => {
  const toggle = $('settingsToggle');
  const expanded = toggle.getAttribute('aria-expanded') === 'true';
  toggle.setAttribute('aria-expanded', !expanded);
  toggle.querySelector('span').textContent = expanded ? 'Adjustments' : 'Close adjustments';
};
mountShapeControls($('shapeControls'),render);
const demo = new URLSearchParams(location.search).get('demo');
const showEffectDemo = demo === 'blobs' || demo === 'smooth';
if (showEffectDemo) {
  paletteSource.value = 'sunset';
  $('mode').value = 'palette';
  settings();
  $('shape').value = demo === 'smooth' ? 'smooth' : 'liquid';
  $('shape').dispatchEvent(new Event('change'));
}
selectPalette();
loadSample(showEffectDemo ? 'pixelated' : 'compare');

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  press('theme', theme === 'dark');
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
