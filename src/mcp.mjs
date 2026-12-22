import { Server,StdioServerTransport,CallToolRequestSchema,ListToolsRequestSchema } from '../vendor/protocol.mjs'
import { catalog,call,version } from './tools.mjs'
export async function serve(){
  const server=new Server({name:'fxguard',version},{capabilities:{tools:{}},
    instructions:'汇盾用于出口企业汇率管理。外汇牌价统一为每 1 外币折人民币，金额按元输入。先核实日期、币种、应付可抵扣性、已锁金额和报价来源。显式说明数据日期、离线状态、成本与假设。工具不执行交易。'})
  server.setRequestHandler(ListToolsRequestSchema,()=>({tools:catalog}))
  server.setRequestHandler(CallToolRequestSchema,async ({params})=>{
    try{
      const value=await call(params.name,params.arguments??{})
      return {content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value}
    }catch(e){return {isError:true,content:[{type:'text',text:e.message}]}}
  })
  await server.connect(new StdioServerTransport())
}
