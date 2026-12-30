export function toSVG(scene,width=scene.cols,height=scene.rows) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" preserveAspectRatio="none" viewBox="0 0 '+scene.cols+' '+scene.rows+'">'+
    scene.shapes.map(s=>'<path fill="'+s.color+'" fill-rule="evenodd" d="'+s.d+'"/>').join('')+'</svg>';
}
