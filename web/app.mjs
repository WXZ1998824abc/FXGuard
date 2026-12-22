import {importOrders,workbook,report} from './sheet.mjs'
import {mountCalc} from './calcs.mjs'
import {plot} from './ui.mjs'
const $=s=>document.querySelector(s), root=$('#workspace'), dlg=$('#dialog')
const token=location.hash.slice(1)||sessionStorage.getItem('guard')
if(token){sessionStorage.setItem('guard',token);history.replaceState(null,'',location.pathname)}
const html=s=>String(s??'').replace(/[<>"'&]/g,c=>'&#'+c.charCodeAt(0)+';')
const num=(v,n=2)=>v==null?'—':v.toLocaleString('zh-CN',{maximumFractionDigits:n})
const price=(v,c)=>v==null?'—':v.toFixed(c==='JPY'||v<.1?6:4)
const change=v=>v==null?'—':'<span class="delta '+(v<0?'negative':'positive')+'">'+(v>0?'+':'')+v.toFixed(2)+'%</span>'
const text=(sel,t)=>{if($(sel))$(sel).textContent=t}
const names=new Intl.DisplayNames(['zh-CN'],{type:'currency'})
const cn=c=>html(names.of(c))
const date=(add=0)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(Date.now()+add*86400000)
const symbols={USD:'$',GBP:'£',CAD:'C$',HKD:'HK',JPY:'¥',EUR:'€',AUD:'A$',KRW:'₩',INR:'₹'}
const btn=(id,label,css='')=>'<button type="button" id="'+id+'" class="'+css+'">'+label+'</button>'
const table=(cols,rows,css='')=>'<div class="scroll '+css+'"><table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'
const row=(arr,extra='')=>'<tr '+extra+'>'+arr.map(t=>'<td>'+t+'</td>').join('')+'</tr>'
const stats=(obj)=>'<div class="stats">'+Object.entries(obj).map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div>'
const title=(h,p,actions='')=>'<div class="line intro"><div><h1>'+h+'</h1><p class="sub">'+p+'</p></div><div class="actions">'+actions+'</div></div>'
const heading=(h,a='')=>'<div class="head line"><h2>'+h+'</h2><div class="actions">'+a+'</div></div>'
let timer
function notify(t,err=false){const box=$('#message');box.hidden=false;box.textContent=t;box.className=err?'error':'';clearTimeout(timer);timer=setTimeout(()=>box.hidden=true,5000)}
window.addEventListener('unhandledrejection',e=>notify(e.reason.message,true))
async function api(op,v={}){
  const r=await fetch('/api/'+op,{method:'POST',headers:{'content-type':'application/json','x-fxguard':token},body:JSON.stringify(v)})
  const j=await r.json()
  if(!r.ok)throw Error(j.error)
  return j
}
const demo={orders:[
  {id:'EX-1028',entity:'示例贸易',currency:'USD',dueDate:date(5),receivable:1000000,payable:200000,costCny:5200000,targetProfitCny:100000,forwardRate:6.7,stressRate:6.4,budgetRate:6.625},
  {id:'EX-1031',entity:'示例贸易',currency:'EUR',dueDate:date(24),receivable:120000,payable:20000,costCny:685000,targetProfitCny:28000,lockedAmount:80000,lockedRate:7.22,forwardRate:7.19,stressRate:6.95,budgetRate:7.2},
  {id:'EX-1042',entity:'示例制造',currency:'JPY',dueDate:date(42),receivable:3600000,costCny:131000,targetProfitCny:9500,lockedAmount:2000000,lockedRate:.042,forwardRate:.0415,stressRate:.039,budgetRate:.041}
],settlements:[],share:false,thresholds:[],revision:0}
let local,book,catalog,page='home',selected='USD',days=30,market,calc,summary,revision=0,nextAttempt=0
const on=(id,fn)=>{const el=document.getElementById(id);if(el)el.onclick=fn}
const defaults=['USD','EUR','JPY','GBP','HKD']
const isDemo=()=>book===demo
async function commit(patch){
  const n={...book,...patch}
  if(isDemo()){
    if(n.orders.length)await api('fx_portfolio',{orders:n.orders})
    const ids=new Set(n.orders.map(o=>o.entity+'|'+o.id))
    for(const {order:o} of n.settlements)if(ids.has(o.entity+'|'+o.id))throw Error('此订单已结清，请更换编号')
    Object.assign(book,n)
  }else{local=book=await api('save',n)}
  dlg.close()
  await draw()
}
async function switchMode(){
  book=isDemo()?local:demo
  page='home';calc=null;await draw()
}
function download(blob,file){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=(isDemo()?'模拟-':'')+file+'-'+date()+'.xlsx';a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function empty(){
  return '<div class="empty"><h3>添加第一笔出口订单</h3><p>录入收付金额与交割日，即可跟踪未锁敞口、目标利润和到期风险。</p><div class="actions">'+btn('create','新增订单','primary')+btn('upload','导入 Excel')+btn('template','下载模板','link')+'</div></div>'
}
function renderPrices(){
  const grid=$('#quotes');if(!grid||!market)return
  const current=market.rates.find(r=>r.currency===selected)??market.rates[0];selected=current.currency
  const s=selected, list=market.rates, active=list.findIndex(v=>v.currency===s)
  const options=market.available.map(c=>'<option '+(c===s?'selected':'')+' value="'+c+'">'+c+' '+cn(c)+'</option>').join('')
  const watch='<section class="panel watch">'+heading('币种行情','<select id="curr" aria-label="切换币种">'+options+'</select>')+
    table(['货币对','参考价','日涨跌'],list.map((q,i)=>row(['<button class="link pair"><span class="ccy">'+html(symbols[q.currency]??q.currency.slice(0,2))+'</span>'+html(q.currency)+'<span class="unit">/ CNY</span></button>',price(q.rate,q.currency),change(q.changePct)],'class="marketRow '+(i===active?'selected':'')+'" data-ccy="'+q.currency+'"')))+
    '<div class="below line"><small>1 外币折人民币元</small>'+btn('thresholds','预警设置'+(book.thresholds.length?' ('+book.thresholds.length+')':''),'link')+'</div></section>'
  const chart='<section class="panel">'+heading(cn(s)+'兑人民币 <span class="unit">'+s+'/CNY</span>','<div class="ranges">'+[7,30,90].map(n=>'<button class="'+(n===days?'active':'')+'" data-days="'+n+'">'+n+' 日</button>').join('')+'</div>')+
    '<div class="quote"><span class="hero">'+price(current.rate,s)+'</span>'+change(current.changePct)+'</div><div class="chartbox" id="chart"></div>'+
    stats({'区间最低':price(current.low,s),'区间最高':price(current.high,s),'年化波动率':current.annualizedVolatilityPct==null?'—':num(current.annualizedVolatilityPct)+'%'})+'</section>'
  grid.innerHTML=watch+chart
  plot($('#chart'),current,price)
  grid.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{days=Number(b.dataset.days);draw()})
  const pick=c=>{selected=c;renderPrices();grid.querySelector('tr.selected')?.scrollIntoView({block:'nearest'})}
  grid.querySelectorAll('[data-ccy]').forEach(b=>b.onclick=()=>pick(b.dataset.ccy))
  $('#curr').onchange=e=>pick(e.target.value)
  on('thresholds',()=>rule(s))
}
function risk(){
  const list=[...market.alerts,...summary.alerts]
  return '<section class="panel">'+heading('风险提醒 <span class="unit">'+list.length+' 条</span>',page==='home'?btn('goLedger','订单台账 →','link'):'')+
  (list.length?'<div class="warnlines">'+list.map(a=>'<p><span>'+html(a.id?a.dueDate:'日度汇率')+'</span><b>'+html(a.entity)+' '+html(a.id??a.currency)+'</b>'+html(a.message)+'</p>').join('')+'</div>':
  book.orders.length?'<p class="caption muted">当前没有触发的提醒。'+(market.stale?'历史快照不触发价格提醒。':'')+'</p>':empty())+'</section>'
}
function ledger(){
  const s=summary
  const controls=btn('sharing',isDemo()?'示例台账':book.share?'已允许智能体读取':'智能体共享已关闭')+btn('exportList','导出台账')+btn('exportReport','导出风险报告')
  const extra=s.rows.length?'<div class="panel statrow">'+stats({'在册订单':s.rows.length+' 笔','七日内到期及逾期':s.rows.filter(r=>r.days<=7).length+' 笔','超额锁汇':s.rows.filter(r=>r.overHedge>0).length+' 笔'})+'</div>':''
  const out=extra+'<section class="panel">'+heading('未结清订单',s.rows.length?controls:btn('sharing','共享设置'))+
    (!s.rows.length?empty():table(['订单 / 主体','交割日','币种','净敞口','已锁金额','未锁金额','参考利润（元）','操作'],s.rows.map((v,i)=>{
      const action=(k,t)=>'<button data-order="'+i+'" data-task="'+k+'" class="link">'+t+'</button>'
      return row(['<b>'+html(v.id)+'</b><br><small>'+html(v.entity)+'</small>','<span class="'+(v.days<=7?'negative':'')+'">'+v.dueDate+'</span>',v.currency,num(v.netExposure,3),num(v.lockedAmount,3),num(v.unhedged,3),'<span class="'+(v.referenceProfitCny!=null&&v.referenceProfitCny<v.targetProfitCny?'negative':'')+'">'+num(v.referenceProfitCny)+'</span>',[action('edit','编辑'),action('calc','测算'),action('close','结清'),action('delete','移除')].join(' ')])
    }),'tall')+'<p class="muted below">每行对应单个主体的一期收汇，人民币成本不含已抵扣的外币采购。正数为净收汇。参考利润按已有锁汇估算。</p>')+'</section>'
  return out+(s.groups.length?'<section class="panel">'+heading('按主体和交割月汇总',btn('template','下载模板','link'))+table(['主体','月份','币种','未锁应收','需购汇','已锁外币','超额锁汇'],s.groups.map(g=>row([html(g.entity),g.month,g.currency,...[g.openReceipts,g.netPayments,g.locked,g.excess].map(v=>num(v,3))])),'tall')+'</section>'+risk():'')
}
function bind(){
  for(const key of ['add','create'])on(key,()=>edit())
  for(const key of ['import','upload'])on(key,()=>$('#file').click())
  on('template',()=>download(workbook(),'汇盾订单模板'))
  on('exportList',()=>download(workbook(book.orders),'未结清台账'))
  on('exportReport',()=>download(report(summary.rows.map(r=>({...r,asOf:market.asOf,'行情状态':market.stale?'历史快照':'日度参考','风险提醒':summary.alerts.filter(a=>a.entity===r.entity&&a.id===r.id).map(a=>a.message).join(' / ')}))),'敞口报告'))
  on('goLedger',()=>navigate('ledger'))
  on('sharing',sharing)
  on('sync',()=>draw(true))
  root.querySelectorAll('[data-order]').forEach(b=>b.onclick=()=>{
    const r=summary.rows[+b.dataset.order],o=book.orders.find(t=>t.id===r.id&&t.entity===r.entity)
    switch(b.dataset.task){
      case 'calc':return navigate('calc',o)
      case 'edit':return edit(o)
      case 'close':return closeOrder(o,r)
      case 'delete':if(confirm('确认从台账移除 '+o.id+'？这不会取消银行合约。'))return commit({orders:book.orders.filter(x=>x!==o)})
    }
  })
}

async function receipts(v){
  const rows=await Promise.all(v.settlements.map(async s=>({...s,...await api('fx_reconcile',s.receipt)})))
  return title('结汇复盘','实物交割的人民币金额已包含在毛到账中，独立的差额损益仅计一次。',btn('goLedger','前往台账结清','primary'))+'<section class="panel">'+heading('已结清订单',rows.length?btn('report','导出复盘报告'):'')+(!rows.length?'<div class="empty"><h3>还没有结汇回单</h3><p>在订单台账中选择“结清”，填写银行实际到账、费用及预算汇率。</p></div>':table(['订单 / 主体','结清日','币种','本金','综合汇率','人民币净额','预算偏差','实际利润','达标','操作'],rows.map((s,i)=>row([html(s.order.id)+'<br>'+html(s.order.entity),s.date,s.currency,num(s.amount,3),price(s.effectiveRate,s.currency),num(s.netCny),num(s.budgetVarianceCny),num(s.actualProfitCny),s.targetMet?'达标':'差 '+num(s.targetGapCny),'<button class="link" data-undo="'+i+'">撤回结清</button>'])),'tall'))+'</section>'
}
async function draw(refresh=false){
  const rev=++revision
  $('main').classList.toggle('sample',isDemo())
  $('#mode').textContent=isDemo()?'返回我的台账':'查看示例'
  $('#demo').hidden=!isDemo()
  document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page))
  if(page==='calc'){mountCalc(root,{api,catalog,initial:calc,notify});return}
  if(page==='settle'){
    const markup=await receipts(book)
    if(rev!==revision)return
    root.innerHTML=markup
    bind()
    on('report',async()=>download(report(await Promise.all(book.settlements.map(async ({receipt:r,order:o,date})=>{
      const t=await api('fx_reconcile',r)
      return {id:o.id,entity:o.entity,'结清日':date,currency:o.currency,'结汇本金':r.amount,'回单毛到账':r.grossCny,'独立差额':r.derivativeCny||0,'费用':r.feesCny||0,'综合汇率':t.effectiveRate,'净到账':t.netCny,'预算差额':t.budgetVarianceCny,'实际利润':t.actualProfitCny,'目标缺口':t.targetGapCny}
    }))), '结汇复盘'))
    root.querySelectorAll('[data-undo]').forEach(b=>b.onclick=()=>{
      const n=+b.dataset.undo,s=book.settlements[n]
      if(confirm('撤回 '+s.order.id+' 的本机结清记录并恢复至在册台账？'))commit({orders:[...book.orders,s.order],settlements:book.settlements.filter(x=>x!==s)})
    })
    return
  }
  const currencies=[...new Set([...defaults,...book.thresholds.map(t=>t.currency),...(market?.available??[])])]
  // Fetch all available pairs for local switching without transmitting order details to the feed.
  const query={currencies:currencies.slice(0,40),days,refresh,thresholds:book.thresholds}
  const req=async q=>await api('overview',{orders:book.orders,query:q})
  if($('#sync'))$('#sync').disabled=true
  if(!market)root.innerHTML='<p class="intro">正在读取本机行情快照…</p>'
  try{
    const hold=!refresh&&(!market||Date.now()<nextAttempt)
    const res=await req({...query,offline:hold})
    if(rev!==revision)return
    const first=!market
    market=res.market;summary=res.book
    if(!hold)nextAttempt=market.stale?Date.now()+60000:0
    const tag='<span class="state '+(market.stale?'amber':'')+'"><span class="statusdot"></span>'+(market.stale?'历史快照':'日度参考')+'　'+market.asOf+'</span>'
    const sub=tag+'　'+(market.stale?'价格预警暂停，交割提醒仍有效':'ECB 参考价 · 工作台开启时每 30 分钟检查更新')
    const m=page==='home'
    root.innerHTML=title(m?'汇率与敞口':'订单台账',sub,
      btn('sync','刷新行情')+(!m&&book.orders.length?btn('import','导入 Excel'):'')+(book.orders.length||m?btn('add','＋ 新增订单','primary'):''))+
      (m?'<div id="quotes" class="split"></div>'+risk():ledger())+
      (market.warnings.length?'<div class="warning">'+html(market.warnings.join(' '))+'</div>':'')
    if(m)renderPrices()
    bind()
    if(first)await draw()
  }catch(e){
    if(rev!==revision)return
    root.innerHTML=title('未完成刷新',html(e.message),btn('retry','重新载入'))
    on('retry',()=>location.reload())
  }
}
function navigate(next,init=null){page=next;calc=init;window.scrollTo(0,0);draw()}
const label={id:'订单号 / 分期号',entity:'主体',currency:'币种代码',dueDate:'交割日',receivable:'应收外币',payable:'同期应付外币',costCny:'人民币成本',targetProfitCny:'目标利润（元）',lockedAmount:'已锁外币',lockedRate:'已锁汇率',forwardRate:'远期报价',stressRate:'压力汇率',budgetRate:'预算汇率',feesCny:'另计费用（元）',below:'价格下限',above:'价格上限',movePct:'绝对涨跌幅（%）',grossCny:'人民币毛到账',derivativeCny:'独立差额损益（可负）',date:'结清日'}
function fields(keys,vals,required=[]){
  return keys.map(k=>{
    const type=['date','dueDate'].includes(k)?'date':['entity','id','currency'].includes(k)?'text':'number'
    const req=required.includes(k)
    return '<label>'+label[k]+(req?' *':'')+'<input name="'+k+'" type="'+type+'" value="'+html(vals[k])+'" '+(type==='number'?'step="any" '+(k==='derivativeCny'?'':'min="0"'):'')+(req?' required':'')+(k==='currency'?' maxlength="3" minlength="3"':'')+'></label>'
  }).join('')
}
function modal(h,content,ok,send){
  dlg.innerHTML='<form><div class="line modalHead"><h2>'+html(h)+'</h2>'+btn('quit','关闭','link')+'</div>'+content+'<p class="error" id="formError" role="alert"></p><div class="line modalActions">'+btn('cancel','取消')+'<button class="primary" type="submit">'+ok+'</button></div></form>'
  on('quit',()=>dlg.close());on('cancel',()=>dlg.close())
  dlg.querySelector('form').onsubmit=async e=>{
    e.preventDefault()
    const action=dlg.querySelector('[type="submit"]')
    if(action.disabled)return
    action.disabled=true
    try{
      const input={}
      for(const f of dlg.querySelectorAll('input[name],select[name]')){
        const s=f.value.trim()
        if(s)input[f.name]=f.type==='number'?f.valueAsNumber:s
      }
      await send(input)
    }catch(e){text('#formError',e.message)}finally{action.disabled=false}
  }
  dlg.showModal()
}
function edit(o){
  const values=o??{currency:selected,dueDate:date(30)}
  modal(o?'编辑订单':'新增订单','<div class="fields">'+fields(Object.keys(label).slice(0,14),values,['id','entity','currency','dueDate','receivable','costCny'])+'</div><p class="sub">带 * 必填。输入外币原额，汇率为每 1 外币兑人民币。请勿在人民币成本中重复计算同期应付款。远期报价仅用于试算。</p>','保存订单',async val=>{
    val.currency=val.currency.toUpperCase()
    if(val.receivable<=0)throw Error('请填写大于零的应收金额')
    if(!market.available.includes(val.currency)&&!confirm('此币种无法获取 ECB 参考价，只能进行手工测算，是否继续？'))return
    await commit({orders:o?book.orders.map(x=>x===o?val:x):[...book.orders,val]})
    notify('已保存订单 '+val.id)
  })
}
function rule(c){
  const rules=book.thresholds.filter(x=>x.currency!==c)
  const previous=book.thresholds.find(x=>x.currency===c)||{}
  modal(c+'/CNY 价格提醒','<div class="fields">'+fields(['below','above','movePct'],previous)+'</div><p class="disclosure">仅比较 ECB 最新日度参考价。涨跌幅相对上一个公布日。留空全部字段并保存可移除此币种的规则。</p>','保存规则',async args=>{
    if(Object.values(args).some(v=>!(v>0))||args.below>=args.above)throw Error('请填写正数，价格下限应低于上限。')
    await commit({thresholds:Object.keys(args).length?[...rules,{currency:c,...args}]:rules})
  })
}
function sharing(){
  if(isDemo())return notify('示例数据仅存在当前页面，不向智能体共享。')
  modal('本机智能体访问','<p class="disclosure">默认关闭。启用后，已接入此服务的智能体可通过 fx_monitor 读取在册订单的编号、主体、日期、金额和利润测算结果，信息可能进入模型上下文。请优先填写脱敏代号。关闭后不影响手工传入订单的计算。</p>',book.share?'关闭共享':'允许读取',()=>commit({share:!book.share}))
}
function closeOrder(o,r){
  if(r.netExposure<=0||r.overHedge>0)return notify('仅支持正净收汇且未超套的完整结汇，请先核对资金及原合约。',true)
  modal('结清 '+o.id,'<p class="disclosure">本期净额 <b>'+num(r.netExposure,3)+' '+r.currency+'</b>，成本 '+num(o.costCny)+' 元。只录入完整结汇的回单。已在毛到账中体现的远期损益请勿重复填写。</p><div class="fields">'+fields(['date','grossCny','derivativeCny','feesCny','budgetRate'],{...o,date:date()},['date','grossCny','budgetRate'])+'</div>','记录结清',async({date,...rest})=>{
    const receipt={...rest,currency:r.currency,amount:r.netExposure,costCny:o.costCny,targetProfitCny:o.targetProfitCny||0}
    await api('fx_reconcile',receipt)
    await commit({orders:book.orders.filter(x=>x!==o),settlements:[...book.settlements,{date,receipt,order:o}]})
    navigate('settle')
  })
}
$('#file').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;e.target.value=''
  try{
    const imported=await importOrders(f)
    if(!imported.length)throw Error('表格中暂无数据')
    const orders=[...book.orders,...imported]
    await api('fx_portfolio',{orders})
    modal('核对导入内容','<p class="disclosure">将追加 '+imported.length+' 条订单，共 '+orders.length+' 条。请检查前五条的单位及交割日。</p>'+table(['订单','币种','应收','交割日'],imported.slice(0,5).map(o=>row([html(o.id),o.currency,num(o.receivable,3),o.dueDate]))),'确认导入',()=>commit({orders}))
  }catch(e){notify(e.message,true)}
}
on('mode',switchMode)
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>navigate(b.dataset.page))
async function bootstrap(){
  try{
    const data=await api('load')
    catalog=data.catalog
    local=book=data.book
    await draw()
    setInterval(()=>{if(!dlg.open&&['home','ledger'].includes(page))draw()},1800000)
  }catch(e){root.textContent=e.message}
}
bootstrap()
