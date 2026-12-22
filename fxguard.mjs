#!/usr/bin/env node
import {call,catalog,version} from './src/tools.mjs'
import {readFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const [mode='mcp',name,body]=process.argv.slice(2)
const targets=['codex','workbuddy','desktop','web','dsh-desktop','dsh-web']
const help=[
  'FXGuard '+version+' | 汇盾',
  '  fxguard doctor                    Offline MCP self-test / 离线自检',
  '  fxguard install <target> [...]    Register / 接入',
  '  fxguard check <target> [...]      Inspect / 检查配置',
  '  fxguard verify <target> [...]     Test via MCP / 验证调用',
  '  fxguard uninstall <target> [...]  Deregister / 解除接入',
  '  Targets / 客户端  codex | workbuddy | desktop (DSH) | web (DSH)',
  '  fxguard config <target|vscode|mcp>   Print manual configuration / 输出手动配置',
  '  fxguard ui --open | mcp | list | call <tool> [@file.json|-|JSON]',
  '  ZIP users / 解压版  fxguard → node fxguard.mjs'
].join('\n')
function script(file,args){
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./scripts/'+file,import.meta.url)),...args],
    {stdio:'inherit',shell:false,windowsHide:true})
  if(result.error)throw result.error
  process.exitCode=result.status??1
}
function config(target){
  const command=process.execPath,args=[fileURLToPath(import.meta.url),'mcp']
  const item={command,args}
  if(target==='codex')return '[mcp_servers.fxguard]\ncommand = '+JSON.stringify(command)+'\nargs = '+JSON.stringify(args)
  if(['workbuddy','mcp'].includes(target))return JSON.stringify({mcpServers:{fxguard:{...item,env:{}}}},null,2)
  if(target==='vscode')return JSON.stringify({servers:{fxguard:{type:'stdio',...item}}},null,2)
  if(['desktop','web','dsh-desktop','dsh-web'].includes(target)){
    return ['- insert:', '    - id: mcp-fxguard', '      name: "@deepseek-ai/dsh-mcp-client"',
      '      config:', '        serverName: fxguard', '        transport: stdio',
      '        command: '+JSON.stringify(command),'        args: '+JSON.stringify(args)].join('\n')
  }
  throw Error(help)
}
async function run(){
  if(['-v','--version','version'].includes(mode))return console.log(version)
  if(['-h','--help','help'].includes(mode))return console.log(help)
  if(mode==='doctor')return script('verify-clients.mjs',['self'])
  if(mode==='config')return console.log(config(name))
  if(['install','uninstall','check','verify'].includes(mode)){
    const clients=process.argv.slice(3)
    if(!clients.length||clients.some(t=>!targets.includes(t)))throw Error(help)
    if(mode==='verify')return script('verify-clients.mjs',clients)
    return script('connect.mjs',[{install:'--apply',uninstall:'--remove',check:'--check'}[mode],...clients])
  }
  if(mode==='mcp')return (await import('./src/mcp.mjs')).serve()
  if(mode==='ui')return (await import('./src/http.mjs')).start(process.argv.slice(3))
  if(mode==='list')return catalog
  if(mode==='call'){
    const json=body==='-'?await new Promise((res,rej)=>{let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',d=>s+=d).on('end',()=>res(s)).on('error',rej)}):
      body?.startsWith('@')?await readFile(body.slice(1),'utf8'):body??'{}'
    return call(name,JSON.parse(json.replace(/^\uFEFF/,'')))
  }
  throw Error(help)
}
try{const result=await run();if(result!==undefined)console.log(JSON.stringify(result,null,2))}
catch(e){console.error(JSON.stringify({error:e.message}));process.exitCode=1}
