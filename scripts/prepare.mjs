import {mkdir,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {workbook} from '../web/sheet.mjs'
import {catalog} from '../src/tools.mjs'
const root=fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
await mkdir('examples',{recursive:true})
const sample={id:'EX-1028',entity:'示例贸易',currency:'USD',dueDate:'2027-03-22',receivable:1000000,payable:200000,costCny:5200000,targetProfitCny:100000,budgetRate:6.625,forwardRate:6.7,stressRate:6.4}
for(const [name,rows] of [['订单模板',[]],['模拟订单',[sample]]])await writeFile('examples/'+name+'.xlsx',new Uint8Array(await workbook(rows).arrayBuffer()))
await writeFile('docs/tools.json',JSON.stringify(catalog,null,2)+'\n')
const spec={command:'node',args:['/replace/with/absolute/path/FXGuard/fxguard.mjs','mcp']}
await writeFile('examples/mcp.json',JSON.stringify({mcpServers:{fxguard:spec}},null,2)+'\n')
await writeFile('examples/vscode.mcp.json',JSON.stringify({servers:{fxguard:{type:'stdio',...spec}}},null,2)+'\n')
await writeFile('examples/codex.toml','[mcp_servers.fxguard]\ncommand = "node"\nargs = '+JSON.stringify(spec.args)+'\n')
