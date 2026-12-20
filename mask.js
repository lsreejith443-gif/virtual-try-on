import {segment} from './ai.js'
self.onmessage=async({data})=>{
 try{
 const c=new OffscreenCanvas(data.width,data.height)
 c.getContext('2d').putImageData(data,0,0)
 const result=await segment(c)
 const pixels=result.getContext('2d').getImageData(0,0,result.width,result.height)
 self.postMessage(pixels,[pixels.data.buffer])
 }catch(e){self.postMessage({error:e.message})}
}
