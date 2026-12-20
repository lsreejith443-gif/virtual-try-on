import http from 'node:http'
import {readFile} from 'node:fs/promises'
const types={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'}
http.createServer(async(req,res)=>{
 const name=req.url.split('?')[0].slice(1)||'index.html'
 const type=types[name.split('.').pop()]
 if(!/^[\w-]+\.(html|js|css|svg)$/.test(name)||!type)return res.writeHead(404).end()
 try{
 const data=await readFile(new URL(name,import.meta.url))
 res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'}).end(data)
 }catch{res.writeHead(404).end()}
}).listen(57941,'127.0.0.1',()=>console.log('http://127.0.0.1:57941'))



