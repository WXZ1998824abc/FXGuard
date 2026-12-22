# 权利与数据来源

本仓库公开供下载、安装和运行。项目原创部分未授予开源许可。依赖库和外部数据分别受各自的授权条件约束。

FXGuard is publicly available for download, installation and use. No open-source license is granted for the original project code. Bundled third-party software is subject to [its own licenses](vendor/NOTICES.txt). Historical rates were converted to JSON from the [ECB reference series](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml). The ECB makes the source data available free of charge under [its terms](https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html). FXGuard calculates the cross rates, volatility and alerts independently. Sample orders and bank quotes are fictional.

## 运行依赖

`vendor/` 下的三个 JavaScript 模块及 `web/zip.mjs` 由 [构建脚本](scripts/build.mjs) 生成。版本、版权与许可文本见 [vendor/NOTICES.txt](vendor/NOTICES.txt)。维护者更新依赖后应重新生成并核对这些声明。

## 行情和样例

[ECB 欧元外汇参考汇率](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)可在欧洲中央银行官网免费获取。[随包历史数据](data/ecb-reference.json)来自 [ECB 原始 XML](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml)，由本项目转换为 JSON。各外币对人民币的交叉汇率、历史波动率和风险提示均由汇盾自行计算。数据使用请参阅 [ECB 使用条件](https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html)。

示例订单、模拟银行报价、截图中的企业名称和测试数据仅用于演示。实际交易需向银行核对交易方向、期限、适用条件与有效报价。
