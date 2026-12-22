# FXGuard · 汇盾

[简体中文](README.md) · **English**　|　[Installation](docs/INSTALL.en.md) · [User guide](docs/USAGE.en.md) · [Download ZIP](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/FXGuard-1.1.0.zip) · [Release and checksums](https://github.com/WXZ1998824abc/FXGuard/releases/tag/v1.1.0)

FXGuard helps exporters estimate how exchange rates affect CNY receipts and profit. Import cash flows, measure open exposure, and compare forwards, FX swap rollovers and purchased options. Use the Chinese-language dashboard or connect an agent to **nine local MCP tools**. Tool names and JSON keys are in English. Some messages and labels are in Chinese.

![Dashboard showing USD/CNY reference rates and delivery alerts for fictional orders](docs/dashboard.png)

*The screenshot shows sample orders and dated reference data. Obtain executable quotes from your bank.*

## Connect an agent in three steps

### 1. Install and test the package

Install [Node.js](https://nodejs.org/en/download) 22.13 or newer. Run the following in a terminal. The package comes directly from the public GitHub release. No GitHub sign-in, source checkout or FXGuard API key is required.

```sh
npm install -g --ignore-scripts https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/fxguard-local-1.1.0.tgz
fxguard doctor
```

Look for `"ok": true` and `"tools": 9`. The test starts the MCP server and runs four offline examples without editing your agent settings. If PowerShell blocks the launchers, use `npm.cmd` and `fxguard.cmd`.

### 2. Register only the clients you use

Launch the client once to initialize its profile, then exit. Run both commands in the relevant row. DeepSeek Harness has separate desktop and web profiles.

| Client | Register | Test configuration |
| --- | --- | --- |
| Codex with the CLI installed | `fxguard install codex` | `fxguard verify codex` |
| DeepSeek Harness Desktop | `fxguard install desktop` | `fxguard verify desktop` |
| DeepSeek Harness Web, on its host machine | `fxguard install web` | `fxguard verify web` |
| WorkBuddy | `fxguard install workbuddy` | `fxguard verify workbuddy` |

**Codex without the CLI** can use the TOML printed by `fxguard config codex`. For other clients with local MCP support, run `fxguard config mcp` or `fxguard config vscode`. The output includes absolute paths. The [installation guide](docs/INSTALL.en.md) covers manual setup, offline use, updates and removal. Remote HTTP-only clients cannot launch this stdio server directly.

### 3. Reopen the client and start a new conversation

In WorkBuddy, review the launch command and approve the server under MCP service management → My MCP → fxguard if prompted. Try this prompt and check the actual tool call history.

> Call fx_status on fxguard and report the version and number of tools. Then call fx_analyze_order for USD 1,000,000 receivable, USD 200,000 eligible same-day payables, CNY 5,200,000 other costs, a CNY 100,000 target profit and no existing hedges. Assume a 6.70 forward and a 6.40 stress rate. Compare 6.40, 6.70 and 7.00. Simulate only.

Expected net exposure is **USD 800,000**. At 6.40, unhedged proceeds of CNY 5.12 million fall CNY 180,000 short of the CNY 5.30 million target. A forward at 6.70 offsets CNY 0.30 per USD in this scenario, implying **USD 600,000** of additional cover. This figure is specific to these assumptions.

## Use the dashboard or CLI

Run `fxguard ui --open`. Alternatively, extract the [ZIP](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/FXGuard-1.1.0.zip) into a permanent directory and run `node fxguard.mjs ui --open` there. On Windows you can double-click **打开汇盾.cmd**. Follow **查看示例** (demo) → **订单台账** (orders) → **EX-1028** → **测算** (calculate). Try the [sample workbook](examples/模拟订单.xlsx) or start with a [blank template](examples/订单模板.xlsx).

| Question | Tools |
| --- | --- |
| Is the server ready? How recent are rates? | `fx_status`, `fx_rates` |
| How large is the exposure? Which orders are due or overhedged? | `fx_analyze_order`, `fx_portfolio`, `fx_monitor` |
| If receipts slip, what is the delivery shortfall and cash flow on each date? | `fx_plan_roll`, `fx_swap` |
| How does a put premium affect profit? How do actual receipts compare with budget? | `fx_put_option`, `fx_reconcile` |

[Worked examples for all nine tools](docs/USAGE.en.md) · [JSON schemas](docs/tools.json) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Development](CONTRIBUTING.md)

## Scope and data handling

- Use CNY per one unit of foreign currency. Divide quotes per 100 units by 100. Check CNY versus CNH, the bank’s side of the trade and both settlement dates. Count each offset and fee once.
- Rates come from the [ECB daily reference series](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html). Stale or offline data suppresses price alerts. No background monitoring runs after the dashboard is closed. FXGuard does not execute trades, provide live bank prices or guarantee returns.
- The ledger and cache are stored under `.fxguard` in your home directory. Ledger sharing is off by default. Redact data before sending it to an agent, as prompts and tool responses may enter model context. Keep dashboard URLs, backups and company data private.
- For China-specific context, see [SAFE’s risk management guidance](https://www.safe.gov.cn/safe/2024/0830/24924.html), [Circular 15 of 2022](https://www.safe.gov.cn/safe/2022/0520/20982.html), [export hedging cases](https://www.safe.gov.cn/safe/file/file/20240531/8aafe316d3834a97a67d879d2c79e9aa.pdf) and [Bank of China’s FX swap overview](https://www.bankofchina.com/cbservice/cb4/cb41/202511/t20251114_25569753.html) (Chinese). Confirm the underlying exposure, current quotes, credit limits, collateral and approvals with your bank.
- Publicly available for download, installation and use. The original project code has no open-source license. See [rights and data sources](NOTICE.md) and [third-party licenses](vendor/NOTICES.txt).
