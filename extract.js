let worker;
export function extract(source, progress){
  const small=document.createElement('canvas');
  small.width=small.height=512;
  const ctx=small.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,512,512);ctx.drawImage(source,0,0,512,512);
  const pixels=ctx.getImageData(0,0,512,512).data;
  return new Promise((resolve,reject)=>{
    worker??=new Worker(new URL('cloth.js',import.meta.url));
    const timer=setTimeout(()=>fail('Model timed out'),120000);
    function fail(reason){
      console.warn(reason);clearTimeout(timer);worker?.terminate();worker=null;
      reject(Error('Clothing model unavailable. Check your connection and try again.'));
    }
    worker.onerror=e=>fail(e.message);
    worker.onmessage=({data})=>{
      if(data.status){progress(data.status);return}
      if(data.error){fail(data.error);return}
      clearTimeout(timer);
      try{resolve({...data,canvas:data.empty?null:matte(source,data)})}catch(e){reject(e)}
    };
    worker.postMessage(pixels,[pixels.buffer]);
  });
}

// Upsample the probability field, then refine its uncertain boundary against
// the original photo. Preserve the original color and detail inside the mask.
function matte(source,{alpha,w,h}){
  const W=source.width,H=source.height, out=document.createElement('canvas');
  out.width=W;out.height=H;
  const ctx=out.getContext('2d',{willReadFrequently:true});
  const image=source.getContext('2d').getImageData(0,0,W,H), p=image.data;
  const soft=new Float32Array(W*H);
  for(let y=0;y<H;y++){
    const v=Math.max(0,Math.min(h-1.001,(y+.5)*h/H-.5)), j=Math.floor(v), b=v-j;
    for(let x=0;x<W;x++){
      const u=Math.max(0,Math.min(w-1.001,(x+.5)*w/W-.5)),i=Math.floor(u),a=u-i,k=j*w+i;
      soft[y*W+x]=(1-b)*((1-a)*alpha[k]+a*alpha[k+1])+b*((1-a)*alpha[k+w]+a*alpha[k+w+1]);
    }
  }
  const step=Math.max(1,Math.round(Math.max(W,H)/350));
  for(let i=0;i<soft.length;i++){
    let a=soft[i];
    if(a>.08&&a<.96){
      let sum=0,total=0;
      for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
        const q=i+step*(dx+dy*W);
        if(q<0||q>=soft.length||Math.abs(q%W-i%W)>step*3)continue;
        const diff=(p[4*i]-p[4*q])**2+(p[4*i+1]-p[4*q+1])**2+(p[4*i+2]-p[4*q+2])**2;
        const weight=1/(1+diff/450)/(1+.08*(dx*dx+dy*dy));
        total+=weight;sum+=weight*soft[q];
      }
      a=.22*a+.78*sum/total;
    }
    p[4*i+3]*=Math.min(1,Math.max(0,(a-.43)*4.5));
  }
  ctx.putImageData(image,0,0);
  return out;
}
