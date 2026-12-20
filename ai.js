let pending
export async function segment(c){
 try{
 const {pipeline,RawImage}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0')
 pending??=pipeline('background-removal','onnx-community/ormbg-ONNX',{dtype:'q8',device:'wasm'})
 const pipe=await pending
 const result=await pipe(await RawImage.fromCanvas(c))
 return (Array.isArray(result)?result[0]:result).toCanvas()
 }catch(e){pending=null;throw e}
}
let worker,queue=Promise.resolve(),abort
export function cancelCutout(){
 worker?.terminate();worker=null
 abort?.(Error('Canceled'));abort=null
}
export function cutout(c){
 if(!globalThis.OffscreenCanvas||!globalThis.Worker)return segment(c)
 const job=queue.then(()=>new Promise((resolve,reject)=>{
 worker??=new Worker(new URL('./mask.js',import.meta.url),{type:'module'})
 abort=reject
 worker.onerror=e=>{reject(Error(e.message));cancelCutout()}
 worker.onmessage=({data})=>{
 abort=null
 if(data.error){reject(Error(data.error));cancelCutout();return}
 const img=document.createElement('canvas')
 img.width=data.width;img.height=data.height
 img.getContext('2d').putImageData(data,0,0);resolve(img)
 }
 const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height)
 worker.postMessage(pixels,[pixels.data.buffer])
 }))
 queue=job.catch(()=>{})
 return job
}
