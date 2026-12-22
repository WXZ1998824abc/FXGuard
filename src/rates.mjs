import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const XML = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml';
const WEBSITE = 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html';
const TERMS = 'https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html';
const SOURCE = '欧洲中央银行（ECB）日度参考汇率';
const CREDIT = '原始数据可在 ECB 官网免费获取。人民币交叉汇率、涨跌和波动率由汇盾自行计算，仅供分析，不可作为银行交易报价。';
const FILE = 'ecb-reference.json';
const SEED = new URL('../data/' + FILE, import.meta.url);
const LIMIT = 512 * 1024;
const DAY = 86400000;
const DEFAULTS = ['USD', 'EUR', 'JPY', 'GBP', 'HKD'];
const FX = {type: 'string', pattern: '^[A-Z]{3}$', description: '外币三字代码，如 USD。计价币种固定为 CNY，不混用 CNH。'};
const positive = {type: 'number', exclusiveMinimum: 0};

export const rateSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    currencies: {type: 'array', items: FX, minItems: 1, maxItems: 40, uniqueItems: true, default: DEFAULTS,
      description: '待查询的外币列表。仅返回欧洲央行在同一天公布的数据。'},
    days: {type: 'integer', minimum: 1, maximum: 90, default: 30,
      description: '截至最新参考日的日历天数。仅含公布日，不对休市日补值。'},
    refresh: {type: 'boolean', default: false, description: '强制访问欧洲央行更新。默认按日使用缓存。'},
    offline: {type: 'boolean', default: false, description: '只读本地历史快照，停用价格预警。与 refresh 互斥。'},
    thresholds: {type:'array', maxItems:40, description:'对最新日度参考价检查阈值。每个查询币种最多一条，至少指定一项阈值。',
      items: {type: 'object', additionalProperties:false, required:['currency'], properties: {
        currency: FX,
        below: {...positive, description:'参考价不高于此值时提示，单位为每一外币折人民币元。'},
        above: {...positive, description:'参考价不低于此值时提示。'},
        movePct: {...positive, description:'较前一公布日的绝对涨跌幅达到此百分数时提示，1 表示 1%。'}
      }}
    }
  }
};

function validate({currencies = DEFAULTS, days = 30, refresh = false, offline = false, thresholds = []}) {
  if (!Array.isArray(currencies) || !currencies.length || currencies.length > 40 ||
      currencies.some(c => typeof c !== 'string' || !/^[A-Z]{3}$/.test(c) || c === 'CNY' || c === 'CNH') ||
      new Set(currencies).size !== currencies.length) throw new Error('请提供不重复的外币代码，如 USD、EUR，不含 CNY 或 CNH。');
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error('days 应为 1 至 90 的整数。');
  if (typeof refresh !== 'boolean' || typeof offline !== 'boolean' || (refresh && offline)) throw new Error('refresh 和 offline 须为布尔值且不能同时开启。');
  if (!Array.isArray(thresholds) || thresholds.length > 40) throw new Error('阈值列表格式不正确。');
  const rules = new Map();
  for (const rule of thresholds) {
    if (!rule || !currencies.includes(rule.currency) || rules.has(rule.currency)) throw new Error('阈值仅限本次查询的币种，每个币种最多一条。');
    const {currency, below, above, movePct} = rule;
    const fields = [below, above, movePct].filter(v => v !== undefined);
    if (!fields.length || fields.some(v => !Number.isFinite(v) || v <= 0) || below >= above) {
      throw new Error('请至少填写一个正数阈值，价格下限须低于上限。');
    }
    rules.set(currency, rule);
  }
  return {currencies, days, refresh, offline, rules};
}

const isoDate = ms => new Date(ms).toISOString().slice(0, 10);
const local = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Berlin', dateStyle:'short', timeStyle:'short', hourCycle:'h23'});

// TARGET closes on weekends, four fixed holidays, Good Friday and Easter Monday.
// https://www.ecb.europa.eu/ecb/contacts/working-hours/html/index.en.html
function closed(ms) {
  const day = new Date(ms);
  if ([0, 6].includes(day.getUTCDay()) || ['01-01','05-01','12-25','12-26'].includes(isoDate(ms).slice(5))) return true;
  // Gregorian Easter date, Meeus/Jones/Butcher algorithm.
  const y = day.getUTCFullYear(), a = y % 19, b = Math.floor(y/100), c = y % 100;
  const f = Math.floor((b+8)/25), g = Math.floor((b-f+1)/3);
  const h = (19*a + b - Math.floor(b/4) - g + 15) % 30;
  const l = (32 + 2*(b%4) + 2*Math.floor(c/4) - h - c%4) % 7;
  const value = h+l-7*Math.floor((a+11*h+22*l)/451)+114;
  const easter = Date.UTC(y, Math.floor(value/31)-1, value%31+1);
  return ms === easter-2*DAY || ms === easter+DAY;
}

function expectedDate() {
  const [date, time] = local.format(Date.now()).split(' ');
  let ms = Date.parse(date) - (time < '16:00' ? DAY : 0);
  while (closed(ms)) ms -= DAY;
  return isoDate(ms);
}

function checkSnapshot(s) {
  const rows = s?.observations;
  const fetched = Date.parse(s?.fetchedAt);
  if (s?.sourceUrl !== XML || !Number.isFinite(fetched) || fetched > Date.now() + 60000 ||
      !Array.isArray(rows) || rows.length < 2 || rows.length > 100) throw new Error('ECB 历史数据标识、时间或长度无效。');
  let previous = '';
  for (const {date, perEUR} of rows) {
    if (typeof date !== 'string' || !Number.isFinite(Date.parse(date)) || isoDate(date) !== date ||
        date <= previous || date > isoDate(fetched) || closed(Date.parse(date)) ||
        perEUR?.EUR !== 1 || !perEUR.USD || !perEUR.CNY ||
        Object.entries(perEUR).some(([k,v]) => !/^[A-Z]{3}$/.test(k) || !Number.isFinite(v) || v <= 0 || v >= 1e9 || v < 1e-9)) {
      throw new Error('ECB 日期、币种或汇率异常，未使用该数据。');
    }
    previous = date;
  }
  return s;
}

// The fixed ECB feed has three levels of Cube elements. No general XML evaluation or external entities.
function parseXml(xml) {
  if (!xml.includes('European Central Bank') || !xml.includes('eurofxref') || /<!/.test(xml) ||
      !/<\/Cube>\s*<\/gesmes:Envelope>\s*$/.test(xml)) throw new Error('ECB 响应格式不符或不完整。');
  const observations = [];
  for (const [,date,body] of xml.matchAll(/<Cube\s+time=["'](\d{4}-\d{2}-\d{2})["']\s*>([\s\S]*?)<\/Cube>/g)) {
    const perEUR = {EUR:1};
    const remainder = body.replace(/<Cube\s+currency=["']([A-Z]{3})["']\s+rate=["'](\d+(?:\.\d+)?)["']\s*\/>/g, (_, c, r) => {
      if (Object.hasOwn(perEUR, c)) throw new Error('ECB 币种重复。');
      perEUR[c] = Number(r);
      return '';
    });
    if (remainder.trim()) throw new Error('ECB 汇率字段无法识别。');
    observations.push({date, perEUR});
  }
  observations.sort((a,b) => a.date.localeCompare(b.date));
  return checkSnapshot({source:SOURCE, sourceUrl:XML, website:WEBSITE, terms:TERMS, notice:CREDIT,
    fetchedAt:new Date().toISOString(), observations});
}

let pending;
async function download() {
  const response = await fetch(XML, {redirect:'error', signal:AbortSignal.timeout(8000)});
  if (!response.ok || !response.body) throw new Error('ECB 服务未返回行情。');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > LIMIT) throw new Error('ECB 响应过大。');
    chunks.push(chunk);
  }
  return parseXml(Buffer.concat(chunks).toString('utf8'));
}

async function load(file) {
  try {
    if ((await stat(file)).size > LIMIT) return;
    return checkSnapshot(JSON.parse(await readFile(file, 'utf8')));
  } catch { return undefined; }
}

async function save(dir, file, snapshot) {
  await mkdir(dir,{recursive:true});
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, JSON.stringify(snapshot) + '\n', {encoding:'utf8', flag:'wx', mode:0o600});
    await rename(tmp, file);
  } finally { await unlink(tmp).catch(()=>{}); }
}

const asOf = s => s?.observations.at(-1).date;
async function snapshotFor({offline, refresh}, dir) {
  const file = join(dir, FILE);
  let data = await load(file);
  let origin = 'cache';
  const warnings = [];
  if (!offline && (refresh || !data || asOf(data) < expectedDate())) {
    try {
      pending ??= download().finally(() => { pending = undefined; });
      const latest = await pending;
      if (data && asOf(latest) < asOf(data)) throw new Error('ECB 返回更早的数据。');
      data = latest;
      origin = 'ecb';
      try { await save(dir, file, data); }
      catch { warnings.push('已读取官网行情，但无法写入本地缓存。'); }
    } catch {
      warnings.push('未能从 ECB 获取有效更新，已回退至历史快照。');
    }
  }
  const fallback = offline || (origin === 'cache' && warnings.length > 0);
  if (fallback) {
    const seed = await load(SEED);
    if (seed && (!data || asOf(seed) > asOf(data))) { data = seed; origin = 'bundled'; }
  }
  if (!data) throw new Error('没有可用的 ECB 历史快照，请联网重试或另行录入银行报价。');
  const stale = fallback || asOf(data) < expectedDate();
  if (stale) warnings.push('行情离线或已过期，仅供历史分析，价格预警已暂停。');
  return {data, origin, warnings, stale};
}

const round = (n, digits=8) => Number(n.toFixed(digits));
function annualVol(history) {
  if (history.length < 3) return null;
  const log = history.slice(1).map(({rate},i) => Math.log(rate / history[i].rate));
  const mean = log.reduce((a,b) => a+b, 0) / log.length;
  const sum = log.reduce((a,b) => a+(b-mean)**2, 0);
  return round(Math.sqrt(252*sum/(log.length-1))*100,4);
}

export async function getRates(input = {}, dataDir) {
  const options = validate(input);
  const {currencies, days, rules} = options;
  const {data, origin, warnings, stale} = await snapshotFor(options, dataDir);
  const rows = data.observations;
  const last = rows.at(-1);
  const start = isoDate(Date.parse(last.date) - (days-1)*DAY);
  const available = Object.keys(last.perEUR).filter(c => c !== 'CNY').sort();
  const rates = [], alerts = [], unavailable = [];
  for (const currency of currencies) {
    if (!available.includes(currency)) { unavailable.push(currency); continue; }
    const cross = r => r.perEUR.CNY/r.perEUR[currency];
    const raw = cross(last);
    const previous = rows.at(-2);
    const changePct = previous.perEUR[currency] ? round((raw/cross(previous)-1)*100,6) : null;
    const rate = round(raw,10);
    const series = rows.filter(r => r.date >= start && r.perEUR[currency])
      .map(r => ({date:r.date, rate:cross(r)}));
    const levels = series.map(r => r.rate);
    const rule = rules.get(currency);
    if (rule && !stale) {
      if (rate <= rule.below) alerts.push({currency, type:'below', rate, threshold:rule.below, message: currency+'/CNY 达到或低于设定下限'});
      if (rate >= rule.above) alerts.push({currency, type:'above', rate, threshold:rule.above, message: currency+'/CNY 达到或高于设定上限'});
      if (changePct !== null && Math.abs(changePct) >= rule.movePct) alerts.push({currency, type:'movePct', changePct, threshold:rule.movePct, message:currency+'/CNY 绝对涨跌幅达到设定阈值'});
    }
    rates.push({currency, rate, changePct, previousDate:changePct === null ? null : previous.date,
      cnyPerEUR:last.perEUR.CNY, unitsPerEUR:last.perEUR[currency], annualizedVolatilityPct:annualVol(series),
      low:round(Math.min(...levels),10), high:round(Math.max(...levels),10),
      history:series.map(v => ({date:v.date, rate:round(v.rate,10)}))});
  }
  if (!rates.length) throw new Error('ECB 最新参考日未公布所选币种。可查 ' + available.join('、') + '。');
  if (unavailable.length) warnings.push('ECB 当日缺少 ' + unavailable.join('、') + '，未使用其他日期的数据代替。');
  return {asOf:last.date, source:SOURCE, sourceUrl:XML, website:WEBSITE, terms:TERMS, notice:CREDIT,
    fetchedAt:data.fetchedAt, origin, stale, days, rates, available, unavailable, alerts, warnings,
    quote:'1 单位外币折合的人民币元数 = 同日每欧元人民币数 ÷ 每欧元外币数。',
    methodology:'涨跌幅相对上个公布日。年化波动率为所选期间对数收益率样本标准差乘以 √252，均以百分数显示。少于 3 个样本日时波动率为空。'};
}
