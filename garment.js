// Preserve authored PNG edges. Only refine masks generated from opaque images.
export function transparent(canvas) {
  const data = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  let clear = 0;
  for (let i=3; i<data.length; i+=4) if (data[i]<12) clear++;
  return clear > data.length / 400;
}

export function refine(canvas, source) {
  const {width:w,height:h} = canvas;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.getImageData(0,0,w,h);
  const data = pixels.data;
  const raw = source.getContext('2d').getImageData(0,0,source.width,source.height).data;
  const corners = [0,source.width-1,source.width*(source.height-1),source.width*source.height-1];
  const bg = [0,1,2].map(k=>corners.reduce((sum,p)=>sum+raw[4*p+k]/4,0));
  const flat = corners.every(p=>bg.every((v,k)=>Math.abs(raw[4*p+k]-v)<12));
  // Remove faint fringes while retaining partial coverage along the contour.
  for(let i=0;i<data.length;i+=4){
    const a=data[i+3]/255;
    if(a===0 || a===1) continue;
    if(flat && a>.08){
      for(let k=0;k<3;k++){
        const unblended=(data[i+k]-bg[k]*(1-a))/a;
        data[i+k]+=.55*(unblended-data[i+k]);
      }
    }
    data[i+3]=255*Math.max(0,Math.min(1,(a-.055)/.9));
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}

export function computeAnchors(canvas) {
  const {width:w,height:h}=canvas;
  const data=canvas.getContext('2d').getImageData(0,0,w,h).data;
  const rows=[];
  for(let y=0;y<h;y++){
    let count=0,l=w,r=0;
    for(let x=0;x<w;x++){
      if(data[4*(y*w+x)+3]<100)continue;
      count++;l=Math.min(x,l);r=x;
    }
    if(count>=Math.max(3,w*.012))rows.push({y,l,r,width:r-l+1});
  }
  if(rows.length<8)throw Error('The cutout is empty. Try a contrasting background.');
  const top=rows[0].y, height=rows.at(-1).y-top+1;
  function band(from,to){
    const group=rows.filter(row=>row.y>=top+height*from && row.y<=top+height*to);
    group.sort((a,b)=>a.width-b.width);
    return group[Math.floor(group.length/2)]||rows[Math.floor(rows.length*from)];
  }
  // Ignore the skirt and sleeve tips when estimating the shoulder seam.
  const upper=band(.035,.105), middle=band(.19,.37),chest=band(.12,.22);
  const centers=[upper,middle,chest].map(row=>(row.l+row.r)/2).sort((a,b)=>a-b);
  const center=centers[1];
  // A narrow waist is normal on a dress. Cap the span once for wide
  // sleeves instead of reducing both dimensions for a fitted waist.
  // A slim neck or strap on the first few rows must not magnify the entire item.
  const shoulderWidth=Math.min(Math.max(upper.width*.94,chest.width*.71,middle.width*.8),middle.width*1.44);
  const y=top+Math.min(height*.075,shoulderWidth*.115);
  if(shoulderWidth<4)throw Error('Could not locate the shoulder seams.');
  return {center,y,shoulderWidth,hipY:y+shoulderWidth*1.38,hem:top+height,torso:middle.width};
}
