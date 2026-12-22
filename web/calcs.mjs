// The form is a view over the same five schemas used by MCP and the CLI.
// Only schema fields are sent for calculation. No ledger edits or local storage.
const modes = [
  {
    name:'fx_analyze_order', tab:'订单测算', heading:'收付款与锁汇条件',
    help:'先抵扣本期可用的同币种采购款。填写压力汇率和银行远期价，估算达到利润目标需要锁定的金额。',
    fields:['currency','budgetRate','receivable','payable','costCny','targetProfitCny','lockedAmount','lockedRate','stressRate','forwardRate','feesCny','scenarios'],
    sample:{currency:'USD',receivable:1000000,payable:200000,costCny:5200000,targetProfitCny:100000,budgetRate:6.625,forwardRate:6.7,stressRate:6.4,scenarios:[6.4,6.7,7]}
  },
  {
    name:'fx_plan_roll', tab:'展期', heading:'原合约与延期回款',
    help:'先核对原交割日的外币缺口。近端购汇价和远端结汇价可先留空，取得银行报价后再计算调整金额。',
    fields:['currency','delayDays','contractAmount','contractRate','received','payable','availableFx','delayedAmount','nearRate','farRate','feesCny'],
    sample:{currency:'USD',contractAmount:600000,contractRate:6.7,received:600000,payable:200000,delayedAmount:400000,delayDays:30,nearRate:6.6,farRate:6.58}
  },
  {
    name:'fx_swap', tab:'掉期', heading:'近远端兑换条件',
    help:'从企业角度选择方向。两次兑换的外币本金相同，请分别填写两端银行报价，不能直接填掉期点数。',
    fields:['currency','amount','direction','nearRate','farRate','feesCny'],
    sample:{currency:'USD',amount:200000,direction:'sell_buy',nearRate:6.6,farRate:6.58}
  },
  {
    name:'fx_put_option', tab:'买入期权', heading:'外汇看跌期权',
    help:'比较普通欧式看跌期权与即期、远期结汇。请填写整笔人民币期权费，放弃行权仍需计入费用。',
    fields:['currency','amount','strikeRate','premiumCny','forwardRate','feesCny','scenarios'],
    sample:{currency:'USD',amount:800000,strikeRate:6.6,premiumCny:40000,forwardRate:6.7,scenarios:[6.4,6.6,6.7,7]}
  },
  {
    name:'fx_reconcile', tab:'回单复盘', heading:'已结汇回单试算',
    help:'填写同一批已结汇净本金及人民币到账额。实物交割已含在回单中的损益无需再填。这里的试算不会结清台账。',
    fields:['currency','amount','grossCny','derivativeCny','feesCny','costCny','budgetRate','targetProfitCny'],
    sample:{currency:'USD',amount:800000,grossCny:5300000,derivativeCny:-4000,costCny:5200000,budgetRate:6.625,targetProfitCny:100000}
  }
];

const labels = {
  currency:'外币代码', budgetRate:'预算汇率', receivable:'应收外币', payable:'本期应付外币', costCny:'人民币成本',
  targetProfitCny:'目标利润', lockedAmount:'已锁外币', lockedRate:'已锁汇率', stressRate:'压力汇率',
  forwardRate:'远期结汇价', feesCny:'另计费用', scenarios:'到期汇率情景', delayDays:'延期天数',
  contractAmount:'原合约待交割额', contractRate:'原合约汇率', received:'已收到外币', availableFx:'其他可用外币',
  delayedAmount:'确认延期金额', nearRate:'近端汇率', farRate:'远端汇率', amount:'外币本金',
  direction:'企业兑换方向', strikeRate:'执行汇率', premiumCny:'期权费总额', grossCny:'结汇毛到账', derivativeCny:'独立差额损益'
};
const directions = {buy_sell:'近端购汇，远端结汇',sell_buy:'近端结汇，远端购汇'};
const fxFields = new Set(['receivable','payable','lockedAmount','contractAmount','received','availableFx','delayedAmount','amount']);
const decimal = (min,max) => new Intl.NumberFormat('zh-CN',{minimumFractionDigits:min,maximumFractionDigits:max});
const cash = decimal(2,2), fx = decimal(0,3), rate = decimal(4,8);
const percent = new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:6});
const number = (n,fmt=cash) => Number.isFinite(n) ? fmt.format(n) : '—';
function el(tag,cls,text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function button(text,action,cls='') {
  const b=el('button',cls,text);
  b.type='button';
  b.addEventListener('click',action);
  return b;
}
function table(headers,rows) {
  const wrap=el('div','scroll'), grid=el('table'), head=el('thead'), body=el('tbody'), tr=el('tr');
  for (const name of headers) {
    const th=el('th','',name);
    th.scope='col';
    tr.append(th);
  }
  head.append(tr);
  for (const row of rows) {
    const line=el('tr');
    for (const value of row) line.append(el('td',String(value).startsWith('-')?'negative':'',value));
    body.append(line);
  }
  grid.append(head,body);
  wrap.append(grid);
  return wrap;
}

function showResult(panel,name,r) {
  const c=r.currency;
  const foreign=n=>number(n,fx), price=n=>number(n,rate), yuan=n=>number(n);
  const top=el('div','result'), list=el('dl');
  const main=(label,value,loss=false)=>{
    const strong=el('strong','',value);
    if (loss) strong.style.color='var(--loss)';
    top.append(el('span','',label),strong);
  };
  const item=(title,value)=>{
    const dd=el('dd',String(value).startsWith('-')?'negative':'',value);
    dd.style.overflowWrap='anywhere';
    list.append(el('dt','',title),dd);
  };
  const money=(label,value)=>item(label+'（元）',yuan(value));
  const amount=(label,value)=>item(label+'（'+c+'）',foreign(value));
  const grid=[];
  if (name==='fx_analyze_order') {
    if (r.overHedge>0) main('超额锁汇（'+c+'）',foreign(r.overHedge),true);
    else if (r.requiredHedge==null) main('净敞口（'+c+'）',foreign(r.netExposure),r.netExposure<0);
    else main('压力情景最低锁汇总额（'+c+'）',foreign(r.requiredHedge));
    if (r.requiredHedge!=null || r.overHedge>0) amount('净敞口',r.netExposure);
    amount('已锁金额',r.lockedAmount);
    amount('未锁净额',r.unhedged);
    if (r.requiredHedge!=null) {
      amount('需新增锁汇',r.additionalHedge);
      item('目标锁汇比例',number(r.requiredHedgeRatio,percent));
    }
    item('未套保保本汇率',price(r.breakEvenRate));
    item('未套保目标汇率',price(r.targetRate));
    if (r.lockedAmount>0 && r.unhedged>0) {
      item('剩余部分保本汇率',price(r.openBreakEvenRate));
      item('剩余部分目标汇率',price(r.openTargetRate));
    }
    if (r.budgetProfitCny!=null) money('预算利润',r.budgetProfitCny);
    if (r.sensitivityPerCentCny!=null) money('每跌 0.01 少收',r.sensitivityPerCentCny);
    if (r.stress?.plannedProfitCny!=null) money('压力情景方案利润',r.stress.plannedProfitCny);
    if (r.scenarios.length) {
      grid.push(el('h3','pad','不同情景的订单利润（人民币元）'),
        table(['到期汇率','不锁汇','现有合约','目标方案','全额锁汇'],r.scenarios.map(s=>[
          price(s.rate),yuan(s.unhedgedProfitCny),yuan(s.existingProfitCny),yuan(s.plannedProfitCny),yuan(s.fullHedgeProfitCny)
        ])));
    }
  } else if (name==='fx_plan_roll') {
    main('原交割日外币缺口（'+c+'）',foreign(r.shortfall),r.shortfall>0);
    amount('可按期交割',r.deliverable);
    amount('拟展期金额',r.rollAmount);
    amount('延期款中未匹配金额',r.remainingDelayed);
    if (r.paymentGap) amount('另需补足的付款',r.paymentGap);
    if (r.uncoveredShortfall) amount('尚未覆盖的缺口',r.uncoveredShortfall);
    if (r.quotePending) item('银行报价','待询价');
    if (r.adjustmentCny!=null) {
      money('展期部分原合同收入',r.originalPortionCny);
      money('近端购汇支出',r.nearCashCny);
      money('近端交割净额',r.nearNetCny);
      money('远端结汇收入',r.farCashCny);
      money('两期合计净收入',r.rolledCny);
      item('调整后综合汇率',price(r.adjustedRate));
      money('较原合同增减',r.adjustmentCny);
    }
  } else if (name==='fx_swap') {
    main('两端人民币净现金流（元）',yuan(r.netCashCny),r.netCashCny<0);
    item('兑换方向',directions[r.direction]);
    item('远端汇率减近端汇率',price(r.rateDifference));
    grid.push(table(['交割时点',c+' 收付','人民币收付（元）'],[
      ['近端',foreign(r.nearFx),yuan(r.nearCashCny)],['远端',foreign(r.farFx),yuan(r.farCashCny)]
    ]));
  } else if (name==='fx_put_option') {
    main('扣除期权费后的保底汇率',price(r.floorRate),r.floorRate<0);
    money('保底净收入',r.floorCashCny);
    grid.push(el('h3','pad','到期净收入比较（人民币元）'),
      table(['到期汇率','是否行权','即期','买入看跌期权','远期'],r.scenarios.map(s=>[
        price(s.rate),s.exercise?'行权':'放弃',yuan(s.spotCny),yuan(s.putCny),yuan(s.forwardCny)
      ])));
  } else {
    main('实际利润（元）',yuan(r.actualProfitCny),r.actualProfitCny<0);
    item('利润目标',r.targetMet?'已达标':'未达标');
    money('距离目标',r.targetGapCny);
    money('净结汇收入',r.netCny);
    item('实际综合汇率',price(r.effectiveRate));
    money('预算结汇收入',r.budgetCny);
    money('相对预算增减',r.budgetVarianceCny);
  }
  panel.replaceChildren(top,...r.alerts.map(a=>el('p','warning',a)),list,...grid,el('p','sub',r.basis));
}

function makePane(mode,schema,initial,api,notify) {
  const order=mode.name==='fx_analyze_order' && initial?.currency ? initial : null;
  const pane=el('div','calc'), form=el('form','panel'), output=el('section','panel results');
  form.autocomplete='off';
  output.setAttribute('aria-label','试算结果');
  const head=el('div','head'), title=el('div','line'), badge=el('span','state amber');
  title.append(el('h2','',mode.heading),badge);
  const origin=el('p','sub');
  if (order) origin.textContent=[order.entity,order.id,order.dueDate].filter(Boolean).join('　');
  head.append(title,origin,el('p','sub',mode.help));
  const body=el('div','pad'), fields=el('div','fields'), error=el('p','error');
  error.setAttribute('role','alert');
  const entries=new Map(), units=[];
  for (const key of mode.fields) {
    const spec=schema.properties[key], required=schema.required.includes(key);
    const wide=spec.enum || spec.type==='array';
    const label=el('label',wide?'wide':'');
    label.title=spec.description;
    const unit=el('span','unit',key.endsWith('Cny')?'（元）':key==='delayDays'?'（天）':'');
    if (fxFields.has(key)) units.push(unit);
    label.append(labels[key],unit,required?' *':'');
    const input=el(spec.enum?'select':'input');
    input.name=key;
    input.required=required;
    input.setAttribute('aria-description',spec.description);
    if (spec.enum) {
      input.append(new Option('选择方向',''),...spec.enum.map(k=>new Option(directions[k],k)));
    } else if (spec.type==='array') {
      input.placeholder='用逗号分隔，如 6.40, 6.70, 7.00';
      input.maxLength=850;
    } else if (key==='currency') {
      input.placeholder='例如 USD';
      input.maxLength=3;
      input.pattern='[A-Za-z]{3}';
      input.autocapitalize='characters';
      input.setAttribute('list','calc-currencies');
    } else {
      input.type='number';
      input.min=spec.minimum;
      input.max=spec.maximum;
      input.step=spec.type==='integer'?'1':'any';
      if (!required) input.placeholder=spec.minimum===0?'默认 0':'选填';
      if (key==='derivativeCny') input.placeholder='亏损填负数';
    }
    entries.set(key,input);
    label.append(input);
    fields.append(label);
  }
  const actions=el('div','actions'), submit=el('button','primary','开始测算');
  submit.type='submit';
  if (order) actions.append(button('还原订单',()=>load(order,'台账订单')));
  actions.append(button('重置示例',()=>load(mode.sample,'示例参数')),button('清空',()=>load({},'手动输入',false)),submit);
  body.append(fields,el('p','sub','* 为必填项。汇率填写每 1 单位外币折合的人民币元数。'),error,actions);
  form.append(head,body);
  pane.append(form,output);
  let version=0;
  function edit(source='已修改') {
    ++version;
    submit.disabled=false;
    error.textContent='';
    badge.textContent=source;
    badge.className=source==='示例参数'?'state amber':'state';
    if(source!=='已修改') origin.hidden=!order || source!=='台账订单';
    const curr=entries.get('currency').value.trim().toUpperCase();
    for(const unit of units) unit.textContent=/^[A-Z]{3}$/.test(curr)?'（'+curr+'）':'';
    output.replaceChildren(el('p','empty muted','核对参数后点击“开始测算”，结果将在这里显示。'));
  }
  function read() {
    const data={};
    for(const [key,input] of entries) {
      const raw=input.value.trim();
      if (!raw) continue;
      if (key==='currency') data[key]=raw.toUpperCase();
      else if (key==='scenarios') {
        const parts=raw.split(/[,，、;；\s]+/);
        if (parts.length>50 || parts.some(s=>!/^(\d+\.?\d*|\.\d+)$/.test(s) || !(Number(s)>0))) {
          throw new Error('到期汇率情景应为 1 至 50 个正数，请用逗号分隔。');
        }
        data[key]=parts.map(Number);
      } else data[key]=input.type==='number'?input.valueAsNumber:raw;
    }
    if (data.lockedAmount>0 && !data.lockedRate && data.lockedAmount<=data.receivable-(data.payable||0)) {
      throw new Error('请补充已锁汇率，以计算现有远期合约的结汇金额。');
    }
    return data;
  }
  async function calculate() {
    const task=++version;
    submit.disabled=true;
    error.textContent='';
    output.replaceChildren(el('p','empty muted','正在测算…'));
    try {
      const result=await api(mode.name,read());
      if(task===version) showResult(output,mode.name,result);
    } catch(e) {
      if(task!==version) return;
      const message=String(e.message||e).replace(/[a-zA-Z]+/g,k=>Object.hasOwn(labels,k)?labels[k]:k);
      error.textContent=message;
      output.replaceChildren(el('p','empty muted','请修正参数后重新测算。'));
      if(pane.isConnected) notify?.('请检查测算参数',true);
    } finally {
      if(task===version) submit.disabled=false;
    }
  }
  function load(source,label,run=true) {
    for (const [key,input] of entries) {
      const value=source[key];
      input.value=Array.isArray(value)?value.join(', '):value??'';
    }
    edit(label);
    if (run) calculate();
    else entries.get('currency').focus();
  }
  form.addEventListener('input',()=>edit());
  form.addEventListener('submit',event=>{event.preventDefault();calculate();});
  load(order||mode.sample,order?'台账订单':'示例参数');
  return pane;
}

export function mountCalc(root,{api,catalog,initial,notify}) {
  const intro=el('div','intro line'), copy=el('div');
  copy.append(el('h1','','套保测算'),el('p','sub','示例使用模拟价格，可修改或清空。测算不会写入台账，也不会发起交易。'));
  intro.append(copy);
  const tabs=el('div','tabs'), content=el('div'), choices=el('datalist');
  choices.id='calc-currencies';
  const currencies=Intl.supportedValuesOf?.('currency')||[];
  for(const code of new Set(['USD','EUR','JPY','GBP','HKD',...currencies])) {
    if (code!=='CNY') choices.append(new Option(code,code));
  }
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','选择测算类型');
  const panes=new Map();
  function select(mode) {
    for(const b of tabs.children) {
      const active=b.dataset.tool===mode.name;
      b.classList.toggle('active',active);
      b.setAttribute('aria-pressed',String(active));
    }
    if (!panes.has(mode.name)) {
      const schema=catalog.find(t=>t.name===mode.name)?.inputSchema;
      if (!schema) {
        content.replaceChildren(el('p','warning','无法读取该测算工具，请重新加载工作台。'));
        return;
      }
      panes.set(mode.name,makePane(mode,schema,initial,api,notify));
    }
    content.replaceChildren(panes.get(mode.name));
  }
  for(const mode of modes) {
    const b=button(mode.tab,()=>select(mode));
    b.dataset.tool=mode.name;
    tabs.append(b);
  }
  root.replaceChildren(intro,tabs,content,choices);
  select(modes[0]);
}
