import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {snapshot,save} from './storage.mjs'
import {dataDir,call,catalog} from './tools.mjs'
import {portfolio} from './portfolio.mjs'
const publicFiles=new Set(['index.html','app.mjs','style.css','zip.mjs','sheet.mjs','ui.mjs','calcs.mjs','icon.svg'])
const mime={html:'text/html; charset=utf-8',css:'text/css',svg:'image/svg+xml',mjs:'text/javascript; charset=utf-8'}
async function body(req){
  if(req.headers['content-type']!=='application/json')throw Error('请求类型错误')
  let n=0,b=[]
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    n+=chunk.length
    if(n>4*1024*1024)throw Error('请求过大')
    b.push(chunk)
  }
  return JSON.parse(Buffer.concat(b).toString())
}
export async function listen({port=0,dir=dataDir}={}){
  const secret=randomBytes(24).toString('hex')
  let origin
  const server=createServer(async(req,res)=>{
    const send=(code,data,type='application/json; charset=utf-8')=>{
      res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'"})
      res.end(type.startsWith('application/json')?JSON.stringify(data):data)
    }
    try{
      if('http://'+req.headers.host!==origin||(req.headers.origin&&req.headers.origin!==origin))return send(403,{error:'仅允许本机同源访问'})
      const path=req.url.slice(1)||'index.html'
      if(req.method==='GET'&&publicFiles.has(path)){
        return send(200,await readFile(new URL('../web/'+path,import.meta.url)),mime[path.split('.').pop()])
      }
      if(req.method!=='POST'||!path.startsWith('api/'))return send(404,{error:'未找到'})
      if(req.headers['x-fxguard']!==secret)return send(403,{error:'此地址需要工作台会话，请从本地启动器重新打开。'})
      const cmd=path.slice(4),args=await body(req)
      if(cmd==='load')return send(200,{book:snapshot(dir),catalog})
      if(cmd==='save'){
        for(const s of args.settlements||[])await call('fx_reconcile',s.receipt)
        return send(200,save(dir,args))
      }
      if(cmd==='overview'){
        const {orders,query}=args
        const base=orders.length?await call('fx_portfolio',{orders}):portfolio({orders:[]})
        const market=await call('fx_rates',query)
        return send(200,{market,book:orders.length?portfolio({orders},market):base})
      }
      return send(200,await call(cmd,args))
    }catch(e){send(400,{error:e.message})}
  })
  await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok)})
  origin='http://127.0.0.1:'+server.address().port
  return {server,url:origin+'/#'+secret}
}
export async function start(argv){
  const {url}=await listen()
  console.log('汇盾已启动。仅限本机使用，关闭此窗口或按 Ctrl+C 停止。\n'+url)
  if(argv.includes('--open')){
    const [cmd,...params]=process.platform==='win32'?['rundll32.exe','url.dll,FileProtocolHandler',url]:process.platform==='darwin'?['open',url]:['xdg-open',url]
    const child=spawn(cmd,params,{detached:true,stdio:'ignore',windowsHide:true})
    child.on('error',()=>console.error('请复制上方网址到本机浏览器。'))
    child.unref()
  }
}
