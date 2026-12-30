import {shapes} from '../engine/registry.js';
import {MAX_PALETTE_COLORS,PALETTE_PRESETS} from '../modules/palette.js';

const $=id=>document.getElementById(id);
const numeric=(label,min,max)=>({label,min,max,type:'number'});
const choices=(label,options)=>({label,options,type:'select'});
const toggle=label=>({label,type:'checkbox',options:{off:'Off',on:'On'}});
const controls={
  cols:numeric('Columns',1,160),rows:numeric('Rows',1,160),delay:numeric('Delay (ms)',0,655350),
  mode:choices('Color mode',{original:'Original',palette:'Custom palette',tint:'Base color'}),
  tint:{type:'color',label:'Base color'},mono:toggle('Grayscale'),invert:toggle('Invert'),
  paletteSource:choices('Palette source',{image:'From image',...Object.fromEntries(Object.keys(PALETTE_PRESETS).map(k=>[k,$('paletteSource').querySelector('[value="'+k+'"]').textContent]))}),
  paletteCount:numeric('Image colors',1,MAX_PALETTE_COLORS),
  balance:toggle('Balance palette'),mix:numeric('Balance amount',0,100),
  shape:choices('Effect',Object.fromEntries(shapes.map(s=>[s.id,s.label])))
};
for(const shape of shapes) for(const [key,p] of Object.entries(shape.parameters)) {
  const descriptor=p.type==='range'?numeric(p.label,p.min,p.max):p.type==='checkbox'?toggle(p.label):p;
  controls[key]={...descriptor,shape:shape.id,label:shape.label+' · '+p.label};
}

for(let i=0;i<MAX_PALETTE_COLORS;i++) {
  controls['swatch'+i]={type:'color',label:'Palette color '+(i+1),swatch:i};
}

function field(label,descriptor,value) {
  const row=document.createElement('label');
  row.append(label);
  const input=document.createElement(descriptor.options?'select':'input');
  if(descriptor.options) {
    for(const [id,text] of Object.entries(descriptor.options)) input.add(new Option(text,id));
  } else {
    input.type=descriptor.type;
    if(input.type==='number') input.step='any';
  }
  input.value=descriptor.type==='checkbox'?(value?'on':'off'):value;
  input.required=true;
  row.append(input);
  return row;
}

export function mountAutomation(getContext,save,removeGroup) {
  const dialog=$('automation'), container=$('tracks');
  let frames;
  function add(key,saved) {
    const row=document.createElement('div');
    row.className='track';
    const options=Object.fromEntries(Object.entries(controls).map(([k,p])=>[k,p.label]));
    const picker=field('Control',choices('',options),key);
    const remove=document.createElement('button');
    remove.textContent='×';
    remove.setAttribute('aria-label','Remove control');
    remove.onclick=()=>row.remove();
    function update() {
      const id=picker.lastChild.value, descriptor=controls[id];
      const frame=frames[0];
      const value=descriptor.swatch!==undefined ? (frame.params.palette[descriptor.swatch]??'#ffffff') :
        frame.params[id] ?? frame[id] ?? (id==='paletteCount'?frame.requestedPaletteSize:
        id==='paletteSource' && frame.choice!=='edited'?frame.choice:'image');
      const number=descriptor.type==='number';
      const start=field('Start',descriptor,value);
      const end=number?field('Step',descriptor,id==='delay'?10:1):field('End',descriptor,value);
      row.replaceChildren(picker,start,end,remove);
    }
    picker.lastChild.onchange=update;
    update();
    if(saved) {
      row.children[1].lastChild.value=saved.start;
      row.children[2].lastChild.value=saved.type==='number'?saved.step:saved.end;
    }
    container.append(row);
  }
  function showGroup({frames:members,saved,overlap=0}) {
    frames=members;
    $('deleteAutomation').hidden=!saved;
    $('deleteAutomation').onclick=()=>{
      if(!confirm('Delete this saved automation? The frames will show their manual settings again.')) return;
      removeGroup(saved);
      dialog.close();
    };
    $('overlapInfo').hidden=!overlap;
    $('overlapInfo').textContent=`Saving moves ${overlap} selected frame${overlap===1?'':'s'} out of existing groups. Empty groups disappear. Previous automation on those frames will be removed.`;
    $('targetInfo').textContent=frames.length+(frames.length===1?' frame. ':' frames in timeline order. ')+'Colors fade between endpoints. Switches and menus change halfway through.';
    $('trackError').textContent='';
    container.replaceChildren();
    if(saved) {
      for(const [key,track] of saved.tracks) add(key,track);
    } else {
      add('cols');
      add('rows');
    }
  }
  $('automate').onclick=()=>{
    const {timeline,selected,groups}=getContext();
    const picker=$('savedTracks');
    const positions=new Map(timeline.map((frame,i)=>[frame,i+1]));
    const choices=[{frames:selected,overlap:0}];
    const selection=new Set(selected);
    for(const saved of groups) {
      const members=[...saved.frames].sort((a,b)=>positions.get(a)-positions.get(b));
      const overlap=members.filter(frame=>selection.has(frame)).length;
      if(overlap===members.length && overlap===selected.length) choices[0].saved=saved;
      else {
        choices[0].overlap+=overlap;
        choices.push({frames:members,saved});
      }
    }
    picker.replaceChildren(...choices.map(({frames,saved},i)=>{
      const ranges=[];
      for(let j=0;j<frames.length;j++) {
        const start=positions.get(frames[j]);
        while(j+1<frames.length && positions.get(frames[j+1])===positions.get(frames[j])+1) j++;
        const end=positions.get(frames[j]);
        ranges.push(start===end?start:start+'–'+end);
      }
      const label=saved?'Saved':'New';
      return new Option(label+' · '+(frames.length===1?'Frame ':'Frames ')+ranges.join(', '),i);
    }));
    $('automationGroup').hidden=!groups.length;
    picker.onchange=()=>showGroup(choices[picker.selectedIndex]);
    showGroup(choices[0]);
    dialog.showModal();
  };
  $('addTrack').onclick=()=>{
    const used=new Set([...container.children].map(row=>row.querySelector('select').value));
    add(Object.keys(controls).find(key=>!used.has(key))??'cols');
  };
  $('cancelTracks').onclick=()=>dialog.close();
  $('saveTracks').onclick=()=>{
    const tracks=new Map();
    const error=message=>{ $('trackError').textContent=message; };
    for(const row of container.children) {
      const [picker,a,b]=row.querySelectorAll('input,select');
      if(!a.reportValidity()||!b.reportValidity()) return;
      const key=picker.value, descriptor=controls[key];
      if(tracks.has(key)) return error('Choose each control only once.');
      const number=descriptor.type==='number';
      tracks.set(key,{...descriptor,start:number?a.valueAsNumber:a.value,end:b.value,step:b.valueAsNumber});
    }
    if(!tracks.size) return error('Add a control first.');
    const effects=new Set([...tracks.values()].map(t=>t.shape).filter(Boolean));
    if(effects.size>1&&!tracks.has('shape')) return error('Choose an Effect track to switch between effects.');
    dialog.close();
    save(frames,tracks);
  };
}
