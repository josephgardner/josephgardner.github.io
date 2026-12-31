import {colorFeature,shapes,shapeById} from '../engine/registry.js';
const $=id=>document.getElementById(id);
const descriptors=Object.assign({},colorFeature.parameters,...shapes.map(shape=>shape.parameters));
const read=(id,p)=>p.type==='checkbox'?$(id).checked:p.type==='toggle'?$(id).getAttribute('aria-pressed')==='true':p.type==='range'?Number($(id).value):$(id).value;
export function readParameters(){
  return {shape:$('shape').value,...Object.fromEntries(Object.entries(descriptors).map(([id,p])=>[id,read(id,p)]))};
}
function updateShape() {
  const shape=shapeById($('shape').value);
  for(const button of document.querySelectorAll('[data-shape-choice]')) button.setAttribute('aria-pressed',String(button.dataset.shapeChoice===shape.id));
  $('shapeDescription').textContent=shape.description||'';
  $('resetEffect').hidden=!Object.keys(shape.parameters).length;
  $('resetEffect').disabled=Object.entries(shape.parameters).every(([id,p])=>read(id,p)===p.default);
  for(const feature of shapes) for(const id of Object.keys(feature.parameters)) {
    $(id).parentElement.hidden=feature.id!==shape.id || !!(feature.parameters[id].when && !$(feature.parameters[id].when).checked);
    const output=$(id).parentElement.querySelector('output');
    if(output) output.value=$(id).value+(feature.parameters[id].unit||'');
  }
}
export function mountShapeControls(container,onChange) {
  const select=document.createElement('select'); select.id='shape'; select.hidden=true;
  const choices=document.createElement('div'); choices.className='effect-choices';
  choices.setAttribute('role','group'); choices.setAttribute('aria-label','Effect');
  for(const feature of shapes) if(!feature.hidden) {
    select.add(new Option(feature.label,feature.id));
    const button=document.createElement('button'); button.type='button';
    button.dataset.shapeChoice=feature.id; button.textContent=feature.label;
    button.addEventListener('click',()=>{select.value=feature.id;updateShape();onChange();});
    choices.append(button);
  }
  const description=document.createElement('p'); description.id='shapeDescription'; description.className='hint';
  const reset=document.createElement('button'); reset.type='button'; reset.id='resetEffect'; reset.className='quiet';
  reset.textContent='Reset effect settings';
  reset.addEventListener('click',()=>{
    for(const [id,p] of Object.entries(shapeById(select.value).parameters)) {
      if(p.type==='checkbox') $(id).checked=p.default;
      else $(id).value=p.default;
    }
    updateShape();onChange();
  });
  container.append(select,choices,description);
  for(const feature of shapes) for(const [id,p] of Object.entries(feature.parameters)){
    const row=document.createElement('label');
    row.className=p.type==='checkbox'?'check':p.type==='range'?'feature-control':'feature-'+p.type;
    const input=document.createElement(p.type==='select'?'select':'input');
    input.id=id;
    if(p.type==='select') {
      for(const [value,text] of Object.entries(p.options)) input.add(new Option(text,value));
    } else input.type=p.type;
    if(p.type==='checkbox') {
      input.checked=p.default;
      row.append(input,p.label);
    } else {
      row.append(p.label+' ');
      if(p.type==='range') {
        row.append(document.createElement('output'));
        input.min=p.min;input.max=p.max;
      }
      input.value=p.default;
      row.append(input);
    }
    container.append(row);
    input.addEventListener('input',()=>{updateShape();onChange();});
  }
  container.append(reset);
  select.addEventListener('change',()=>{updateShape();onChange();});
  updateShape();
}
export function resetParameters(values = {}) {
  $('shape').value=values.shape ?? shapes[0].id;
  for(const [id,p] of Object.entries(descriptors)) {
    const value = values[id] ?? p.default;
    if(p.type==='checkbox') $(id).checked=value;
    else if(p.type==='toggle') $(id).setAttribute('aria-pressed',value);
    else $(id).value=value;
  }
  updateShape();
}
