import {randomSizes} from '../modules/random-sizes.js';
import {liquid} from '../modules/liquid.js';
import {applyColor} from '../modules/color.js';
import {traceRegions,smoothRegions} from '../modules/smoothing.js';

// Existing controls retain their layout; new shape modules supply their own parameter descriptors.
export const colorFeature={
  id:'color', process:applyColor,
  parameters:{
    mode:{type:'select',default:'original'},
    balance:{type:'checkbox',default:false},
    mix:{type:'range',default:65},
    tint:{type:'color',default:'#e7a879'},
    mono:{type:'toggle',default:false},
    invert:{type:'toggle',default:false}
  }
};
export const shapes=[
  {id:'pixels',label:'Pixels',description:'Classic square or rectangular pixel art.',parameters:{}},
  {id:'smooth',label:'Smooth Shapes',description:'Join matching colors into smooth, vector-ready shapes.',output:'vector',prepare:traceRegions,process:smoothRegions,
   parameters:{smoothing:{label:'Smoothing',type:'range',min:0,max:100,default:100,unit:'%'}}},
  {id:'liquid',label:'Color Blobs',description:'Melt neighboring colors into flowing organic shapes.',output:'raster',prepare:grid=>grid,
   process:(grid,{flow})=>liquid(grid,{flow,blend:0}),
   parameters:{flow:{label:'Flow',type:'range',min:0,max:100,default:80,unit:'%'}}},
  {id:'random-sizes',label:'Random Sizes',description:'Vary cell sizes for a playful mosaic, with optional 3D faces.',output:'vector',prepare:grid=>grid,process:randomSizes,
   parameters:{
     sizeVariation:{label:'Variation',type:'range',min:0,max:100,default:70,unit:'%'},
     sizeSeed:{label:'Seed',type:'range',min:1,max:100,default:1},
     size3D:{label:'3D',type:'checkbox',default:false},
     sizeBorder:{label:'Border',type:'checkbox',default:false},
     sizeBorderColor:{label:'Border color',type:'color',default:'#241925',when:'sizeBorder'},
     sizeDirection:{label:'Direction',type:'select',options:{radial:'Radial',random:'Random',upperLeft:'Upper left'},default:'radial',when:'size3D'},
     sizeDepth:{label:'Depth',type:'range',min:0,max:100,default:50,unit:'%',when:'size3D'}
   }}
];
export const shapeById=id=>shapes.find(shape=>shape.id===id)||shapes[0];
