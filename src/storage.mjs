import { DatabaseSync } from 'node:sqlite'
import {mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {orderSchema,portfolio} from './portfolio.mjs'
import {rateSchema} from './rates.mjs'
import {catalog,schemaCheck} from './tools.mjs'
const reconcile=catalog.find(x=>x.name==='fx_reconcile').inputSchema
const validate=schemaCheck({type:'object',additionalProperties:false,required:['revision','orders','share','thresholds','settlements'],properties:{
  revision:{type:'integer',minimum:0},share:{type:'boolean'},
  orders:{type:'array',maxItems:500,items:orderSchema},thresholds:rateSchema.properties.thresholds,
  settlements:{type:'array',maxItems:2500,items:{type:'object',required:['order','receipt','date'],additionalProperties:false,properties:{
    order:orderSchema,receipt:reconcile,date:{type:'string',pattern:'^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'}
  }}}
}})
const initial=()=>({revision:0,orders:[],share:false,thresholds:[],settlements:[]})
function read(db){
  const r=db.prepare('SELECT revision,payload FROM book WHERE id=1').get()
  return r?{...JSON.parse(r.payload),revision:r.revision}:initial()
}
export function snapshot(dir){
  const file=join(dir,'ledger.db')
  if(!existsSync(file))return initial()
  const db=new DatabaseSync(file,{readOnly:true})
  try{return read(db)}finally{db.close()}
}
export function save(dir,s){
  validate(s)
  portfolio({orders:s.orders})
  const codes=new Set()
  for(const {currency,above,below,movePct} of s.thresholds){
    if(codes.has(currency)||!['below','above','movePct'].some(k=>({above,below,movePct})[k]>0)||below>=above||['CNH','CNY'].includes(currency))throw Error('币种或阈值不正确')
    codes.add(currency)
  }
  const keys=new Set(s.orders.map(o=>JSON.stringify([o.entity,o.id])))
  for(const {order:o,receipt:r,date} of s.settlements){
    const k=JSON.stringify([o.entity,o.id])
    if(keys.has(k))throw Error('订单已存在或已结清 '+o.id)
    keys.add(k)
    if(new Date(date).toISOString().slice(0,10)!==date)throw Error('回单日期无效')
    const a=portfolio({orders:[o]}).rows[0]
    if(r.currency!==o.currency||r.amount!==a.netExposure||r.costCny!==o.costCny||a.overHedge)throw Error('结清币种、本金与成本须匹配订单，请先核实超套情况')
  }
  mkdirSync(dir,{recursive:true,mode:0o700})
  const db=new DatabaseSync(join(dir,'ledger.db'))
  try{
    db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS book(id INTEGER PRIMARY KEY,revision INTEGER,payload TEXT); BEGIN IMMEDIATE')
    const prior=read(db)
    if(prior.revision!==s.revision)throw Error('台账已被其他窗口修改，请刷新后重试')
    db.prepare('INSERT OR REPLACE INTO book VALUES(1,?,?)').run(s.revision+1,JSON.stringify(s))
    db.exec('COMMIT')
    return {...s,revision:s.revision+1}
  }finally{db.close()}
}
