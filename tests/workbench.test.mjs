import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=await mkdtemp(join(tmpdir(),'fxguard-int-'))
process.env.FXGUARD_HOME=dir
const {listen}=await import('../src/http.mjs')
const {call}=await import('../src/tools.mjs')
const {server,url}=await listen()
const origin=new URL(url).origin, auth=url.split('#')[1]
const send=(path,data={},token=auth,o=origin)=>fetch(origin+'/api/'+path,{method:'POST',headers:{origin:o,'content-type':'application/json','x-fxguard':token},body:JSON.stringify(data)})
const order={id:'A-01',entity:'测试公司',currency:'USD',dueDate:'2027-01-01',receivable:1000000,payable:200000,costCny:5200000,targetProfitCny:100000,budgetRate:6.625}
const receipt={currency:'USD',amount:800000,costCny:5200000,targetProfitCny:100000,budgetRate:6.625,grossCny:5300000,derivativeCny:-4000}
const base={share:false,orders:[order],thresholds:[],settlements:[],revision:0}
test.after(async()=>{await new Promise(ok=>server.close(ok));await rm(dir,{recursive:true,force:true})})
test('only same-origin pages with per-launch credentials can see ledger data',async()=>{
  assert.equal((await send('load',{},'other')).status,403)
  assert.equal((await send('load',{},auth,'https://invalid.example')).status,403)
  assert.equal((await fetch(origin+'/src/http.mjs')).status,404)
  const snap=await(await send('load')).json()
  assert.equal(snap.book.orders.length,0)
  assert.equal(snap.catalog.length,9)
})
test('local storage is opt-in for MCP; no write access over MCP; prevent stale edits',async()=>{
  const persisted=await(await send('save',base)).json()
  assert.equal(persisted.revision,1)
  assert.equal((await send('save',base)).status,400)
  await assert.rejects(call('fx_monitor',{useSaved:true,offline:true}),/未授权/)
  await assert.rejects(call('save',base),/未知工具/)
  const shared=await(await send('save',{...persisted,share:true})).json()
  assert.equal(shared.revision,2)
  const check=await call('fx_monitor',{useSaved:true,offline:true})
  assert.equal(check.rows[0].netExposure,800000)
  assert.equal(check.pricing.stale,true)
  assert.equal((await send('save',{...shared,share:false})).status,200)
  await assert.rejects(call('fx_monitor',{useSaved:true,offline:true}),/未授权/)
})
test('reject duplicate receipts and principal mismatch, remove settled exposure',async()=>{
  const s={...base,revision:3,settlements:[{order,receipt,date:'2027-01-02'}]}
  assert.equal((await send('save',s)).status,400)
  s.orders=[]
  s.settlements[0].receipt.amount=600000
  assert.equal((await send('save',s)).status,400)
  s.settlements[0].receipt.amount=800000
  assert.equal((await send('save',s)).status,200)
  const {book}=await(await send('load')).json()
  assert.equal(book.orders.length,0)
  assert.equal((await call('fx_reconcile',book.settlements[0].receipt)).actualProfitCny,96000)
})
