import {homedir} from 'node:os'
import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {Ajv} from '../vendor/protocol.mjs'
import {financeTools} from './finance.mjs'
import {rateSchema,getRates} from './rates.mjs'
import {portfolio,portfolioSchema,monitor,watchSchema} from './portfolio.mjs'
export const dataDir=resolve(process.env.FXGUARD_HOME||join(homedir(),'.fxguard'))
export const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
const ajv=new Ajv({strict:false,ownProperties:true,allErrors:false,unicodeRegExp:true})
export const schemaCheck=schema=>{
  const validate=ajv.compile(schema)
  return input=>{
    if(!validate(input)){
      const err=validate.errors[0]
      throw Error('参数校验失败 '+err.instancePath+' '+(err.params.missingProperty||err.params.additionalProperty||'')+' '+err.message)
    }
  }
}
const tools=[
  {name:'fx_status',description:'检查汇盾外汇结算与套保工具版本和能力。无需参数，无网络请求。',inputSchema:{type:'object',properties:{},additionalProperties:false},run:()=>({
    name:'FXGuard 汇盾',version,tools:catalog.map(t=>t.name),quote:'1 外币兑人民币元，金额用元，比例 0 到 1，涨跌带 Pct 的字段为百分数。',
    policy:'仅风险管理与试算，无下单或支付功能。ECB 日度数据仅供参考。缺少报价请询价，禁止编造银行成交价。'
  })},
  {name:'fx_rates',description:'获取 ECB 日度参考价、最近 1–90 日历史、波动率与自定阈值预警。非盘中价格，stale 为真时仅可作历史分析。',inputSchema:rateSchema,run:i=>getRates(i,dataDir)},
  ...financeTools,
  {name:'fx_portfolio',description:'按法人、币种、月份汇总出口分期台账，检查重复、超额锁汇、压力缺口与到期日。不读取文件。',inputSchema:portfolioSchema,run:i=>portfolio(i)},
  {name:'fx_monitor',description:'检查订单利润及到期风险。传入 orders 或在用户明确要求检查已授权的本机台账时传 useSaved:true。只向 ECB 请求公共日表。',inputSchema:watchSchema,run:i=>monitor(i,dataDir)}
]
export const catalog=tools.map(({run,...t})=>({...t,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:['fx_rates','fx_monitor'].includes(t.name)}}))
const handlers=new Map(tools.map(t=>[t.name,{run:t.run,check:schemaCheck(t.inputSchema)}]))
export async function call(name,input={}){
  const item=handlers.get(name)
  if(!item)throw Error('未知工具，请使用 list 查询可用工具')
  item.check(input)
  return await item.run(input)
}
