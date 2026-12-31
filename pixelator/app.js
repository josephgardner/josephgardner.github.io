import {importVideo} from './renderers/video.js';
import {compileTimeline,resolveFrame} from './engine/timeline.js';
import {mountAutomation} from './ui/automation.js';
import {mountLibrary} from './ui/palettes.js';
import {importStills,checkCapacity,checkFrameCount,gifDimensions} from './renderers/frame-import.js';
import {shapeById} from './engine/registry.js';
import { decodeGif, encodeGif } from './renderers/gif.js';
import { hex, parseColor } from './modules/color.js';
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
// History stores only frames touched by an edit. Images and immutable parameter
// objects are shared. Paint maps are copied only for strokes and resets.
const past=[], future=[];
let still={}, restoring=false, gesture;
function updateHistory() {
  $('undo').disabled=!past.length;
  $('redo').disabled=!future.length;
}
function snapshot(scope) {
  const states=scope.frames.map(frame=>{
    const {cols,rows,params,editedPalette,requestedPaletteSize,choice,delay,edits}=frame;
    const state={cols,rows,square:frame.square,params,editedPalette,requestedPaletteSize,choice,delay};
    if(scope.paint) state.edits=new Map(edits);
    return [frame,state];
  });
  return {scope,states,automations:animation?.automations,order:scope.order && [...animation.frames],
    current:selectedFrame,checked:[...selection]};
}
function remember({paint=false,order=false,continuous=false,affected}={}) {
  if(restoring) return;
  if(continuous && gesture && past.at(-1)?.gesture===gesture) return;
  const frames=affected ?? (order ? [] : animation ? targets() : [still]);
  const entry=snapshot({frames,paint,order});
  if(continuous) entry.gesture=gesture;
  past.push(entry);
  if(past.length>50) past.shift();
  future.length=0;
  updateHistory();
}
function travel(from,to) {
  if(!from.length || stroke) return;
  stopPreview();
  gesture=undefined;
  const entry=from.pop();
  to.push(snapshot(entry.scope));
  restoring=true;
  try {
    if(entry.order) {
      pendingThumbnails.clear();
      previewCache.clear();
      animation.frames=entry.order;
      $('frames').replaceChildren();
      mountFrames(animation);
      for(const frame of animation.frames) queueThumbnail(frame);
    }
    for(const [frame,state] of entry.states) {
      Object.assign(frame,state);
      if(animation) {
        setDelay(frame,state.delay);
        queueThumbnail(frame);
      }
    }
    if(animation) {
      animation.automations=entry.automations;
      refreshTimeline();
      selection.clear();
      for(const frame of entry.checked) selection.add(frame);
      selectFrame(entry.current,true);
      syncSelection();
      selectedFrame.button.scrollIntoView({block:'nearest'});
    } else {
      editRevision++;
      restoreControls(still);
    }
  } finally {
    restoring=false;
    updateHistory();
  }
}
$('undo').onclick=()=>travel(past,future);
$('redo').onclick=()=>travel(future,past);
document.addEventListener('keydown',event=>{
  if(!(event.metaKey||event.ctrlKey) || event.altKey || event.key.toLowerCase()!=='z') return;
  if(document.querySelector('dialog[open]') || event.target.isContentEditable ||
     event.target.matches('textarea,input[type=text]')) return;
  event.preventDefault();
  if(event.shiftKey) travel(future,past);
  else travel(past,future);
});
// Consecutive input events in one slider drag or typing session form one edit.
$('settings').addEventListener('input',event=>{
  const input=event.target;
  if(input.matches('input[type=range],input[type=number],input[type=color],input[type=text]')) {
    if(gesture?.input!==input) gesture={input};
  } else gesture=undefined;
},true);
for(const type of ['change','focusout','pointerdown']) {
  $('settings').addEventListener(type,()=>{gesture=undefined;},true);
}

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

let patches=new Map();
let displayed;
const extracted=new WeakMap();
function imageColors(image,count) {
  const cached=extracted.get(image);
  if(cached?.count===count) return cached.colors;
  const colors=extractPalette(samplePalettePixels(image),count);
  if(!colors.length) colors.push('#ffffff');
  extracted.set(image,{count,colors});
  return colors;
}
function frameDelay(frame) {
  const delay=patches.get(frame)?.delay;
  return delay===undefined ? frame.delay : Math.round(delay/10)*10;
}
function resolved(frame) {
  return resolveFrame(frame,patches.get(frame),imageColors);
}
function editorFrame() {
  if(!selectedFrame) return still;
  return $('manualView').checked ? selectedFrame : resolved(selectedFrame);
}
function refreshTimeline() {
  const previous=patches;
  patches=compileTimeline(animation.frames,animation.automations);
  for(const frame of animation.frames) {
    if(previous.has(frame)||patches.has(frame)) {
      frame.button.querySelector('small').textContent=frameDelay(frame)+' ms';
      queueThumbnail(frame);
    }
  }
}

function controlState() {
  return {cols:size('cols'),rows:size('rows'),params:{...readParameters(),palette},
    editedPalette,requestedPaletteSize,choice:paletteSource.value};
}

// Only editor events write manual settings. Diff against the values displayed
// by the UI so unrelated automated controls can never leak into the base.
function commitControls(reset=false, resizeGrid=false, toggleSquare=false) {
  if(!source) return;
  const next=controlState();
  const prev=displayed;
  const params=Object.fromEntries(Object.entries(next.params).filter(([key,value])=>
    key!=='palette' && (reset || prev.params[key]!==value)));
  const resizeCols=reset || resizeGrid || next.cols!==prev.cols;
  const resizeRows=reset || resizeGrid || next.rows!==prev.rows;
  const colors=reset || prev.choice!==next.choice || prev.requestedPaletteSize!==next.requestedPaletteSize ||
    prev.editedPalette!==next.editedPalette || params.mode==='palette';
  if(!toggleSquare && !Object.keys(params).length && !resizeCols && !resizeRows && !colors) return;
  remember({paint:reset,continuous:true});
  const driven=$('manualView').checked?{}:patches.get(selectedFrame)??{};
  if(!('mode' in driven) && ('tint' in params || 'balance' in params || 'mix' in params || colors)) params.mode=next.params.mode;
  if(!('shape' in driven) && Object.keys(shapeById(next.params.shape).parameters).some(k=>k in params)) params.shape=next.params.shape;
  for(const frame of animation?targets():[still]) {
    if(reset || resizeCols || resizeRows || toggleSquare) frame.square=reset || squarePixels.checked;
    if(resizeCols) frame.cols=next.cols;
    if(resizeRows) frame.rows=next.rows;
    if(reset) frame.edits.clear();
    frame.params={...frame.params,...params};
    if(colors) {
      frame.choice=next.choice;
      frame.requestedPaletteSize=next.requestedPaletteSize;
      frame.editedPalette=next.editedPalette;
      frame.params.palette=frame!==selectedFrame && animation && frame.choice==='image'
        ? imageColors(frame.image,frame.requestedPaletteSize) : next.params.palette;
    }
    if(animation) queueThumbnail(frame);
  }
  displayed=next;
  if(reset) {
    editRevision++;
    if(animation) {
      animation.automations=withoutFrames(animation.automations,new Set(targets()));
      refreshTimeline();
      $('manualView').checked=false;
      selectFrame(selectedFrame,true);
      syncSelection();
      return;
    }
  }
  render();
}

const squarePixels=$('squarePixels');
function squareRows(cols) {
  return Math.max(1,Math.min(160,source.height,Math.round(cols*source.height/source.width)));
}

function columnLimit() {
  // Very tall photos can hit the row limit before the column limit.
  return Math.max(1,Math.min(160,source.width,Math.round(160*source.width/source.height)));
}

function syncGridControls(cols,rows,square) {
  // Automation owns its axes. Never recalculate a driven frame just to display it.
  squarePixels.disabled=$('cols').disabled || $('rows').disabled;
  squarePixels.checked=!squarePixels.disabled && square && rows===squareRows(cols);
  // Disable the group so automation can independently own the input's disabled state.
  $('manualRows').disabled=squarePixels.checked;
  $('manualRows').title=squarePixels.checked?'Uncheck Square pixels to edit Rows':'';
  for(const [axis,value] of Object.entries({cols,rows})) {
    const field=$(axis), range=$(axis+'Range');
    const limit=axis==='rows'?Math.min(160,source.height):
      squarePixels.checked?columnLimit():Math.min(160,source.width);
    range.max=field.max=limit;
    range.value=value;
    range.disabled=field.disabled;
  }
}

function changeGrid(axis,value) {
  if(!source) return;
  const count=Math.max(1,Math.min(Number($(axis).max),Math.floor(value)));
  if($(axis).valueAsNumber!==count) $(axis).value=count;
  if(squarePixels.checked) $('rows').value=squareRows(count);
  commitControls(false,squarePixels.checked);
}

squarePixels.onchange=()=>{
  if(!source) return;
  if(squarePixels.checked) {
    $('cols').value=Math.min(size('cols'),columnLimit());
    $('rows').value=squareRows(size('cols'));
  }
  commitControls(false,squarePixels.checked,true);
};

for(const axis of ['cols','rows']) {
  const field=$(axis), range=$(axis+'Range');
  range.oninput=()=>changeGrid(axis,range.valueAsNumber);
  field.oninput=()=>{
    if(field.valueAsNumber>=1) changeGrid(axis,field.valueAsNumber);
  };
  field.onchange=()=>{
    if(!field.valueAsNumber || field.valueAsNumber<1) changeGrid(axis,1);
  };
}

function render() {
  stopPreview();
  if(!source) return;
  const {cols,rows,params,square}=editorFrame();
  syncGridControls(cols,rows,square);
  const key=`${cols}×${rows}`;
  if(sampleKey!==key) {
    sampleKey=key;
    drawGrid(cols,rows);
  }
  currentOutput=engine.run({source,cols,rows,params,edits,editRevision});
  let hint = '';
  if ((params.shape === 'smooth' || params.shape === 'liquid') && hasFewMatchingNeighbors(currentOutput.grid)) {
    hint = params.mode === 'palette'
      ? 'Few neighboring cells share a color. Try fewer palette colors.'
      : 'Few neighboring cells share a color.';
  }
  if (effectHint.textContent !== hint) effectHint.textContent = hint;
  effectPalette.hidden = !hint || params.mode === 'palette';
  drawOutput(result,currentOutput);
  if (selectedFrame && !$('manualView').checked) updateThumbnail(selectedFrame,result);
  usedColors=currentOutput.usedColors;
  updateUsedColors();
  $('dimensions').textContent=`${key} cells · ${source.width} × ${source.height} px`;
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
  previewCache.clear();
  if(patches.has(selectedFrame)) restoreControls(selectedFrame);
  patches=new Map();
  $('manualView').checked=false;
  showAutomation();
  animation = gif ?? {frames: [{image, delay:100, edits:new Map()}], repeat:0};
  animation.exportGif = Boolean(gif);
  animation.automations = [];
  selectedFrame = animation.frames[0];
  edits = selectedFrame?.edits ?? new Map();
  still={};
  past.length=future.length=0;
  updateHistory();
  $('animation').hidden = false;
  $('frames').replaceChildren();
  selection.add(selectedFrame);
  mountFrames(animation);
  syncSelection();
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
  $('cols').value = Math.min(48,columnLimit());
  $('rows').value = squareRows(size('cols'));
  press('paint',false);
  press('sampleColor',false);
  setView(initialView);
  selectPalette();
  setBrush(imageColors(image, requestedPaletteSize)[0]);
  displayed=controlState();
  Object.assign(selectedFrame??still,displayed,{edits,square:true});
  render();
  queueThumbnail(selectedFrame);
  if (gif) {
    for (const frame of gif.frames.slice(1)) {
      const {cols,rows,params,choice} = selectedFrame;
      let colors = palette;
      if (choice === 'image' && params.mode === 'palette') {
        colors = extractPalette(samplePalettePixels(frame.image), requestedPaletteSize);
        if (!colors.length) colors = ['#ffffff'];
      }
      Object.assign(frame, {cols,rows,square:true,params:{...params,palette:colors},choice,editedPalette,requestedPaletteSize});
      queueThumbnail(frame);
    }
  }
}

function updateThumbnail(frame, image) {
  const canvas = frame.thumbnail;
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
}

const preview = $('gifPreview');
const previewEngine = createEngine(sampleImage);
const previewCache = new Map();
let playbackTimer,prepareTimer;
let previewIndex = 0;

function position(index) {
  $('playPosition').textContent = animation ? (index+1)+' / '+animation.frames.length : '';
}

function stopPreview() {
  clearTimeout(prepareTimer);
  clearTimeout(playbackTimer);
  playbackTimer = undefined;
  preview.hidden = true;
  $('playGif').textContent = '▶ Play';
  if (animation) position(animation.frames.indexOf(selectedFrame));
}

// Bound the preview cache to 16 million pixels. Export still uses full resolution.
function previewSize({width,height}) {
  const scale = Math.min(1, 1024 / Math.max(width,height),
    Math.sqrt(16000000 / (animation.frames.length*width*height)));
  return [Math.max(1,Math.floor(width*scale)),Math.max(1,Math.floor(height*scale))];
}

function renderFrame(frame) {
  if (previewCache.has(frame)) return previewCache.get(frame);
  previewEngine.clear();
  const output = previewEngine.run({...resolved(frame),source:frame.image});
  const canvas = document.createElement('canvas');
  [canvas.width,canvas.height] = previewSize(frame.image);
  drawOutput(canvas,output);
  const limit = Math.floor(16000000/(canvas.width*canvas.height));
  while (previewCache.size >= limit) previewCache.delete(previewCache.keys().next().value);
  previewCache.set(frame,canvas);
  return canvas;
}

function drawPlaybackFrame() {
  const frame = animation.frames[previewIndex];
  const rendered = view === 'original' ? null : renderFrame(frame);
  if (rendered && pendingThumbnails.delete(frame)) updateThumbnail(frame,rendered);
  const [width,height] = previewSize(frame.image);
  if (preview.width !== width || preview.height !== height) {
    preview.width = width;
    preview.height = height;
  }
  const context = preview.getContext('2d');
  context.clearRect(0,0,width,height);
  if (view !== 'pixelated') context.drawImage(frame.image,0,0,width,height);
  if (view === 'pixelated') context.drawImage(rendered,0,0);
  if (view === 'compare') {
    const x = Math.round(width * $('split').valueAsNumber / 100);
    context.save();
    context.beginPath();
    context.rect(x,0,width-x,height);
    context.clip();
    context.drawImage(rendered,0,0);
    context.restore();
  }
}

function playFrame() {
  const frame = animation.frames[previewIndex];
  drawPlaybackFrame();
  position(previewIndex);
  const ms=frameDelay(frame);
  const delay = ms < 20 ? 100 : ms;
  // Compute the next image during this frame's delay instead of after it.
  const next = animation.frames[(previewIndex + 1) % animation.frames.length];
  if (view !== 'original' && !previewCache.has(next)) prepareTimer = setTimeout(()=>renderFrame(next),0);
  playbackTimer = setTimeout(() => {
    previewIndex = (previewIndex + 1) % animation.frames.length;
    playFrame();
  }, delay);
}

function goTo(index) {
  const {frames} = animation;
  const frame = frames[(index+frames.length)%frames.length];
  stopPreview();
  if (selection.size && !selection.has(frame)) {
    selection.clear();
    selection.add(frame);
  }
  selectFrame(frame);
  syncSelection();
  frame.button.scrollIntoView({block:'nearest'});
}
function stepFrame(direction) {
  goTo((preview.hidden ? animation.frames.indexOf(selectedFrame) : previewIndex)+direction);
}
$('firstFrame').onclick = () => goTo(0);
$('lastFrame').onclick = () => goTo(-1);
$('prevFrame').onclick = () => stepFrame(-1);
$('nextFrame').onclick = () => stepFrame(1);
$('playGif').onclick = () => {
  if (!preview.hidden) return goTo(previewIndex);
  previewIndex = animation.frames.indexOf(selectedFrame);
  preview.hidden = false;
  $('playGif').textContent = 'Ⅱ Pause';
  playFrame();
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') return stopPreview();
  if (!animation || document.querySelector("dialog[open]") || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || stroke) return;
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

function queueThumbnail(frame) {
  previewCache.delete(frame);
  if (!pendingThumbnails.size) requestAnimationFrame(refreshThumbnails);
  pendingThumbnails.add(frame);
}
function refreshThumbnails() {
  if (!preview.hidden && pendingThumbnails.size) {
    setTimeout(refreshThumbnails,100);
    return;
  }
  const start = performance.now();
  for (const frame of pendingThumbnails) {
    pendingThumbnails.delete(frame);
    updateThumbnail(frame,renderFrame(frame));
    if (performance.now() - start > 12) break;
  }
  if (pendingThumbnails.size) requestAnimationFrame(refreshThumbnails);
}

function exportsGif() {
  return animation.exportGif || animation.frames.length > 1;
}

function syncSelection() {
  $('download').querySelector('.action-detail').textContent = exportsGif() ? ' GIF' : ' PNG';
  stopPreview();
  for (const frame of animation.frames) frame.checkbox.checked = selection.has(frame);
  $('selectionCount').textContent = selection.size + ' / ' + animation.frames.length;
  $('selectAll').textContent = selection.size === animation.frames.length ? 'Deselect all' : 'Select all';
  const index = animation.frames.indexOf(selectedFrame);
  $('moveUp').disabled = index===0;
  $('moveDown').disabled = index===animation.frames.length-1;
  $('deleteFrames').disabled = targets().length===animation.frames.length;
  $('delay').value = editorFrame().delay;
  $('playback').hidden = animation.frames.length<2;
  position(index);
}
$('selectAll').onclick = () => {
  if (selection.size === animation.frames.length) {
    selection.clear();
  } else {
    for (const frame of animation.frames) selection.add(frame);
  }
  syncSelection();
};

function mountFrames(gif) {
  gif.frames.forEach((frame,index) => {
    if (frame.button) {
      frame.button.setAttribute('aria-pressed',frame===selectedFrame);
      frame.button.childNodes[1].textContent='Frame '+(index+1);
      frame.checkbox.setAttribute('aria-label','Select frame '+(index+1));
      $('frames').append(frame.button.parentElement);
      return;
    }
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
    button.setAttribute('aria-pressed',frame===selectedFrame);
    const row = document.createElement('div');
    const checkbox = document.createElement('input');
    frame.checkbox = checkbox;
    checkbox.type = 'checkbox';
    checkbox.setAttribute('aria-label','Select frame ' + (index+1));
    checkbox.onchange = () => {
      if (checkbox.checked) selection.add(frame);
      else selection.delete(frame);
      if (selection.size && !selection.has(selectedFrame)) selectFrame(selection.values().next().value);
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

function selectFrame(frame,force=false) {
  if (frame === selectedFrame && !force) return;
  editRevision++;
  selectedFrame.button.setAttribute('aria-pressed',false);
  selectedFrame = frame;
  frame.button.setAttribute('aria-pressed',true);
  source = frame.image;

  original.getContext('2d').clearRect(0,0,source.width,source.height);
  original.getContext('2d').drawImage(source,0,0);
  if(!patches.has(frame)) $('manualView').checked=false;
  restoreControls(editorFrame());
}

function restoreControls(frame) {
  edits=frame.edits;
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
  displayed=controlState();
  showAutomation(patches.get(selectedFrame));
  syncSettings();
  render();
}

const active = id => $(id).getAttribute('aria-pressed') === 'true';
const press = (id,value) => $(id).setAttribute('aria-pressed',value);
function setView(next) {
  view = next;
  if (view !== 'pixelated') { press('paint', false); press('sampleColor', false); }
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed',button.dataset.view===view));
  refreshView();
  if (!preview.hidden) drawPlaybackFrame();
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
  result.classList.toggle('painting',active('paint') || active('sampleColor'));
  result.classList.toggle('sampling',active('sampleColor'));
  $('paintAction').textContent = active('paint') ? 'Finish painting' : 'Start painting';
  $('paint').setAttribute('aria-label', $('paintAction').textContent);
  $('paintHint').hidden = !active('paint') && !active('sampleColor');
  $('paintHint').textContent = active('sampleColor') ? 'Select a cell to sample its color.' : 'Painting enabled — draw on the image.';
  $('frame').classList.toggle('paint-active',active('paint') || active('sampleColor'));
}
function split(value) {
  $('split').value = value;
  $('frame').style.setProperty('--split', `${$('split').value}%`);
  if (!preview.hidden && view === 'compare') drawPlaybackFrame();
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
  renderBrushPalette();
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
    item.tabIndex = 0;
    item.setAttribute('role','button');
    item.title = 'Use this color for painting';
    item.onclick = e => {
      if (e.target.closest('button') && !e.target.closest('.lucky')) return;
      selectedPaletteIndex = i;
      setBrush(palette[i]);
    };
    item.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectedPaletteIndex=i; setBrush(palette[i]); } };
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
      if (selectedPaletteIndex === i) setBrush(input.value);
    });
    item.querySelector('.lucky').onclick=()=>randomizePalette(i);
    item.addEventListener('focusout', () => setTimeout(updateUsedColors, 0));
    return item;
  }));
  $('add').disabled = palette.length >= MAX_PALETTE_COLORS;
  selectedPaletteIndex = Math.min(selectedPaletteIndex,palette.length-1);
  updateBrushSelection();
  updateUsedColors();
}
const colorModes = [...$('colorModes').querySelectorAll('button')];
for (const button of colorModes) {
  button.onclick = () => {
    $('mode').value = button.dataset.colorMode;
    settings();
  };
}

function syncSettings() {
  for (const button of colorModes) {
    button.setAttribute('aria-pressed', button.dataset.colorMode === $('mode').value);
    button.disabled = $('mode').disabled;
  }
  $('paletteOptions').hidden = $('mode').value !== 'palette';
  $('paletteEditor').hidden = $('mode').value !== 'palette';
  $('brushPalette').hidden = $('mode').value === 'palette';
  $('tintBox').hidden = $('mode').value !== 'tint';
  if (!$('paletteBox').hidden && paletteSource.value === 'image' && !palettePixels && source) selectPalette();
  $('mixLabel').hidden = !$('balance').checked;
  $('mixValue').value = `${$('mix').value}%`;
  refreshView();
}
function settings(resetGroup=false) {
  syncSettings();
  commitControls(resetGroup===true);
}
const syncTint = preciseColor($('tint'), settings);
let selectedPaletteIndex = 0;
let brushColor = '#5d5742';
function updateBrushSelection() {
  $('palette').querySelectorAll('.color-editor').forEach((item,i) => {
    item.classList.toggle('brush-selected',i===selectedPaletteIndex);
    item.setAttribute('aria-label',i===selectedPaletteIndex?'Selected paint color':'Select this color for painting');
  });
}
function setBrush(color) {
  brushColor = color;
  $('brush').value = color;
  $('brushHex').value = color.toUpperCase();
  selectedPaletteIndex = Math.max(0,palette.indexOf(color));
  updateBrushSelection();
  renderBrushPalette();
}

function renderBrushPalette() {
  $('brushPalette').replaceChildren(...palette.map((color,i) => {
    const button=document.createElement('button');
    button.type='button';
    button.style.setProperty('--swatch',color);
    button.setAttribute('aria-label','Paint with '+color);
    button.setAttribute('aria-pressed',i===selectedPaletteIndex);
    button.title=color;
    button.dataset.color=color;
    button.onclick=()=>setBrush(color);
    return button;
  }));
}
$('brush').addEventListener('input',()=>setBrush($('brush').value));
$('brushHex').addEventListener('input',()=>{
  const value=$('brushHex').value.trim();
  const parsed=parseColor(value);
  if(parsed){brushColor=parsed;$('brush').value=parsed;selectedPaletteIndex=palette.indexOf(parsed);updateBrushSelection();renderBrushPalette();}
});
$('brushHex').addEventListener('blur',()=>{$('brushHex').value=brushColor.toUpperCase();});
$('brushLucky').onclick=()=>{
  const color='#'+Math.floor(Math.random()*0x1000000).toString(16).padStart(6,'0');
  setBrush(color);
};

$('usedOnly').onchange = updateUsedColors;
for (const id of ['mode','balance','mix','showGrid']) $(id).addEventListener('input',settings);
effectPalette.onclick = () => {
  const mode = $('mode');
  mode.value = 'palette';
  settings();
  colorModes.find(button => button.dataset.colorMode === 'palette').focus();
};
for (const id of ['mono','invert']) $(id).onclick = () => { press(id,!active(id)); commitControls(); };
function updatePalettePreview() {
  if (view === 'original') setView('pixelated');
  commitControls();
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
  const enable = !active('paint');
  if (enable) setView('pixelated');
  press('sampleColor',false);
  press('paint',enable);
  refreshView();
};
$('sampleColor').onclick = () => {
  const enable = !active('sampleColor');
  if (enable) setView('pixelated');
  if (enable) press('paint',false);
  press('sampleColor',enable);
  refreshView();
};
document.addEventListener('keydown', e => { if (e.key === 'Escape' && (active('paint') || active('sampleColor'))) { press('paint',false); press('sampleColor',false); refreshView(); } });
let stroke;
function paint(e) {
  const rect = result.getBoundingClientRect();
  const cols = size('cols'), rows = size('rows');
  const x = Math.floor((e.clientX-rect.left)*cols/rect.width);
  const y = Math.floor((e.clientY-rect.top)*rows/rect.height);
  if (x<0 || x>=cols || y<0 || y>=rows) return;
  const i = y*cols+x;
  const cell = cellRect(i,cols,rows);
  if (e.shiftKey || active('sampleColor')) {
    setBrush(hex(Array.from(ctx.getImageData(cell[0],cell[1],1,1).data).slice(0,3)));
    if (active('sampleColor')) { press('sampleColor',false); stroke = null; refreshView(); }
    return;
  }
  if (!stroke.size) remember({paint:true});
  const point=[(x+.5)/cols,(y+.5)/rows].join(',');
  stroke.add(point);
  edits.delete(point);
  edits.set(point,brushColor);
  editRevision++;
  if (readParameters().shape !== 'pixels') { render(); return; }
  ctx.fillStyle = brushColor;
  ctx.fillRect(...cell);
}
result.onpointerdown = e => {
  if ((!active('paint') && !active('sampleColor')) || e.button !== 0) return;
  stroke = new Set();
  result.setPointerCapture(e.pointerId);
  paint(e);
};
result.onpointermove = e => { if (stroke && result.hasPointerCapture(e.pointerId)) paint(e); };
result.onlostpointercapture = () => {
  if (stroke?.size) {
    for (const frame of selection) {
      if (frame === selectedFrame) continue;
      for (const point of stroke) {
        frame.edits.delete(point);
        frame.edits.set(point,edits.get(point));
      }
      queueThumbnail(frame);
    }
  }
  if(selectedFrame && stroke?.size) queueThumbnail(selectedFrame);
  stroke = undefined;
  render();
};

const announce = message => { $('notice').textContent = message; };
let importSequence = 0;
async function importFile(file) {
  if (!file) return;
  const sequence = ++importSequence;
  const video = file.type === 'video/mp4' || /[.]mp4$/i.test(file.name);
  announce('');
  try {
    if (video) {
      announce('Converting MP4 to GIF frames…');
      const gif = await importVideo(file, () => sequence === importSequence);
      if (sequence !== importSequence) return;
      load(gif.frames[0].image, file.name, 'pixelated', gif);
      announce('MP4 converted. Edit the frames or select Export GIF.');
      return;
    }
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
    if (sequence === importSequence) announce(error instanceof RangeError ? error.message : video ? 'Could not decode that MP4. Try an MP4 encoded with H.264.' : 'Could not open that file. Try PNG, JPEG, GIF, WebP, or MP4.');
  }
}
$('open').onclick = () => $('file').click();
$('file').onchange = e => { importFile(e.target.files[0]); e.target.value = ''; };
const drop = $('drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('drag'); };
drop.ondragleave = e => { if (!drop.contains(e.relatedTarget)) drop.classList.remove('drag'); };
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('drag'); importFile(e.dataTransfer.files[0]); };
document.addEventListener('paste', e => {
  const file = Array.from(e.clipboardData?.files ?? []).find(item => item.type.startsWith('image/') || item.type === 'video/mp4');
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
  if (!exportsGif()) {
    result.toBlob(blob => save(blob,'png'));
    return;
  }
  const snapshot = animation.frames.map(resolved).map(({image,delay,params,cols,rows,edits}) => ({
    image,delay,params,cols,rows,edits:new Map(edits)
  }));
  $('download').disabled = true;
  announce('Encoding GIF…');
  try {
    const exporter = createEngine(sampleImage);
    const blob = await encodeGif({frames:snapshot,repeat:animation.repeat}, (canvas,frame) => {
      drawOutput(canvas,exporter.run({...frame,source:frame.image,editRevision:frame.edits}));
    });
    save(blob,'gif');
    const image=snapshot[0].image;
    const {width,height}=gifDimensions(image.width,image.height,snapshot.length);
    announce(width===image.width&&height===image.height?'':`GIF exported at ${width} × ${height} to fit the pixel limit.`);
  } catch(error) {
    announce(error instanceof RangeError?error.message:'Could not export this GIF.');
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
  press('sampleColor',false);
  for (const id of ['showGrid','usedOnly']) $(id).checked = false;
  resetParameters();
  syncTint();
  paletteSource.value = 'image';
  paletteCount.value = paletteCount.defaultValue;
  requestedPaletteSize = paletteCount.valueAsNumber;
  palettePixels = undefined;
  editedPalette = undefined;
  editedPaletteOption.hidden = editedPaletteOption.disabled = true;
  split(48);
  sampleKey = undefined;
  $('cols').value = Math.min(48,columnLimit());
  $('rows').value = squareRows(size('cols'));
  selectPalette();
  setBrush(palette[0]);
  settings(true);
  announce('');
};
const photoSamples = {
  koi: {src:'./koi-pond.jpg', name:'Koi pond'},
  toucan: {src:'./toucan.jpg', name:'Toucan in daylight'},
  photo: {src:'./landscape.jpg', name:'Yuanyang at sunset'}
};
async function loadSample(choice, initialView = 'compare') {
  const sequence = ++importSequence;
  const {src, name} = photoSamples[choice];
  const image = new Image();
  image.src = src;
  announce('');
  try {
    await image.decode();
    if (sequence === importSequence) load(image, name, initialView);
  } catch {
    if (sequence === importSequence) announce('Could not load the sample photo.');
  }
}
const gifSamples = {
  gif: 'Sunset sail',
  orbit: 'Planet orbit',
  comet: 'Neon comet'
};
$('demo').onchange = async event => {
  const choice = event.target.value;
  event.target.value = '';
  if (Object.hasOwn(photoSamples, choice)) return loadSample(choice);
  if (!Object.hasOwn(gifSamples, choice)) return;
  const sequence = ++importSequence;
  announce('Loading sample GIF…');
  try {
    const response = await fetch(choice === 'gif' ? './sunset-sail.gif' : './' + choice + '.gif');
    if (!response.ok) throw Error('Sample unavailable');
    const blob = await response.blob();
    if (sequence !== importSequence) return;
    await importFile(new File([blob], gifSamples[choice] + '.gif', {type:'image/gif'}));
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
mountShapeControls($('shapeControls'),()=>commitControls());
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
if (showEffectDemo) loadSample('photo', 'pixelated');
else loadSample('koi');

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

// Frame order, rather than checkbox click order, determines automation order.
// With no group checked the current frame remains individually editable.
function targets() {
  return selection.size ? animation.frames.filter(f=>selection.has(f)) : [selectedFrame];
}

function rebuildFrames(current) {
  stopPreview();
  previewCache.clear();
  selection.clear();
  selection.add(current);
  $('frames').replaceChildren();
  mountFrames(animation);
  refreshTimeline();
  selectFrame(current,true);
  syncSelection();
  current.button.scrollIntoView({block:'nearest'});
}

function pickFrames(append) {
  stopPreview();
  $('frameFiles').dataset.append = String(append);
  $('frameFiles').click();
}
$('createGif').onclick = () => pickFrames(false);
$('addFrames').onclick = () => pickFrames(true);
$('frameFiles').onchange = async event => {
  const input=event.target, files=[...input.files];
  input.value='';
  if (!files.length) return;
  const sequence=++importSequence;
  const existing=input.dataset.append==='true' ? animation : null;
  announce('Loading images…');
  try {
    const frames=await importStills(files,existing);
    if (sequence!==importSequence) return;
    if (existing) {
      checkCapacity(source.width,source.height,existing.frames.length+frames.length);
      remember({order:true});
      for (const frame of frames) {
        const {cols,rows,params,choice,editedPalette,requestedPaletteSize}=selectedFrame;
        Object.assign(frame,{cols,rows,square:selectedFrame.square,params:{...params},choice,editedPalette,requestedPaletteSize});
        if (choice==='image') extractForFrame(frame);
        existing.frames.push(frame);
      }
      rebuildFrames(frames[0]);
      frames.slice(1).forEach(queueThumbnail);
    } else {
      load(frames[0].image,'Animation.gif','pixelated',{frames,repeat:0});
    }
    announce('');
  } catch(error) {
    if(sequence===importSequence) announce(error instanceof RangeError ? error.message : 'Could not open those images.');
  }
};

$('duplicateFrame').onclick = () => {
  const {frames}=animation;
  try { checkFrameCount(frames.length+1); }
  catch(error) { return announce(error.message); }
  const {image,cols,rows,params,delay,choice,editedPalette,requestedPaletteSize}=selectedFrame;
  const copy={image,cols,rows,square:selectedFrame.square,params:{...params},delay,choice,editedPalette,requestedPaletteSize,
    edits:new Map(edits)};
  remember({order:true});
  frames.splice(frames.indexOf(selectedFrame)+1,0,copy);
  rebuildFrames(copy);
};
function moveFrame(step) {
  const frames=animation.frames,index=frames.indexOf(selectedFrame);
  remember({order:true});
  frames.splice(index,1);
  frames.splice(index+step,0,selectedFrame);
  rebuildFrames(selectedFrame);
}
$('moveUp').onclick=()=>moveFrame(-1);
$('moveDown').onclick=()=>moveFrame(1);
$('deleteFrames').onclick=()=>{
  const removed=new Set(targets());
  if (removed.size>=animation.frames.length || !confirm('Delete '+removed.size+' frame(s)?')) return;
  const index=animation.frames.indexOf(selectedFrame);
  remember({order:true});
  animation.frames=animation.frames.filter(f=>!removed.has(f));
  animation.automations=withoutFrames(animation.automations,removed);
  for(const frame of removed) pendingThumbnails.delete(frame);
  rebuildFrames(animation.frames[Math.min(index,animation.frames.length-1)]);
};
function setDelay(frame,value) {
  frame.delay=Math.max(0,Math.min(655350,Math.round(value/10)*10));
  frame.button.querySelector('small').textContent=frameDelay(frame)+' ms';
}
$('delay').onchange=()=>{
  stopPreview();
  if(Number.isFinite($('delay').valueAsNumber)) {
    remember();
    for(const frame of targets()) setDelay(frame,$('delay').valueAsNumber);
  }
  $('delay').value=editorFrame().delay;
};

function extractForFrame(frame) {
  frame.params.palette=imageColors(frame.image,frame.requestedPaletteSize);
}

mountLibrary(()=>palette,useEditedPalette);

function luckyColors(count) {
  return Array.from({length:count},()=> '#' + Math.floor(Math.random()*0x1000000).toString(16).padStart(6,'0'));
}
let luckyIndex;
function randomizedColors(base=palette) {
  if (luckyIndex===undefined) return luckyColors(requestedPaletteSize);
  const colors=[...base];
  while(colors.length<=luckyIndex) colors.push('#ffffff');
  colors[luckyIndex]=luckyColors(1)[0];
  return colors;
}
function randomizePalette(index) {
  stopPreview();
  luckyIndex=index;
  if (selection.size<2) return useEditedPalette(randomizedColors());
  $('luckyDialog').showModal();
}
$('randomPalette').onclick=()=>randomizePalette();
$('luckyDialog').querySelector('form').onsubmit=event=>{
  const choice=event.submitter.value;
  if(choice==='same') return useEditedPalette(randomizedColors());
  if(choice!=='each') return;
  remember();
  for(const frame of targets()) {
    const colors=randomizedColors(frame.params.palette);
    frame.params={...frame.params,mode:'palette',palette:colors};
    frame.choice='edited';
    frame.editedPalette=colors;
    frame.requestedPaletteSize=requestedPaletteSize;
    queueThumbnail(frame);
  }
  selectFrame(selectedFrame,true);
  if(view==='original') setView('pixelated');
};

// Keep groups disjoint without mutating groups stored in undo history.
function withoutFrames(groups,removed) {
  return groups.map(group=>({
    tracks:group.tracks,frames:new Set([...group.frames].filter(frame=>!removed.has(frame)))
  })).filter(group=>group.frames.size);
}

mountAutomation(()=>{
  stopPreview();
  return {timeline:animation.frames,selected:targets(),groups:animation.automations};
},(frames,tracks)=>{
  const previous=animation.automations.find(group=>group.frames.size===frames.length &&
    frames.every(frame=>group.frames.has(frame)));
  if(!previous || JSON.stringify([...previous.tracks])!==JSON.stringify([...tracks])) {
    remember({affected:[]});
    const members=new Set(frames);
    animation.automations=[{frames:members,tracks},...withoutFrames(animation.automations,members)];
    refreshTimeline();
  }
  selection.clear();
  for(const frame of frames) selection.add(frame);
  $('manualView').checked=false;
  selectFrame(selection.has(selectedFrame)?selectedFrame:frames[0],true);
  syncSelection();
},group=>{
  remember({affected:[]});
  animation.automations=animation.automations.filter(item=>item!==group);
  refreshTimeline();
  selectFrame(selectedFrame,true);
  syncSelection();
});

for (const button of document.querySelectorAll('.release-link')) {
  button.onclick=()=>$('whatsNew').showModal();
}

// Show calculated values without letting the browser write them back to a frame.
function showAutomation(patch) {
  const manual=$('manualView').checked;
  $('manualLabel').hidden=$('automatedFields').hidden=!patch;
  $('automatedFields').textContent=manual
    ? 'Editing manual values. Playback and GIF export still include automation.'
    : 'Edit automated values in Automate, or change the manual values underneath.';
  for(const input of document.querySelectorAll('[data-driven]')) {
    input.disabled=false;
    delete input.dataset.driven;
  }
  if(!patch || manual) return;
  function lock(input) {
    if(!input || input.disabled) return;
    input.dataset.driven='';
    input.disabled=true;
  }
  for(const key of Object.keys(patch)) lock($(key));
  if('tint' in patch) $('tintBox').querySelectorAll('input,button').forEach(lock);
  if(patch.swatches || patch.paletteSource) {
    $('paletteBox').querySelectorAll('input,button,select').forEach(input=>{
      if(!['savePalette','usedOnly'].includes(input.id)) lock(input);
    });
  }
  if('mode' in patch) lock(effectPalette);
}
$('manualView').onchange=()=>{
  selectFrame(selectedFrame,true);
  syncSelection();
};
