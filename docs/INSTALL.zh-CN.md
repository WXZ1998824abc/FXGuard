# 安装 FXGuard 并接入智能体

[中文首页](../README.md) · [使用手册](USAGE.zh-CN.md) · [English installation guide](INSTALL.en.md)

**要做的只有两件事。** 在运行智能体的电脑上安装汇盾，再把它登记为本地 MCP 服务。安装程序不会自动授权智能体读取台账。已有 v1.0 解压版的用户请先看[版本迁移](#upgrade)。

[准备和安装](#setup) · [Codex](#codex) · [DeepSeek Harness](#dsh) · [WorkBuddy](#workbuddy) · [其他客户端](#other) · [验收](#test) · [排错](#help) · [升级与移除](#upgrade)

<a id="setup"></a>

## 1. 选择安装方式

- 在客户端或 Harness 服务进程所在系统安装 [Node.js](https://nodejs.org/en/download)。在终端运行 `node -v`，要求至少 22.13，建议使用 24 或 26 的稳定版本。命令行安装还需 `npm -v` 可用。
- 下列命令在系统终端执行。Windows 可用命令提示符或 PowerShell，macOS 和 Linux 可用终端。使用运行客户端的同一个系统账户。若客户端运行在 WSL、容器或远程主机内，需在同一环境中安装并使用该环境的路径。
- 无需 FXGuard 账号或密钥。智能体自身的登录、模型和工具权限仍由各客户端管理。要在线更新行情，运行进程还需能访问 `www.ecb.europa.eu`。

### 方式 A　从 GitHub 直接安装命令

```sh
npm install -g --ignore-scripts https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/fxguard-local-1.1.0.tgz
fxguard --version
fxguard doctor
```

版本应为 `1.1.0`。`doctor` 预期输出 `"ok": true`、`"tools": 9`、`"calls": 4`。安装包随附运行依赖，无需编译。`-g` 将命令放到当前 npm 全局目录，`--ignore-scripts` 禁止安装生命周期脚本。此时没有修改任何客户端。请使用上面的完整 GitHub 地址。

### 方式 B　下载 ZIP 或离线安装

1. 下载 [FXGuard-1.1.0.zip](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/FXGuard-1.1.0.zip) 和 [SHA256SUMS.txt](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/SHA256SUMS.txt)。请选同名发行附件。GitHub 另行生成的 Source code 压缩包有不同的校验值。
2. 在下载目录校验。Windows PowerShell 用 `Get-FileHash .\FXGuard-1.1.0.zip -Algorithm SHA256`，macOS 用 `shasum -a 256 FXGuard-1.1.0.zip`，Linux 用 `sha256sum FXGuard-1.1.0.zip`。对照清单中的同名行，忽略字母大小写，不一致时停止。
3. 完整解压至可长期保留的目录，例如 `D:\Apps\FXGuard` 或 `~/Apps/FXGuard`。进入含 `fxguard.mjs` 的目录并运行 `node fxguard.mjs doctor`。Node.js 安装好以后，无需再运行 `npm install`。
4. **本页其余命令的开头都把 `fxguard` 换成 `node fxguard.mjs`**。例如 `node fxguard.mjs install workbuddy` 和 `node fxguard.mjs verify workbuddy`。Windows 用户也可双击 **接入智能体.cmd**，按 1、2、3、4 分别选择 Codex、WorkBuddy、Harness 桌面或 Web，Q 退出。**检查智能体接入.cmd** 只验证选定的客户端。
5. 需要离线使用全局命令时，也可下载并核对 [TGZ 安装包](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/fxguard-local-1.1.0.tgz)，在该文件所在目录执行 `npm install -g --offline --ignore-scripts --no-audit ./fxguard-local-1.1.0.tgz`，然后按方式 A 自检。

## 2. 选择你的客户端

先启动客户端一次，完成需要的初始化并关闭正在编辑配置的程序。安装器只处理指定名称，修改已有文件前会生成 `.fxguard-…bak` 备份，可能包含其他服务的凭证，请妥善保管。相同路径重复安装会保留现有注册，同名不同路径会停止。一次指定多个客户端时逐项执行，某一项失败不撤销其他项。

<a id="codex"></a>

### Codex

```sh
codex --version
fxguard install codex
codex mcp get fxguard
fxguard verify codex
```

安装器通过 Codex CLI 添加用户级服务。重开 Codex 或新建会话，在工具列表中查找 `fxguard`。使用自定义 `CODEX_HOME` 时，确保终端与客户端指向同一配置目录。

**仅安装了桌面端或希望手工设置**　运行 `fxguard config codex`，复制输出的 `[mcp_servers.fxguard]` 段到用户配置 `~/.codex/config.toml`，或 `CODEX_HOME` 下的 `config.toml`。先备份并检查不存在同名段。也可以在 MCP 设置中选择本地 stdio 服务，名称填 `fxguard`，命令及两个参数分别使用输出的 `command` 和 `args`。没有 CLI 时跳过 `codex mcp get` 和 `fxguard verify codex`，直接按[验收](#test)在会话内检查。[Codex MCP 文档](https://developers.openai.com/codex/mcp/)

<a id="dsh"></a>

### DeepSeek Harness

按实际使用的档案选一组。在运行 Harness 服务的机器执行，Web 版应在服务端运行命令。在浏览器地址栏中无需填写任何汇盾地址。

| 档案 | 注册 | 验证 | 相对 `DSH_HOME` 的文件 |
| --- | --- | --- | --- |
| 桌面 | `fxguard install desktop` | `fxguard verify desktop` | `profiles/desktop/cordis.patch.yml` |
| Web | `fxguard install web` | `fxguard verify web` | `profiles/web/cordis.patch.yml` |

默认根目录为 `~/.dsh`。也可使用 `dsh-desktop` 和 `dsh-web`。首次加载相应档案后，目录存在时可创建缺失的补丁文件。保存后重启对应进程，确认已启用 MCP 客户端插件。工具名可能显示为 `mcp__fxguard__fx_status`。

**手动接入或使用其他档案**　运行 `fxguard config desktop` 或 `fxguard config web`。备份当前档案的 `cordis.patch.yml`。将输出的 `- insert:` 块追加到顶层列表，与其他补丁左对齐。空列表 `[]` 应替换为这个块，不要覆盖其他补丁或在全局和档案里重复添加。若使用自定义档案，在实际档案内验收。自动移除只处理带安装器标记的块。[Harness MCP 文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/mcp-memory.md)

<a id="workbuddy"></a>

### WorkBuddy

```sh
fxguard install workbuddy
fxguard verify workbuddy
```

1. 启动并初始化 WorkBuddy 后完全退出，包括托盘进程。安装器会在已有的 `~/.workbuddy` 目录中创建或更新 `mcp.json` 的 `mcpServers.fxguard`。Windows 默认位于 `%USERPROFILE%\.workbuddy\mcp.json`。
2. 再次启动，打开「服务管理 / MCP 服务管理 → 我的 MCP → fxguard」。核对 Node 路径、`fxguard.mjs` 绝对路径和参数 `mcp`，再按客户端提示选择信任并启用。不同版本的菜单名称可能略有差异。
3. 若客户端使用其他配置位置，可运行 `fxguard config workbuddy`。在客户端的本地 MCP 配置中合并 `mcpServers` 下的 `fxguard` 一项。使用表单时按输入框分别填写命令和两个参数。若客户端另行要求单次调用许可，请按需确认。[WorkBuddy 连接器文档](https://open.workbuddy.cn/docs/connector)

<a id="other"></a>

### 其他支持本地 MCP 的客户端

`fxguard config mcp` 输出通用 `mcpServers` JSON。`fxguard config vscode` 输出 VS Code 的 `servers` JSON，可合并到用户 MCP 配置或 `.vscode/mcp.json`。生成内容中的路径属于当前电脑，请勿提交到公共仓库。仅合并新条目，不要覆盖其他服务。[VS Code MCP 配置](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)

客户端应通过 **stdio** 启动 Node，参数一为入口绝对路径，参数二为 `mcp`。`fxguard ui --open` 提供的是本机工作台，启动网址含临时令牌，不能作为 MCP URL。只接受远程 HTTP 的平台无法直接使用本地安装包。

<a id="test"></a>

## 3. 验收真实调用

- `fxguard check workbuddy` 只看登记状态。`fxguard verify workbuddy` 严格检查本机 Node、脚本与参数，用 MCP SDK 另起进程完成握手、列出工具并调用状态、订单、展期和离线汇率。按需替换客户端名。自定义环境变量、包装脚本或其他路径可能使严格校验失败。
- 宿主是否允许实际调用，请重启后在新对话中发送以下内容，并查看工具调用详情。不要只凭聊天回复判断安装成功。

> 请实际调用 fxguard 的 fx_status，告诉我版本及 9 个工具名。再调用 fx_rates，参数为 {"currencies":["USD","EUR","JPY"],"days":1,"offline":true}，说明 asOf、origin 和 stale。工具不可用时请直接说明。

应看到 `fx_status` 和 `fx_rates` 两次调用。离线返回 `stale: true`、`alerts: []` 正常。下一步可试[美元订单与展期案例](USAGE.zh-CN.md#order)，或运行 `fxguard ui --open` 查看示例。

<a id="help"></a>

## 4. 遇到问题

| 现象 | 检查和处理 |
| --- | --- |
| PowerShell 禁止运行脚本 | 保持系统执行策略不变，改用 `npm.cmd` 和 `fxguard.cmd`，或使用命令提示符。 |
| 找不到 fxguard 或安装权限不足 | 重开终端，运行 `npm prefix -g`。Windows 检查该目录，macOS 和 Linux 检查其 `bin` 子目录是否在 PATH。也可直接用 ZIP 版。 |
| 无法下载或更新行情 | 分别检查 GitHub 发行附件和 ECB 的网络访问。下载受限时可在另一台电脑校验并转移离线包。过期价格不会触发即时预警。 |
| 未发现档案、路径冲突或不支持配置格式 | 确认客户端及所属账户、档案和安装方式。已存在另一份注册时先按下节迁移。遇到自定义目录、符号链接或特殊配置时使用 `config` 手工合并。 |
| 自检成功但智能体里没有工具 | 确认目标档案已加载、服务受信任、当前模型和团队策略允许 MCP。完全退出后重开，检查工具开关和调用详情。 |
| 手动运行 `fxguard mcp` 后没有输出 | stdio 进程正在等客户端协议消息。按 Ctrl+C 退出，自检用 `fxguard doctor`。 |

<a id="upgrade"></a>

## 5. 迁移、升级与卸载

1. 关闭工作台及客户端，安全备份 `~/.fxguard` 或自定义 `FXGUARD_HOME` 下的数据。安装目录和数据目录分开。所有命令只列出实际接入的目标。
2. **原版 ZIP** 在旧目录运行 `node scripts/connect.mjs --remove codex workbuddy desktop web`，再移动目录或切换为命令行安装。**新版** 可用 `fxguard uninstall workbuddy` 先解除对应接入。手工加入的配置按原位置移除对应项。
3. **更新** 安装新发行包，运行 `fxguard doctor`，对所需目标重新 `install` 和 `verify`。如果 Node 安装路径即将改变，先用旧环境解除接入，以免旧绝对路径失效。
4. **移除程序** 解除所有相关注册后，命令行版执行 `npm uninstall -g fxguard-local`，解压版移走解压目录。解除接入不会删除本地台账，首次创建的配置文件可保留为空。若要恢复旧配置，先退出客户端，核对备份与当前文件的差异，保留后来添加的服务。

[下一步，查看使用手册](USAGE.zh-CN.md) · [数据来源和权利说明](../NOTICE.md)
