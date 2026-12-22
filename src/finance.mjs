// All calculations use integer minor units and 8-decimal CNY-per-FX rates.
// JSON numbers are converted only at the boundary. Never multiply floats for money.
const RATE = 100_000_000n;
const currencies = new Set(Intl.supportedValuesOf('currency'));
const max = (a, b) => a > b ? a : b;
const min = (a, b) => a < b ? a : b;
const ceil = (a, b) => a > 0n ? (a + b - 1n) / b : a / b;
const round = (a, b) => a < 0n ? -round(-a, b) : (a + b / 2n) / b;

function parseFixed(value, digits, field) {
  // Handle e.g. 1e-8 without routing the value through toFixed or Math.round.
  const [mantissa, exp = '0'] = String(value).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const places = digits + Number(exp) - fraction.length;
  if (places < 0) throw new Error(field + ' 最多允许 ' + digits + ' 位小数');
  return BigInt(whole + fraction) * 10n ** BigInt(places);
}

function amount(value, scale) {
  // Preserve even the last cent in clients that decode JSON as doubles.
  if (value > 4_000_000_000_000_000n || value < -4_000_000_000_000_000n) {
    throw new Error('金额超过精确输出范围，请按订单拆分计算');
  }
  return Number(value) / Number(scale);
}

const cny = cents => amount(cents, 100n);
const ratio = (a, b) => b > 0n ? Number(round(a * RATE, b)) / Number(RATE) : null;
const readRate = (v, key) => parseFixed(v, 8, key);

function units(input) {
  const currency = input.currency.toUpperCase();
  if (!currencies.has(currency) || currency === 'CNY') throw new Error('currency 必须是人民币以外的三字母外币代码，如 USD、EUR、JPY');
  const digits = new Intl.NumberFormat('en', {style:'currency', currency}).resolvedOptions().maximumFractionDigits;
  const scale = 10n ** BigInt(digits);
  const perCent = scale * RATE / 100n;
  return {
    currency, perCent,
    fx: key => parseFixed(input[key] ?? 0, digits, key),
    money: key => parseFixed(input[key] ?? 0, 2, key),
    rate: key => input[key] === undefined ? null : readRate(input[key], key),
    toFx: value => amount(value, scale),
    cash: raw => round(raw, perCent),
    // Thresholds round upward so that rounding cannot understate a target rate.
    threshold: (raw, base) => base > 0n ? Number(ceil(max(0n, raw), base)) / Number(RATE) : null
  };
}

const currency = {type:'string', pattern:'^[A-Za-z]{3}$', description:'外币三字母代码，金额按该币种最小单位填写，如 USD 保留分、JPY 填整数。'};
const money = (description, positive = false) => ({type:'number', minimum:positive ? 0.0001 : 0, maximum:1e12, description});
const rate = description => ({type:'number', minimum:1e-8, maximum:1e4, description:description + '，单位为人民币元/1 外币，最多 8 位小数。'});
const scenarios = {type:'array', minItems:1, maxItems:50, items:rate('假设到期即期结汇价'), description:'到期结汇价情景数组，如 [6.4,6.7,7]。'};
const feesCny = money('另计的总费用，人民币元，最多 2 位小数，默认 0。报价已包含的价差不能重复扣减。');
const nearRate = rate('近端银行对客报价');
const farRate = rate('远端银行对客报价');
const forwardRate = rate('同一交割日新增远期结汇的银行报价');
const fxAmount = money('外币本金，填正数，按外币单位填写', true);

// MCP and direct CLI calls follow the same input rules with no type coercion.
function check(key, value, spec) {
  if (spec.type === 'array') {
    if (!Array.isArray(value) || value.length < spec.minItems || value.length > spec.maxItems) {
      throw new Error(key + ' 须为 1 至 50 个汇率的数组');
    }
    for (let i = 0; i < value.length; i++) check(key + '[' + i + ']', value[i], spec.items);
  } else if (spec.type === 'string') {
    if (typeof value !== 'string' || (spec.enum && !spec.enum.includes(value)) || (spec.pattern && !new RegExp(spec.pattern).test(value))) {
      throw new Error(key + ' 不符合要求。' + spec.description);
    }
  } else if (!Number.isFinite(value) || value < spec.minimum || value > spec.maximum || (spec.type === 'integer' && !Number.isInteger(value))) {
    throw new Error(key + ' 须为 ' + spec.minimum + ' 至 ' + spec.maximum + ' 之间的' + (spec.type === 'integer' ? '整数' : '数值'));
  }
}

function tool(name, description, properties, required, calculate) {
  const inputSchema = {type:'object', properties:{currency, ...properties}, required:['currency', ...required], additionalProperties:false};
  return {name, description, inputSchema, run(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('请输入 JSON 对象');
    for (const key of inputSchema.required) if (!Object.hasOwn(input, key)) throw new Error('缺少必填参数 ' + key);
    for (const [key, value] of Object.entries(input)) {
      if (!Object.hasOwn(inputSchema.properties, key)) throw new Error('未知参数 ' + key);
      check(key, value, inputSchema.properties[key]);
    }
    return calculate(input, units(input));
  }};
}

function analyze(input, u) {
  const {fx, money, rate, toFx, cash, threshold, perCent} = u;
  const net = fx('receivable') - fx('payable');
  const locked = fx('lockedAmount');
  const lockedRate = rate('lockedRate');
  const open = net - locked;
  const excess = max(locked - max(net, 0n), 0n);
  const forward = rate('forwardRate');
  const stress = rate('stressRate');
  const budget = rate('budgetRate');
  const cost = money('costCny') + money('feesCny');
  const target = cost + money('targetProfitCny');
  const valid = net > 0n && excess === 0n;
  if (locked > 0n && lockedRate === null && valid) throw new Error('已有远期结汇时须提供 lockedRate 原锁汇价');
  const fixed = locked * (lockedRate ?? 0n);
  const alerts = [];
  if (net <= 0n) alerts.push('自然对冲后没有净结汇需求。若需购汇，请另用银行售汇价测算。');
  if (excess > 0n) alerts.push('已锁金额超过净收汇需求，请暂停新增锁汇，核对减单、平仓或交割安排。');
  let add = null;
  if (valid && stress !== null) {
    const gap = target * perCent - fixed - open * stress;
    if (gap <= 0n) add = 0n;
    else if (open === 0n || (forward !== null && fixed + open * forward < target * perCent)) {
      alerts.push('压力情景下，即使锁定全部剩余敞口也未达到目标，请复核报价、售价和成本。');
    } else if (forward === null) {
      alerts.push('压力情景低于目标，请向银行询问同期限远期结汇价。');
    } else {
      // This branch implies forward > stress. Ceiling respects the FX minor unit.
      add = ceil(gap, forward - stress);
    }
  } else if (valid) alerts.push('未给出压力汇率，仅展示敞口及已提供的情景。');
  const total = add === null ? null : locked + add;
  const profit = raw => cny(cash(raw) - cost);
  const at = r => ({
    rate:Number(r) / Number(RATE),
    unhedgedProfitCny:net > 0n ? profit(net * r) : null,
    existingProfitCny:valid ? profit(fixed + open * r) : null,
    plannedProfitCny:add === null ? null : profit(fixed + (open - add) * r + add * (forward ?? 0n)),
    fullHedgeProfitCny:valid && (forward !== null || open === 0n) ? profit(fixed + open * (forward ?? 0n)) : null
  });
  const rates = input.scenarios ? input.scenarios.map((r,i) => readRate(r,'scenarios[' + i + ']'))
    : [...new Set([stress, budget, forward].filter(r => r !== null))];
  return {
    currency:u.currency, netExposure:toFx(net), unhedged:toFx(open), overHedge:toFx(excess),
    lockedAmount:toFx(locked), lockedRatio:ratio(locked, net),
    breakEvenRate:threshold(cost * perCent, net), targetRate:threshold(target * perCent, net),
    openBreakEvenRate:threshold(cost * perCent - fixed, open), openTargetRate:threshold(target * perCent - fixed, open),
    requiredHedge:total === null ? null : toFx(total), additionalHedge:add === null ? null : toFx(add),
    requiredHedgeRatio:total === null ? null : ratio(total, net),
    budgetProfitCny:budget !== null && net > 0n ? profit(net * budget) : null,
    sensitivityPerCentCny:valid ? cny(cash(open * (RATE / 100n))) : null,
    stress:stress === null ? null : at(stress), scenarios:rates.map(at), alerts,
    basis:'仅抵扣同一主体、同币种且交割前可用的付款。未锁金额带方向。保本、目标汇率和预算按未套保口径测算。最低锁汇额含已有合约，按指定压力情景向上取至外币最小单位。各方案统一扣除所填费用，未计额外融资及税费。'
  };
}

function swapLegs(q, near, far, fees, u) {
  // Signed quantities are viewed from the enterprise. Round cash per settlement.
  const first = u.cash(-q * near);
  const last = u.cash(q * far);
  return {
    nearFx:u.toFx(q), farFx:u.toFx(-q), nearCashCny:cny(first), farCashCny:cny(last),
    netCashCny:cny(first + last - fees), rateDifference:Number(far - near) / Number(RATE)
  };
}

function swap(input, u) {
  const signed = input.direction === 'buy_sell' ? u.fx('amount') : -u.fx('amount');
  return {
    currency:u.currency, direction:input.direction, ...swapLegs(signed, u.rate('nearRate'), u.rate('farRate'), u.money('feesCny'), u),
    alerts:[], basis:'企业视角，正数为流入，负数为流出。净人民币现金流扣除另计费用，未折现、未计资金占用成本，不能直接当作利润。'
  };
}

function roll(input, u) {
  const {fx, money, rate, toFx, cash, perCent} = u;
  const contract = fx('contractAmount');
  const old = rate('contractRate');
  const near = rate('nearRate');
  const far = rate('farRate');
  const available = fx('received') + fx('availableFx') - fx('payable');
  const shortfall = max(contract - max(0n, available), 0n);
  const known = input.delayedAmount !== undefined;
  const delayed = fx('delayedAmount');
  const q = min(shortfall, delayed);
  const fees = money('feesCny');
  const alerts = [];
  if (available < 0n) alerts.push('先到期的外币付款也有缺口，该缺口单列，不纳入原远期的展期金额。');
  if (!shortfall) alerts.push('交割资金充足，无需为这笔合约展期。');
  else if (!known) alerts.push('请先核实延期金额，未确认延期部分不能直接计入展期。');
  else if (q < shortfall) alerts.push('延期款不足以覆盖交割缺口，请核对其余资金来源或向银行询问部分平仓。');
  if (q && !input.delayDays) alerts.push('尚未填写延期天数，需核对新交割日与银行报价期限。');
  const pending = shortfall > 0n && (!known || q > 0n) && (near === null || far === null);
  if (pending) alerts.push('待询价。需补齐近端购汇和远端结汇报价，请勿用参考中间价代替。');
  const result = {
    currency:u.currency, shortfall:toFx(shortfall), paymentGap:toFx(max(0n, -available)),
    deliverable:toFx(contract - shortfall), rollAmount:known || !shortfall ? toFx(q) : null,
    remainingDelayed:known ? toFx(delayed - q) : null, uncoveredShortfall:toFx(shortfall - q),
    delayDays:input.delayDays ?? null, quotePending:pending,
    nearCashCny:null, farCashCny:null, originalPortionCny:null, nearNetCny:null, rolledCny:null, adjustedRate:null, adjustmentCny:null,
    alerts, basis:'仅试算交割缺口与已核实延期款的较小值。企业近端购汇并履行原合约，远端结汇。两日现金流未折现，调整额扣除另计费用。银行确认前仍须履行原合约，不重复计入综合展期价差。'
  };
  if (pending || !q) return result;
  const original = cash(q * old);
  const first = cash(-q * near);
  const delta = first + cash(q * far) - fees;
  return {...result, ...swapLegs(q, near, far, fees, u),
    originalPortionCny:cny(original), nearNetCny:cny(original + first), rolledCny:cny(original + delta),
    adjustedRate:Number(round((original + delta) * perCent, q)) / Number(RATE), adjustmentCny:cny(delta)
  };
}

function put(input, u) {
  const q = u.fx('amount');
  const strike = u.rate('strikeRate');
  const forward = u.rate('forwardRate');
  const premium = u.money('premiumCny');
  const fees = u.money('feesCny');
  const floor = u.cash(q * strike) - premium - fees;
  return {
    currency:u.currency, floorRate:Number(round(floor * u.perCent, q)) / Number(RATE), floorCashCny:cny(floor),
    scenarios:input.scenarios.map((v,i) => {
      const spot = readRate(v,'scenarios[' + i + ']');
      return {
        rate:v, exercise:spot < strike, spotCny:cny(u.cash(q * spot) - fees),
        putCny:cny(u.cash(q * max(spot, strike)) - premium - fees),
        forwardCny:forward === null ? null : cny(u.cash(q * forward) - fees)
      };
    }),
    alerts:floor < 0n ? ['期权费及其他费用超过执行价对应的结汇收入，请复核单位。'] : [],
    basis:'买入普通欧式外汇看跌期权，假设全额按期收款。到期市场价低于执行价时行权，其他情景按市场价结汇。期权方案均扣除总期权费，各方案均扣除另计费用。未计资金时间价值。'
  };
}

function reconcile(input, u) {
  // A physically delivered forward already contributes to gross receipts.
  // Only separate net settlement cash flows are added here.
  const principal = u.fx('amount');
  const gross = u.money('grossCny');
  const adjustment = u.money('derivativeCny');
  const fees = u.money('feesCny');
  const revenue = gross + adjustment - fees;
  const cost = u.money('costCny');
  const profit = revenue - cost;
  const budget = u.cash(principal * u.rate('budgetRate'));
  const target = u.money('targetProfitCny');
  const alerts = [];
  if (adjustment !== 0n) alerts.push('请核实差额损益有独立结算凭证，且未计入结汇毛到账。');
  if (revenue < budget) alerts.push('净结汇收入低于预算，请核对实际成交价、独立损益与费用。');
  if (profit < target) alerts.push('实际利润未达目标，请核对汇率影响及成本变化。');
  return {
    currency:u.currency, amount:u.toFx(principal), grossCny:cny(gross),
    derivativeCny:cny(adjustment), feesCny:cny(fees), netCny:cny(revenue),
    effectiveRate:Number(round(revenue * u.perCent, principal)) / Number(RATE),
    budgetCny:cny(budget), budgetVarianceCny:cny(revenue - budget),
    actualProfitCny:cny(profit), targetProfitCny:cny(target),
    targetGapCny:cny(max(0n, target - profit)), targetMet:profit >= target, alerts,
    basis:'按同一批已结汇净本金复盘。净收入等于回单毛到账加独立衍生品差额损益再减另计费用。预算偏差为净收入减本金乘预算汇率。综合汇率为净收入除以本金。实物交割所得已计入毛到账，不能再次计入差额损益。'
  };
}

export const financeTools = [
  tool('fx_analyze_order','测算单一主体同币种出口订单的自然对冲、保本线、压力目标所需锁汇额和不同情景利润。仅试算。',{
    receivable:money('尚未结汇的应收或可用回款外币总额，不得重复计入。'),
    payable:money('同一主体同一币种、可用上述回款支付的同期采购款外币金额，默认 0。'),
    costCny:money('人民币成本总额，不能再含已抵扣的外币采购款与另填的费用。'),
    targetProfitCny:money('人民币目标利润，默认 0 即保本。'),
    forwardRate, stressRate:rate('测算最低锁汇额使用的假设不利结汇价'),
    lockedAmount:money('已匹配且尚未交割的远期结汇外币总额，默认 0。'),
    lockedRate:rate('已锁部分的成交加权平均汇率，有存续远期时提供'),
    scenarios, feesCny, budgetRate:rate('订单预算结汇汇率')
  },['receivable','costCny'],analyze),
  tool('fx_plan_roll','针对出口远期回款延迟，先核对交割缺口，再按近购远结掉期试算受影响金额、两端现金流和差额。',{
    contractAmount:money('原远期结汇待交割外币总额。',true), contractRate:rate('原合同远期结汇价'),
    received:money('原交割日前已收到、可动用的该订单外币金额。'),
    payable:money('需优先支付的同币种外币款项，默认 0。'),
    availableFx:money('除本次收款外可调入的其他同币种外币余额，默认 0。'),
    delayedAmount:money('经核实会在新交割日收到的延期外币金额，不含已取消的部分。'),
    delayDays:{type:'integer',minimum:1,maximum:36500,description:'延期天数，用于核对报价期限。按银行给出的近远端全价试算。'},
    nearRate, farRate, feesCny
  },['contractAmount','contractRate','received'],roll),
  tool('fx_swap','测算等额外币本金的人民币外汇掉期，按企业视角列示近端、远端和净现金流。',{
    direction:{type:'string',enum:['buy_sell','sell_buy'],description:'buy_sell 为近端购汇远端结汇，sell_buy 为近端结汇远端购汇。'},
    amount:fxAmount, nearRate, farRate, feesCny
  },['direction','amount','nearRate','farRate'],swap),
  tool('fx_put_option','比较出口企业买入普通欧式外汇看跌期权与即期、远期结汇的到期现金流。',{
    amount:fxAmount, strikeRate:rate('期权执行价'), premiumCny:money('全部本金对应的期权费总额，人民币元，放弃行权仍计成本。'),
    forwardRate, scenarios, feesCny
  },['amount','strikeRate','premiumCny','scenarios'],put),
  tool('fx_reconcile','按实际结汇回单复盘综合汇率、相对预算的偏差、实际利润和目标达成情况。',{
    amount:money('同一批次已结汇的全部外币净本金，不含自然对冲的采购款或差额交割合约的名义本金。',true),
    grossCny:money('回单人民币毛到账合计，含即期及实物交割收入，不重复计入已抵扣的费用。',true),
    derivativeCny:{...money('未含在毛到账中的独立衍生品差额损益，盈利为正、损失为负。实物交割已反映在毛到账的部分填 0。'),minimum:-1e12},
    costCny:money('该批次的人民币成本，不含已自然对冲的采购款或另计费用。'),
    feesCny, budgetRate:rate('预算结汇汇率'), targetProfitCny:money('人民币目标利润，默认 0 即保本。')
  },['amount','grossCny','costCny','budgetRate'],reconcile)
];
