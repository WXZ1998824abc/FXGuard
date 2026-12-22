# FXGuard user guide

[English home](../README.en.md) · [Installation](INSTALL.en.md) · [中文使用手册](USAGE.zh-CN.md)

> **Installed with npm?** Use `fxguard` in place of `node fxguard.mjs` throughout this guide, for example `fxguard ui --open`. Work in any scratch directory. For the file-based examples, save [order.json](../examples/order.json) and [roll.json](../examples/roll.json) in an `examples` subfolder there. Keep your own `input.json` in the scratch directory.

To use Codex, DeepSeek Harness or WorkBuddy, connect the local MCP server following the installation guide. To run the examples in a terminal, you only need the project files and a supported Node.js version. All examples use fictional data. No bank account, existing ledger or API key is needed for the local calculations.

- [Try the agent prompts](#prompts)
- [Record orders, monitor them and close a settlement](#workbench)
- [Run all nine tools and check the results](#tools)
- [Control access to saved orders](#privacy)
- [Troubleshoot common problems](#help)

> Use FXGuard for internal planning and review. It cannot place trades, enter contracts or make payments. Results depend on your assumptions. Confirm prices, dates, fees, credit requirements and approvals with your bank.

<a id="prompts"></a>

## Try the agent prompts

In a new session with the tools enabled, send these prompts separately. Inspect the actual tool calls, arguments and returned data. Your client may prefix each tool name with a server name. The workbench, tool descriptions, alerts and error messages are in Chinese. You can ask the agent to translate them while preserving numbers, signs and field names.

> Call fx_status and report the installed version and tool names. If you cannot access the tool, say so without simulating a result.

> Call fx_analyze_order with these fictional values only. Do not access my ledger. USD 1,000,000 receivable, USD 200,000 payable available for matching on the same date, CNY 5,200,000 cost, CNY 100,000 profit target, no existing hedge, simulated forward rate 6.70 and stress rate 6.40. Compare CNY profit at 6.40, 6.70 and 7.00 under no hedge, the minimum hedge for the target and a full hedge. Report net exposure, total and additional hedge amounts and assumptions.

Expect nine tools in the first response. The second should give USD 800,000 net exposure and USD 600,000 for both the total and the additional hedge. See [how to account for existing contracts](#order) before changing a hedge.

Two more prompts to try follow.

> Use fx_rates for USD, EUR and JPY over the last 30 calendar days. Report the source, asOf, stale, change from the previous publication day and any unavailable currencies. If stale, treat prices as historical and suppress current price signals.

> Run fx_plan_roll. A USD 600,000 forward sale at 6.70 is due. We received USD 600,000, owe USD 200,000 now and have a further USD 400,000 confirmed delayed by 30 days. Compute the shortfall and potential rollover amount. Keep quotes pending because the bank has not provided the near and far rates.

<a id="workbench"></a>

## Run the local workbench

Open a terminal in the project directory containing `fxguard.mjs` and run the command below. Keep it running. If a browser does not open, use the full address printed in the terminal on the same computer. Press `Ctrl+C` to stop the server.

```sh
node fxguard.mjs ui --open
```

### 1. Practice without changing the saved ledger

Select **查看示例** (View demo) → **订单台账** (Order ledger). Find `EX-1028` and choose **测算** (Calculate) → **开始测算** (Run). Compare it with the USD example below. The demo exists only on the current page and cannot be shared with agents. To practice importing in demo mode, make a copy of the [sample workbook](../examples/模拟订单.xlsx) and change `EX-1028` to `EX-1028-B` to avoid a duplicate. Choose **返回我的台账** (Back to my ledger) to exit.

### 2. Add or import orders

- In **订单台账** (Order ledger), select **新增订单** (New order), fill in the required fields and choose **保存订单** (Save). Split installments into separate rows with distinct IDs, allocated costs and allocated hedge amounts.
- For a batch, use **下载模板** (Download template) or the [workbook template](../examples/订单模板.xlsx). Keep the header row. Choose **导入 Excel** (Import), check the count and preview of the first five rows, then choose **确认导入** (Confirm import). Imports append rows. Use **编辑** (Edit) to update an existing row.
- Supply one visible XLSX worksheet or a comma-separated UTF-8 CSV file. The limit is 5 MB per file and 500 open orders in total. Paste formulas as values and remove macros, merged cells and external links. Format IDs with leading zeros as text. Leave unknown optional cells blank.

The importer accepts the English field names below as column headers. This example is a complete CSV file.

```csv
id,entity,currency,dueDate,receivable,payable,costCny,targetProfitCny,forwardRate,stressRate,budgetRate
EX001-1,Sample,USD,2027-03-22,1000000,200000,5200000,100000,6.70,6.40,6.625
```

| Template labels | JSON or CSV fields | How to fill them in |
|---|---|---|
| 订单号, 主体 | `id`, `entity` | Both required. IDs must be unique within an entity, including closed orders. Use 1–64 characters starting with a letter or digit, with no surrounding spaces |
| 币种, 交割日 | `currency`, `dueDate` | Both required. Use a code such as `USD` and a date such as `2027-03-22` in the years 2000–2099 |
| 应收外币, 应付外币 | `receivable`, `payable` | Receivable required. Deduct only payments the same entity can cover from these funds in the same currency by the settlement date |
| 人民币成本, 费用 | `costCny`, `feesCny` | Cost required. Exclude the matched payable and separately listed fees. Count spreads embedded in the rate only once |
| 目标利润, 预算汇率 | `targetProfitCny`, `budgetRate` | Profit target defaults to break-even. Use the rate assumed when budgeting the order |
| 已锁外币, 已锁汇率 | `lockedAmount`, `lockedRate` | Allocate outstanding contracts once. A positive hedged amount requires the weighted rate actually contracted |
| 远期汇率, 压力汇率 | `forwardRate`, `stressRate` | Bank quote for a new forward and assumed adverse maturity rate. Omit missing quotes |

Enter nonnegative ledger amounts in full units without separators or currency signs. Use yuan for CNY, up to two decimals for USD and whole yen for JPY. Enter positive rates with up to eight decimals as **CNY per one unit of foreign currency**. A quote of CNY 4.15 per 100 JPY becomes `0.0415`. Keep CNY and CNH distinct.

### 3. Monitor exposures and review hedges

1. In **风险概览** (Risk overview), select a currency and check the data date and status. Open **预警设置** (Alert settings), set a lower bound, upper bound or absolute percentage move, then **保存规则** (Save rule). Clear every threshold for that currency and save to remove its rule. Use **刷新行情** (Refresh rates) to request an update.
2. The workbench checks every 30 minutes while the overview or ledger page is open and no dialog is active. Background tabs may delay this check. Closing the page stops monitoring. The ECB feed is daily. Offline or stale data suspends price and reference-profit alerts. Still review due dates, excess hedging and stress scenarios.
3. In **订单台账** (Order ledger), review unhedged receipts, payment needs and excess hedges by entity, month and currency. Investigate any excess against contract allocations, actual receipts and dates. Avoid offsetting a shortfall with receipts from a different settlement date.
4. Open **套保测算** (Hedge calculator). Choose **订单测算** (Order), **展期** (Rollover), **掉期** (Swap), **买入期权** (Long put) or **回单复盘** (Receipt check). **开始测算** (Run) only calculates. Update the ledger manually after confirming actual terms with the bank.

### 4. Close and export

For a fully settled installment, choose **结清** (Close) in the order ledger. The row must have positive net receipts and no excess hedge. Enter the settlement date, gross CNY proceeds and budget rate. Check fees and any separately settled derivative cash flow, then choose **记录结清** (Record settlement). For partial payments, verify the installment split and contract allocations first.

- In **结汇复盘** (Settlement review), inspect the effective rate, budget variance and actual profit. Use **导出复盘报告** (Export settlement report). **撤回结清** (Undo close) restores the local order. It has no effect on bank transactions.
- Use **导出台账** (Export ledger) to obtain reimportable open orders. Check for duplicates before reimporting. **导出风险报告** (Export risk report) produces a review snapshot. These exports do not back up all settings and history.

<a id="tools"></a>

## Run all nine tools

Run commands from the project root. For MCP, send the JSON object directly as tool arguments. Use `{}` for `fx_status`. Where a command contains `"@input.json"`, save the JSON block immediately above it as a UTF-8 file named `input.json`. Use a new scratch file and replace its contents for each example. Double quotes work in PowerShell, Command Prompt and common macOS and Linux shells. Alternatively, pipe a JSON object into `node fxguard.mjs call TOOL_NAME -`.

See [tools.json](tools.json) or run `node fxguard.mjs list` for the complete schemas. Use numbers for amounts and rates. Omit unknown optional values, comments, trailing commas and extra fields. Read `alerts`, `warnings` and `basis`. A `null` value indicates missing data or an inapplicable result. Do not treat it as zero.

### 1. `fx_status` — check availability

```sh
node fxguard.mjs call fx_status
```

Verify that `name` is `FXGuard 汇盾`, `version` matches your installation and `tools` contains nine names. No network or ledger access is required.

### 2. `fx_rates` — inspect rates and thresholds

```json
{
  "currencies": ["USD", "EUR", "JPY"],
  "days": 30,
  "offline": true,
  "thresholds": [
    {
      "currency": "USD",
      "below": 6.5,
      "above": 7,
      "movePct": 1
    }
  ]
}
```

```sh
node fxguard.mjs call fx_rates "@input.json"
```

- Check `asOf`, `source`, `stale` and `unavailable`. This example reads a local snapshot and sets `stale` to `true`, suppressing price alerts. To request a network update, replace `"offline": true` with `"refresh": true`, rerun and check freshness again.
- The [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) use EUR as the base. FXGuard divides CNY per EUR by foreign currency units per EUR on the same publication day to obtain `rates[].rate`. Ask the bank separately for executable quotes.
- `days` ranges from 1 to 90 calendar days. History contains publication days only. `changePct` compares with the previous publication day. `annualizedVolatilityPct` uses the sample standard deviation of log returns times √252, expressed as a percentage. Fewer than three observations give a null volatility.
- Use at most one rule per requested currency with at least one threshold. The example checks for a rate at or below 6.50, at or above 7.00, or an absolute move of at least 1%. A one-off call does not save rules.

<a id="order"></a>

### 3. `fx_analyze_order` — size a hedge against a profit target

Use the included [order.json](../examples/order.json). In an MCP client, pass the object in that file.

```sh
node fxguard.mjs call fx_analyze_order "@examples/order.json"
```

USD 1,000,000 receivable less USD 200,000 payable gives `netExposure` of USD 800,000. A CNY 5,200,000 cost implies a `breakEvenRate` of 6.50. A CNY 100,000 profit target implies a `targetRate` of 6.625. At the 6.40 stress rate, unhedged profit falls CNY 180,000 short of target. Each USD hedged at 6.70 adds CNY 0.30 in that scenario, giving a minimum hedge of USD 600,000.

| Maturity rate | Unhedged profit (CNY) | Profit hedging USD 600,000 (CNY) | Fully hedged profit (CNY) |
|---|---:|---:|---:|
| 6.40 | -80,000 | 100,000 | 160,000 |
| 6.70 | 160,000 | 160,000 | 160,000 |
| 7.00 | 400,000 | 220,000 | 160,000 |

`requiredHedge` includes existing contracts. `requiredHedgeRatio` of `0.75` means 75%. `additionalHedge` gives the incremental amount. To model an existing USD 600,000 hedge at 6.70, add `"lockedAmount": 600000, "lockedRate": 6.7` to a copy of the input. The additional amount should fall to zero. A 0.01 move now changes profit by about CNY 2,000 on the open balance. These figures depend on the specified costs, fees, receipts and stress scenario.

### 4. `fx_portfolio` — group orders and check due dates

```json
{
  "asOf": "2027-03-17",
  "orders": [
    {
      "entity": "Sample",
      "id": "EX-1",
      "currency": "USD",
      "dueDate": "2027-03-22",
      "receivable": 1000000,
      "payable": 200000,
      "costCny": 5200000,
      "lockedAmount": 600000,
      "lockedRate": 6.7
    }
  ]
}
```

```sh
node fxguard.mjs call fx_portfolio "@input.json"
```

This tool uses only the supplied `orders`. With the fixed evaluation date, `rows[0].days` is 5, `alerts` includes `due` and `groups[0].openReceipts` is USD 200,000. Omitting `asOf` uses the current date in Beijing. `warnDays` defaults to 7 and accepts 0 through 365. Alerts use calendar days and include overdue orders. Groups separate entities, currencies and settlement months, showing excess hedges and net payments separately.

### 5. `fx_monitor` — combine orders and rates

```json
{
  "offline": true,
  "orders": [
    {
      "entity": "Sample",
      "id": "EX-1",
      "currency": "USD",
      "dueDate": "2027-03-22",
      "receivable": 1000000,
      "payable": 200000,
      "costCny": 5200000,
      "lockedAmount": 600000,
      "lockedRate": 6.7
    }
  ]
}
```

```sh
node fxguard.mjs call fx_monitor "@input.json"
```

Check `orderCount` equals 1 and `rows[0].unhedged` equals USD 200,000. The outer `asOf` is the evaluation date. `pricing.asOf` is the rate date. If `pricing.stale` is true, any `referenceProfitCny` value is historical. Check `alerts` for due dates and exposure risks, plus `pricing.warnings` and `pricing.alerts` for rate information. Replace the offline option with `"refresh": true` to try updating rates. See [sharing](#privacy) for saved orders.

### 6. `fx_plan_roll` — estimate a rollover after a delay

Use [roll.json](../examples/roll.json), which adds a simulated near purchase rate of 6.60 and a far sale rate of 6.58 to the pending-quote example above.

```sh
node fxguard.mjs call fx_plan_roll "@examples/roll.json"
```

Against a USD 600,000 forward sale, USD 600,000 received less USD 200,000 payable leaves USD 400,000 deliverable. The `shortfall` is USD 200,000. Of USD 400,000 confirmed delayed by 30 days, the smaller of the delay and the shortfall sets `rollAmount` at USD 200,000. Check that `uncoveredShortfall` is zero.

For the rolled portion, the near purchase costs CNY 1,320,000. Delivery under the original contract brings in CNY 1,340,000 and the far sale brings in CNY 1,316,000. This gives `rolledCny` of 1,336,000, `adjustedRate` of 6.68 and `adjustmentCny` of -4,000 versus the original contract. Cash flows are undiscounted. Omit both `nearRate` and `farRate` if quotes are missing. Expect `quotePending` to be true. Avoid counting a spread twice if the bank quotes an all-in rollover rate. Check original delivery obligations until the bank confirms a change.

### 7. `fx_swap` — inspect both swap legs

```json
{
  "currency": "USD",
  "direction": "sell_buy",
  "amount": 200000,
  "nearRate": 6.6,
  "farRate": 6.58
}
```

```sh
node fxguard.mjs call fx_swap "@input.json"
```

With `sell_buy` the company sells the foreign currency near and buys the same amount back later. Expect `nearCashCny` of 1,320,000, `farCashCny` of -1,316,000 and `netCashCny` of 4,000. `buy_sell` reverses the direction. Enter outright rates for both legs instead of swap points. Net flows are undiscounted and exclude unentered funding costs. They do not establish a profit.

### 8. `fx_put_option` — compare a purchased put and a forward

```json
{
  "currency": "USD",
  "amount": 800000,
  "strikeRate": 6.6,
  "premiumCny": 40000,
  "forwardRate": 6.7,
  "scenarios": [6.4, 7]
}
```

```sh
node fxguard.mjs call fx_put_option "@input.json"
```

This example assumes full, timely receipt of USD 800,000 and a plain European put. `premiumCny` is the total premium. Deducting CNY 40,000 gives `floorRate` of 6.55 and `floorCashCny` of 5,240,000. At 7.00 the option expires unexercised and `putCny` is 5,560,000 after the premium. These are settlement proceeds before order costs.

### 9. `fx_reconcile` — reconcile a bank receipt

```json
{
  "currency": "USD",
  "amount": 800000,
  "grossCny": 5300000,
  "derivativeCny": -4000,
  "costCny": 5200000,
  "feesCny": 0,
  "budgetRate": 6.625,
  "targetProfitCny": 100000
}
```

```sh
node fxguard.mjs call fx_reconcile "@input.json"
```

Use the net foreign principal settled in one batch. CNY 5,300,000 gross proceeds plus a separately documented derivative loss of CNY 4,000, less zero fees, gives `netCny` of 5,296,000. Expect `effectiveRate` of 6.62, `budgetVarianceCny` of -4,000, `actualProfitCny` of 96,000 and `targetGapCny` of 4,000. Exclude any gain or loss already reflected in gross proceeds from `derivativeCny`. This calculation leaves the ledger unchanged.

<a id="privacy"></a>

## Control access to saved orders

Ledger sharing is off by default. Prefer anonymized `orders` as shown above. Enable access only if authorized to share the business data with the agent.

1. Exit demo mode. In **订单台账** (Order ledger), select **智能体共享已关闭** (Agent sharing off) or **共享设置** (Sharing settings) for an empty ledger. Read the notice, then choose **允许读取** (Allow reading). Ensure there is at least one open order.
2. In a trusted client, ask “Call fx_monitor with only `{"useSaved":true,"offline":true}` to review the authorized ledger. Group risks by entity and currency and include the rate date and freshness.” Omit `orders`. The setting applies to FXGuard services with access to the same data directory. It cannot be scoped to one session or a subset of orders.
3. When finished, select **已允许智能体读取** (Agent reading enabled) → **关闭共享** (Disable sharing). This blocks subsequent `useSaved` reads. It cannot retract previous results from model context or logs.

The default data directory is `.fxguard` under your home directory. The ledger is `ledger.db`. If using `FXGUARD_HOME`, point both the workbench and the MCP process to the same absolute directory. The database has no application-level encryption. Sharing settings cannot block other programs with file access. Keep the full workbench URL, database, exports and backups private and out of public repositories. Rate updates request the public ECB table only. Inputs and results including order IDs, entities, dates, amounts and profit figures may enter model context. Apply your organization's data handling rules.

<a id="help"></a>

## Troubleshooting

| Symptom | What to check |
|---|---|
| Agent cannot find tools | Run `node fxguard.mjs call fx_status` in the project root. If nine tools appear, check the server is enabled and review absolute paths to Node and the entry file in the [installation guide](INSTALL.en.md). Restart the session |
| Missing file or 参数校验失败 (validation failed) | Check directory, filename, UTF-8 encoding and double quotes around `"@input.json"`. Check key names, required fields and decimal precision. Ledger rows cannot include `scenarios` |
| Import fails or 订单编号重复 (duplicate ID) | Count the header as row 1. Check open and closed IDs, assign installment suffixes, leave missing cells blank and check file size and order count |
| Missing or stale rates, no price alerts | Inspect `unavailable`, `warnings`, dates and offline settings. Remove `offline` before retrying with `refresh`. If the feed is unavailable, keep missing values explicit and ask the bank for a quote |
| 未授权共享 (sharing disabled) or empty ledger | Exit the demo, verify open orders, account and data directory. Use anonymized `orders` if sharing is unauthorized |
| No additional hedge figure or close is blocked | Review payables, existing contracts, stress and forward rates, and `alerts`. Investigate net payments, excess hedges or an unattainable target manually |
