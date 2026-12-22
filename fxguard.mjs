#!/usr/bin/env node
import {call,catalog} from './src/tools.mjs'
import {readFile} from 'node:fs/promises'
const [mode='mcp',name,body]=process.argv.slice(2)
async function run(){
  if(mode==='mcp')return (await import('./src/mcp.mjs')).serve()
  if(mode==='ui')return (await import('./src/http.mjs')).start(process.argv.slice(3))
  if(mode==='list')return catalog
  if(mode==='call'){
    const json=body==='-'?await new Promise((res,rej)=>{let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',d=>s+=d).on('end',()=>res(s)).on('error',rej)}):
      body?.startsWith('@')?await readFile(body.slice(1),'utf8'):body??'{}'
    return call(name,JSON.parse(json.replace(/^\uFEFF/,'')))
  }
  return {usage:['node fxguard.mjs mcp','node fxguard.mjs ui --open','node fxguard.mjs list','node fxguard.mjs call fx_analyze_order @examples/order.json','node fxguard.mjs call fx_rates']}
}
try{const result=await run();if(result!==undefined)console.log(JSON.stringify(result,null,2))}
catch(e){console.error(JSON.stringify({error:e.message}));process.exitCode=1}
