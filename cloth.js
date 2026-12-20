// Separate the upper garment from a wearer. Source pixels never leave this worker.
const cdn='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const weights='https://huggingface.co/Xenova/segformer_b2_clothes/resolve/cb6ac44e641faa309f29561c1afe08d87ef52631/onnx/model_quantized.onnx';
let model;
async function load(){
  importScripts(cdn+'ort.wasm.min.js');
  ort.env.wasm.wasmPaths=cdn;
  ort.env.wasm.numThreads=1;
  const response=await fetch(weights);
  if(!response.ok)throw Error('Could not download the clothing model.');
  return ort.InferenceSession.create(await response.arrayBuffer(),{executionProviders:['wasm']});
}

function mask(logits){
  const [,classes,h,w]=logits.dims, n=w*h, score=logits.data;
  if(classes!==18)throw Error('Unexpected clothing model output.');
  // Compare clothing against every other class, including face, legs and arms.
  const confidence=new Float32Array(n), labels=new Uint8Array(n);
  let skin=0;
  for(let i=0;i<n;i++){
    let best=-Infinity, other=0;
    for(let j=0;j<classes;j++){
      if(j===4||j===7)continue;
      if(score[j*n+i]>best){best=score[j*n+i];other=j}
    }
    const dress=score[7*n+i],top=score[4*n+i];
    confidence[i]=Math.max(dress,top)-best;
    if(confidence[i]>0)labels[i]=dress>top?7:4;
    else if([2,11,12,13,14,15].includes(other))skin++;
  }
  // Find the dominant connected piece; discard detached false positives.
  const seen=new Uint8Array(n);
  let main=[];
  for(let i=0;i<n;i++){
    if(!labels[i]||seen[i])continue;
    const queue=[i];seen[i]=1;
    for(let k=0;k<queue.length;k++){
      const p=queue[k];
      for(const q of [p-w,p+w,p%w?p-1:-1,(p+1)%w?p+1:-1]){
        if(labels[q]&&!seen[q]){seen[q]=1;queue.push(q)}
      }
    }
    if(queue.length>main.length)main=queue;
  }
  if(main.length<n*.012)return {empty:true,wearer:skin>n*.005};
  const keep=new Uint8Array(n);
  for(const i of main)keep[i]=1;
  const alpha=new Float32Array(n);
  for(let i=0;i<n;i++){
    alpha[i]=labels[i]&&!keep[i]?0:1/(1+Math.exp(-confidence[i]*1.6));
  }
  return {alpha,w,h,wearer:skin>n*.005};
}

self.onmessage=async({data})=>{
  try{
    if(!model){postMessage({status:'Loading the clothing model…'});model=await load()}
    postMessage({status:'Separating fabric from the photo…'});
    const plane=512*512, input=new Float32Array(3*plane);
    for(let c=0;c<3;c++){
      const mean=[.485,.456,.406][c],std=[.229,.224,.225][c];
      for(let i=0;i<plane;i++)input[c*plane+i]=(data[4*i+c]/255-mean)/std;
    }
    const result=await model.run({[model.inputNames[0]]:new ort.Tensor('float32',input,[1,3,512,512])});
    postMessage(mask(result[model.outputNames[0]]));
  }catch(e){postMessage({error:String(e.message)})}
};
