const $=id=>document.getElementById(id);
const dialog=$('edges'), canvas=$('editor'), cursor=$('cursor');
const ctx=canvas.getContext('2d',{willReadFrequently:true});
let source,save,restore=false,previous=null,history=[];
function mode(value){
  restore=value;
  $('erase').setAttribute('aria-pressed',!restore);
  $('restore').setAttribute('aria-pressed',restore);
}
$('erase').onclick=()=>mode(false);
$('restore').onclick=()=>mode(true);
$('brush').oninput=()=>{
  $('diameter').textContent=$('brush').value+' px';
  cursor.style.width=cursor.style.height=$('brush').value+'px';
};
function stroke(event){
  const r=canvas.getBoundingClientRect(), pad=$('pad').getBoundingClientRect();
  const x=event.clientX-r.left,y=event.clientY-r.top;
  cursor.style.display='block';
  cursor.style.left=(event.clientX-pad.left)+'px';
  cursor.style.top=(event.clientY-pad.top)+'px';
  if(!canvas.hasPointerCapture(event.pointerId))return;
  const radius=Number($('brush').value)/2;
  const start=previous||{x,y};
  const n=Math.max(1,Math.ceil(Math.hypot(x-start.x,y-start.y)/Math.max(.5,radius*.4)));
  ctx.save();
  // Work in CSS pixels so the cursor and the painted area share a coordinate system.
  ctx.scale(canvas.width/r.width,canvas.height/r.height);
  ctx.beginPath();
  for(let i=1;i<=n;i++){
    const u=start.x+(x-start.x)*i/n,v=start.y+(y-start.y)*i/n;
    ctx.moveTo(u+radius,v);ctx.arc(u,v,radius,0,Math.PI*2);
  }
  ctx.clip();
  ctx.clearRect(0,0,r.width,r.height);
  if(restore)ctx.drawImage(source,0,0,r.width,r.height);
  ctx.restore();previous={x,y};
}
canvas.onpointerdown=e=>{
  if(!e.isPrimary)return;
  history.push(ctx.getImageData(0,0,canvas.width,canvas.height));
  if(history.length>6)history.shift();
  $('undo').disabled=false;previous=null;canvas.setPointerCapture(e.pointerId);stroke(e);
};
canvas.onpointermove=e=>{if(e.isPrimary)stroke(e)};
canvas.onpointerleave=()=>cursor.style.display='none';
canvas.onlostpointercapture=()=>{previous=null;cursor.style.display='none'};
$('undo').onclick=()=>{
  if(history.length)ctx.putImageData(history.pop(),0,0);
  $('undo').disabled=!history.length;
};
$('cancel').onclick=()=>dialog.close();
$('apply').onclick=()=>{
  const out=document.createElement('canvas');
  out.width=canvas.width;out.height=canvas.height;out.getContext('2d').drawImage(canvas,0,0);
  try{save(out);dialog.close()}catch(e){$('editor-status').textContent=e.message}
};
dialog.onclose=()=>{history=[];save=null;source=null;canvas.width=1};
export function edit(garment,apply){
  source=garment.original;save=apply;
  canvas.width=garment.canvas.width;canvas.height=garment.canvas.height;
  ctx.drawImage(garment.canvas,0,0);
  $('editor-status').textContent='Drag to adjust the cutout. The circle shows the brush size.';
  $('undo').disabled=true;mode(false);$('brush').oninput();dialog.showModal();
}
