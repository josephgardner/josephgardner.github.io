import {MAX_PALETTE_COLORS} from '../modules/palette.js';
import {parseColor} from '../modules/color.js';

const $=id=>document.getElementById(id);
const key='pixelator-palettes-v1';

function validate(values) {
  if (!Array.isArray(values) || !values.length || values.length>MAX_PALETTE_COLORS) throw Error();
  return values.map(value=>{
    const color=typeof value==='string' && parseColor(value);
    if(!color) throw Error();
    return color;
  });
}

export function mountLibrary(current,apply) {
  const dialog=$('library'), list=$('savedColors'), error=$('libraryError');
  function store(entries) {
    try { localStorage.setItem(key,JSON.stringify(entries)); }
    catch { error.textContent='Browser storage unavailable. Export JSON to keep a copy.'; return; }
    refresh();
  }

  function refresh() {
    list.replaceChildren();
    error.textContent='';
    let entries;
    try {
      entries=JSON.parse(localStorage.getItem(key) || '[]').map(({name,colors})=>({name:String(name),colors:validate(colors)}));
    } catch {
      error.textContent='Cannot read saved palettes. You can still import or export JSON.';
      $('saveForm').hidden=true;
      return;
    }
    if(!entries.length) list.textContent='No palettes saved in this browser yet.';
    entries.forEach(({name,colors},i)=>{
      const row=document.createElement('div'), load=document.createElement('button'), remove=document.createElement('button');
      row.className='saved-row';
      load.textContent=name;
      const preview=document.createElement('span');
      preview.className='swatches';
      for(const color of colors) {
        const swatch=document.createElement('span');
        swatch.style.backgroundColor=color;
        preview.append(swatch);
      }
      load.append(preview);
      load.onclick=()=>{apply([...colors]);dialog.close();};
      remove.textContent='×';
      remove.setAttribute('aria-label','Delete '+name);
      remove.onclick=()=>{
        if(confirm('Delete '+name+'?')) store(entries.filter((_,index)=>i!==index));
      };
      row.append(load,remove);
      list.append(row);
    });
    $('saveForm').onsubmit=event=>{
      event.preventDefault();
      const name=$('paletteName').value.trim();
      if(!name) {error.textContent='Enter a palette name.';return;}
      if(entries.some(e=>e.name===name) && !confirm('Replace '+name+'?')) return;
      store([{name,colors:current()},...entries.filter(e=>e.name!==name)]);
      $('paletteName').value='';
    };
  }
  function open(save) {
    $('saveForm').hidden=!save;
    $('libraryTitle').textContent=save?'Save palette':'Load palette';
    refresh();
    dialog.showModal();
    if(save) $('paletteName').focus();
  }
  $('savePalette').onclick=()=>open(true);
  $('loadPalette').onclick=()=>open(false);
  $('closeLibrary').onclick=()=>dialog.close();
  $('exportPalette').onclick=()=>{
    const a=document.createElement('a');
    a.download='pixelator-palette.json';
    a.href=URL.createObjectURL(new Blob([JSON.stringify(current())],{type:'application/json'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  $('importPalette').onclick=()=>$('paletteFile').click();
  $('paletteFile').onchange=async event=>{
    const file=event.target.files[0];
    event.target.value='';
    if(!file) return;
    try {
      const colors=validate(JSON.parse(await file.text()));
      apply(colors);
      dialog.close();
    } catch { error.textContent='Choose a JSON array with 1–24 hex or RGB colors.'; }
  };
}
