import {financeTools} from './finance.mjs'
import {getRates} from './rates.mjs'
const analyze=financeTools.find(t=>t.name==='fx_analyze_order')
const {scenarios,...fields}=analyze.inputSchema.properties
const identifier={type:'string',minLength:1,maxLength:64,pattern:"^[\\p{L}\\p{N}][\\p{L}\\p{N}_ .()/（）-]*$"}
const date={type:'string',pattern:'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'}
export const orderSchema={
  type:'object',additionalProperties:false,properties:{
    id:{...identifier,description:'订单或分期唯一编号，如 A001-1'},entity:{...identifier,description:'法人或业务主体代号，建议脱敏'},
    dueDate:{...date,description:'本期交割日 YYYY-MM-DD，分期回款请分行'},...fields
  },required:['id','entity','dueDate',...analyze.inputSchema.required]
}
const list={type:'array',items:orderSchema,minItems:1,maxItems:500,description:'每项是一笔未结清的出口订单或分期。只抵扣该行交割日可用的同币种支出。'}
export const portfolioSchema={type:'object',additionalProperties:false,properties:{
  orders:list,asOf:{...date,description:'用于到期提醒，默认北京时间今天'},warnDays:{type:'integer',minimum:0,maximum:365,description:'到期提前提醒天数，默认 7 天'}
},required:['orders']}
export const watchSchema={type:'object',additionalProperties:false,properties:{
  orders:list, useSaved:{type:'boolean',description:'显式指定 true 查看用户在本地工作台授权共享的在册订单，与 orders 互斥。'},
  warnDays:portfolioSchema.properties.warnDays,offline:{type:'boolean',description:'仅使用历史快照，不发价格预警。'},
  refresh:{type:'boolean',description:'向欧洲央行重新请求日度数据。'}
}}
export const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date())
function stamp(s){
  const t=Date.parse(s)
  if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw Error('日期无效，请核对 '+s)
  return t
}
const quantize=(a,n=2)=>Math.round(a*10**n)/10**n
function addFX(a,b){const sum=Math.round(a*1000)+Math.round(b*1000)
  if(!Number.isSafeInteger(sum))throw Error('同组金额过大，请分批处理')
  return sum/1000
}
export function portfolio({orders,asOf=today(),warnDays=7},quotes){
  const now=stamp(asOf), groups=new Map(),seen=new Set(),alerts=[]
  const rows=orders.map(({entity,id,dueDate,...values})=>{
    const key=[entity,id].join('\0')
    if(seen.has(key))throw Error('订单编号重复 '+entity+' / '+id+'，请为分期添加独立编号')
    seen.add(key)
    if(id.trim()!==id||entity.trim()!==entity)throw Error('编号或主体首尾不能有空格')
    const days=(stamp(dueDate)-now)/86400000
    const price=quotes?.rates.find(q=>q.currency===values.currency.toUpperCase())?.rate
    const rate=price!==undefined?quantize(price,8):null
    let r
    try{r=analyze.run({...values,...(rate?{scenarios:[rate]}:{})})}
    catch(e){throw Error(id+' · '+e.message)}
    const {currency,netExposure,lockedAmount,unhedged,overHedge,additionalHedge,openBreakEvenRate,openTargetRate,sensitivityPerCentCny}=r
    const target=values.targetProfitCny??0, refProfit=rate?r.scenarios[0]?.existingProfitCny??null:null
    const notify=(kind,message)=>alerts.push({id,entity,currency,dueDate,kind,message})
    if(days<=warnDays)notify('due',days<0?'交割日已过 '+(-days)+' 天，需核对回单':days===0?'今日交割，确认外币是否到账':'距离交割还有 '+days+' 天')
    if(overHedge>0)notify('excess','超额锁汇 '+overHedge+' '+currency+'，请复核原合约')
    if(netExposure<0)notify('payable','本期净付汇 '+(-netExposure)+' '+currency+'，需核对资金来源')
    if(quotes&&!rate)notify('missing','缺少该币种参考价，暂停价格预警')
    if(refProfit!==null&&!quotes.stale&&refProfit<target)notify('profit','按日度参考价估算，利润低于目标 '+quantize(target-refProfit)+' 元')
    if(r.stress?.existingProfitCny!=null&&r.stress.existingProfitCny<target)notify('stress','压力情景下利润低于目标 '+quantize(target-r.stress.existingProfitCny)+' 元')
    const month=dueDate.slice(0,7)
    const gk=JSON.stringify([entity,currency,month])
    const g=groups.get(gk)||{entity,currency,month,openReceipts:0,netPayments:0,locked:0,excess:0}
    for(const [k,v] of Object.entries({openReceipts:Math.max(0,unhedged),netPayments:Math.max(0,-netExposure),locked:lockedAmount,excess:overHedge}))g[k]=addFX(g[k],v)
    groups.set(gk,g)
    return {entity,id,dueDate,days,currency,netExposure,lockedAmount,unhedged,overHedge,additionalHedge,openBreakEvenRate,openTargetRate,sensitivityPerCentCny,targetProfitCny:target,referenceRate:rate,referenceProfitCny:refProfit}
  }).sort((a,b)=>a.days-b.days)
  return {asOf,orderCount:rows.length,groups:[...groups.values()],rows,alerts:alerts.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)),
    basis:'按各行已确认的同币种收支测算，按主体、币种和月份汇总。不同交割日的多余锁汇、应付与未锁应收分别列出，不抵销。到期提醒按自然日。参考利润按现有锁汇和参考价估算，不能作为银行成交数字。'}
}
export async function monitor({orders,useSaved=false,warnDays,offline=false,refresh=false},dir){
  let thresholds=[]
  if(useSaved){
    if(orders)throw Error('共享台账与传入订单只能选一个')
    const {snapshot}=await import('./storage.mjs')
    const saved=snapshot(dir)
    if(!saved.share)throw Error('本地台账未授权共享。请在工作台开启共享，或传入脱敏订单 orders。')
    orders=saved.orders
    thresholds=saved.thresholds
  }
  if(!orders?.length)throw Error('请提供 orders 或经授权的非空本地台账')
  const input={orders,warnDays}
  portfolio(input)
  const currencies=[...new Set([...orders.map(o=>o.currency.toUpperCase()),...thresholds.map(t=>t.currency)])]
  let q
  try{q=await getRates({currencies,days:2,offline,refresh,thresholds},dir)}
  catch(e){if(offline&&refresh)throw e
    q={asOf:null,stale:true,rates:[],alerts:[],warnings:[e.message]}}
  return {...portfolio(input,q),pricing:{asOf:q.asOf,stale:q.stale,source:q.source,notice:q.notice,warnings:q.warnings,alerts:q.alerts}}
}
