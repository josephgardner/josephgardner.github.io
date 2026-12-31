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
  sizeSeedRandomizer:{...toggle('Random Sizes Seed Randomizer'),type:'seed-randomizer',shape:'random-sizes'},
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

const motion=choices('Motion',{step:'Step per frame',ramp:'Even ramp',random:'Random range',pulse:'Out and back'});
const presets={
  sizeSweep:[
    ['sizeSeedRandomizer',{start:'on',end:'on'}],
    ['sizeVariation',{motion:'ramp',start:20,end:90}]
  ],
  sizePulse:[
    ['sizeSeedRandomizer',{start:'on',end:'on'}],
    ['sizeVariation',{motion:'pulse',start:20,end:90}]
  ],
  rainbow:[
    ['swatch0',{colors:['#ff0000','#ffa500','#ffff00','#008000','#0000ff','#800080']}]
  ]
};

function controlPicker(initial,onPick) {
  const root=document.createElement('details');
  root.className='control-picker';
  const summary=document.createElement('summary');
  summary.textContent=controls[initial].label;
  const value=document.createElement('input');
  value.type='hidden';value.value=initial;
  root.append(summary,value);
  const menu=document.createElement('div');menu.className='control-picker-menu';
  const item=(key)=>{
    const button=document.createElement('button');
    button.type='button';button.dataset.control=key;
    button.textContent=controls[key].label;
    button.setAttribute('aria-current',String(key===initial));
    button.addEventListener('click',()=>{
      value.value=key;summary.textContent=controls[key].label;
      menu.querySelectorAll('[aria-current=true]').forEach(el=>el.setAttribute('aria-current','false'));
      button.setAttribute('aria-current','true');root.open=false;onPick(key);summary.focus();
    });
    return button;
  };
  const group=(label,keys,children=[])=>{
    const section=document.createElement('details');section.className='control-picker-group';
    const heading=document.createElement('summary');heading.textContent=label;section.append(heading);
    const body=document.createElement('div');body.className='control-picker-items';
    for(const key of keys) body.append(item(key));
    for(const child of children) body.append(child);
    section.append(body);return section;
  };
  menu.append(
    group('Grid',['cols','rows']),
    group('Frames',['delay']),
    group('Color',['mode','tint','mono','invert']),
    group('Palette',['paletteSource','paletteCount','balance','mix'],[
      group('Palette colors',Object.keys(controls).filter(key=>key.startsWith('swatch')))
    ]),
    group('Effects',['shape'],shapes.filter(shape=>Object.keys(shape.parameters).length).map(shape=>
      group(shape.label,Object.keys(shape.parameters).map(key=>key==='sizeSeed'?'sizeSeedRandomizer':key))
    ))
  );
  root.append(menu);
  root.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&root.open){root.open=false;summary.focus();}
  });
  return root;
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
  input.value=descriptor.options?.off && typeof value==='boolean'?(value?'on':'off'):value;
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
    let selectedKey=key;
    const picker=controlPicker(selectedKey,next=>{selectedKey=next;update();});
    const remove=document.createElement('button');
    remove.textContent='×';
    remove.setAttribute('aria-label','Remove control');
    remove.onclick=()=>row.remove();
    function colorStops(colors) {
      const stops=document.createElement('div');
      stops.className='color-stops';
      const list=document.createElement('div');
      const append=color=>{
        const stop=field('Color '+(list.children.length+1),{type:'color'},color);
        list.append(stop);
        return stop.querySelector('input');
      };
      colors.forEach(append);
      const add=document.createElement('button');
      add.type='button';
      add.textContent='Add color';
      add.onclick=()=>append(list.lastElementChild.querySelector('input').value).focus();
      const trim=document.createElement('button');
      trim.type='button';
      trim.textContent='Remove last color';
      trim.onclick=()=>{
        if(list.children.length>1) list.lastElementChild.remove();
      };
      stops.append(list,add,trim);
      return stops;
    }
    function update(track) {
      const id=selectedKey, descriptor=controls[id];
      const frame=frames[0];
      const value=descriptor.swatch!==undefined ? (frame.params.palette[descriptor.swatch]??'#ffffff') :
        frame.params[id] ?? frame[id] ?? (id==='paletteCount'?frame.requestedPaletteSize:
        id==='paletteSource' && frame.choice!=='edited'?frame.choice:'image');
      if(descriptor.swatch!==undefined) {
        row.replaceChildren(picker,colorStops(track?.colors??(track?[track.start,track.end]:[value,value])),remove);
        return;
      }
      const number=descriptor.type==='number';
      const initial=id==='sizeSeedRandomizer'?true:value;
      const start=field('Start',descriptor,track?.start??initial);
      if(!number) {
        row.replaceChildren(picker,start,field('End',descriptor,track?.end??initial),remove);
        return;
      }
      const method=field(motion.label,motion,track?.motion??'step');
      method.className='track-motion';
      const select=method.querySelector('select');
      const target=()=>select.value==='step' ?
        field('Step',descriptor,track?.step??(id==='delay'?10:1)) :
        field('End',descriptor,(track?.motion==='step' || !track?.motion ? descriptor.max : track.end));
      let end=target();
      select.onchange=()=>{
        const replacement=target();
        end.replaceWith(replacement);
        end=replacement;
      };
      row.replaceChildren(picker,start,end,remove,method);
    }
    update(saved);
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
    $('targetInfo').textContent=frames.length+(frames.length===1?' frame. ':' frames in timeline order. ')+'Palette colors fade through their stops. Switches and menus change halfway through.';
    $('trackError').textContent='';
    container.replaceChildren();
    $('automationPreset').value='';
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
  $('automationPreset').onchange=event=>{
    const preset=presets[event.target.value];
    if(!preset) return;
    container.replaceChildren();
    $('trackError').textContent='';
    for(const [key,track] of preset) add(key,track);
    event.target.value='';
  };
  $('addTrack').onclick=()=>{
    const used=new Set([...container.querySelectorAll('.control-picker > input')].map(input=>input.value));
    const key=Object.keys(controls).find(key=>!used.has(key));
    if(key) add(key);
  };
  $('cancelTracks').onclick=()=>dialog.close();
  $('saveTracks').onclick=()=>{
    const tracks=new Map();
    const error=message=>{ $('trackError').textContent=message; };
    for(const row of container.children) {
      const [picker,a,b]=row.querySelectorAll('input,select');
      const key=picker.value, descriptor=controls[key];
      if(tracks.has(key)) return error('Choose each control only once.');
      if(descriptor.swatch!==undefined) {
        const colors=[...row.querySelectorAll('input[type=color]')].map(input=>input.value);
        tracks.set(key,{...descriptor,colors});
        continue;
      }
      if(!a.reportValidity()||!b.reportValidity()) return;
      const number=descriptor.type==='number';
      tracks.set(key,number ? {
        ...descriptor,start:a.valueAsNumber,end:b.valueAsNumber,step:b.valueAsNumber,
        motion:row.querySelector('.track-motion select').value
      } : {...descriptor,start:a.value,end:b.value});
    }
    if(!tracks.size) return error('Add a control first.');
    const effects=new Set([...tracks.values()].map(t=>t.shape).filter(Boolean));
    if(effects.size>1&&!tracks.has('shape')) return error('Choose an Effect track to switch between effects.');
    dialog.close();
    save(frames,tracks);
  };
}
