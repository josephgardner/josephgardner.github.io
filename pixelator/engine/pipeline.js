import {colorFeature,shapeById} from './registry.js';
import {applyEdits,usedColors} from './document.js';

// One bounded cache entry per stage. Identity keys carry dependency revisions.
export function createEngine(sampleImage) {
  const cache=new Map(), counts={};
  function stage(id,keys,compute) {
    const last=cache.get(id);
    if(last&&keys.length===last.keys.length&&keys.every((key,i)=>Object.is(key,last.keys[i]))) return last.value;
    const value=compute();
    cache.set(id,{keys,value}); counts[id]=(counts[id]||0)+1;
    return value;
  }
  return {
    clear(){cache.clear();},
    stats(){return {...counts};},
    run({source,cols,rows,params,edits,editRevision}) {
      const sampled=stage('sample',[source,cols,rows],()=>sampleImage(source,cols,rows));
      const relevant={mode:params.mode,mono:params.mono,invert:params.invert};
      if(params.mode==='palette') Object.assign(relevant,{palette:params.palette,balance:params.balance,mix:params.balance?params.mix:0});
      if(params.mode==='tint') relevant.tint=params.tint;
      const colored=stage('color',[sampled,JSON.stringify(relevant)],()=>colorFeature.process(sampled,params));
      const grid=stage('edits',[colored,editRevision],()=>applyEdits(colored,edits));
      const used=stage('usedColors',[grid],()=>usedColors(grid));
      const shape=shapeById(params.shape);
      if(!shape.process) return {grid,usedColors:used,scene:null};
      const regions=stage('regions',[grid,shape.id],()=>shape.prepare(grid));
      const settings=Object.fromEntries(Object.keys(shape.parameters).map(key=>[key,params[key]]));
      const scene=stage('geometry',[regions,shape.id,JSON.stringify(settings)],()=>shape.process(regions,settings));
      return {grid,usedColors:used,scene:shape.output==='vector'?scene:null,raster:shape.output==='raster'?scene:null};
    }
  };
}
