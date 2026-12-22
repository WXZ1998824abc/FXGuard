# Install FXGuard and connect an agent

[English home](../README.en.md) · [User guide](USAGE.en.md) · [中文安装教程](INSTALL.zh-CN.md)

Install the program on the machine running the agent, then register the local MCP server with each client you use. Registration leaves ledger sharing off by default. If you already use the v1.0 ZIP, read [migration](#upgrade) first.

[Install](#setup) · [Codex](#codex) · [DeepSeek Harness](#dsh) · [WorkBuddy](#workbuddy) · [Other clients](#other) · [Test](#test) · [Troubleshoot](#help) · [Update and remove](#upgrade)

<a id="setup"></a>

## 1. Install the program

- Install [Node.js](https://nodejs.org/en/download) on the machine running the client or Harness server. Check `node -v` for 22.13 or newer. Recent Node 24 or 26 builds are recommended. For option A, check `npm -v` as well.
- Use Command Prompt or PowerShell on Windows, or a terminal on macOS or Linux. Use the same OS account as the client. For a client running inside WSL, a container or a remote host, install there and use paths visible inside that environment.
- No FXGuard account or key is required. Each client manages its own sign-in, model and tool permissions. The online rate feed needs access to `www.ecb.europa.eu`.

### Option A. Install the command from GitHub

```sh
npm install -g --ignore-scripts https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/fxguard-local-1.1.0.tgz
fxguard --version
fxguard doctor
```

Expected version is `1.1.0`. Check for `"ok": true`, `"tools": 9` and `"calls": 4`. The package bundles the runtime. The `-g` flag installs the executable into your npm global prefix and `--ignore-scripts` disables lifecycle scripts. Use the full GitHub URL above. No agent settings have been changed yet.

### Option B. Use a ZIP or install offline

1. Download [FXGuard-1.1.0.zip](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/FXGuard-1.1.0.zip) and [SHA256SUMS.txt](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/SHA256SUMS.txt). Select the named release asset. GitHub’s automatically generated source archives have different hashes.
2. In your download folder, run `Get-FileHash .\FXGuard-1.1.0.zip -Algorithm SHA256` in PowerShell, `shasum -a 256 FXGuard-1.1.0.zip` on macOS or `sha256sum FXGuard-1.1.0.zip` on Linux. Compare the result with the same filename in the checksum file, ignoring letter case. Stop if they differ.
3. Extract the entire archive to a permanent location such as `D:\Apps\FXGuard` or `~/Apps/FXGuard`. In the directory containing `fxguard.mjs` run `node fxguard.mjs doctor`. With Node installed, there is no dependency setup.
4. **Replace the leading `fxguard` in all subsequent commands with `node fxguard.mjs`**. For example, run `node fxguard.mjs install workbuddy` and `node fxguard.mjs verify workbuddy`. On Windows, you can double-click **接入智能体.cmd** to register and verify one client. Choose 1 for Codex, 2 for WorkBuddy, 3 for Harness Desktop, 4 for Harness Web or Q to exit. **检查智能体接入.cmd** performs verification only.
5. For the global command on an offline machine, download and check the [TGZ archive](https://github.com/WXZ1998824abc/FXGuard/releases/download/v1.1.0/fxguard-local-1.1.0.tgz) instead. In the same folder, run `npm install -g --offline --ignore-scripts --no-audit ./fxguard-local-1.1.0.tgz` and run the self-test from option A.

## 2. Register a client

Launch the client once to initialize its profile. Exit the client and close any settings editors before installation. The installer edits only the named targets and backs up existing files as `.fxguard-…bak` before changes. Keep backups private because other servers may store credentials there. Repeating a matching registration is safe. A conflicting registration stops changes for that client. When installing multiple clients, successful entries remain in place if another one fails.

<a id="codex"></a>

### Codex

```sh
codex --version
fxguard install codex
codex mcp get fxguard
fxguard verify codex
```

The installer uses the Codex CLI to add a user-level server. Reopen Codex or start a new session. Check for `fxguard` in the available tools. If you set `CODEX_HOME`, use the same directory for the terminal and the client.

**Desktop only or manual setup**　Run `fxguard config codex`. Back up `~/.codex/config.toml`, or `config.toml` under `CODEX_HOME`. Merge the printed `[mcp_servers.fxguard]` section exactly once. In a graphical MCP settings form, choose local stdio, use `fxguard` as the name, then enter the printed command and two arguments in their respective fields. Without the CLI, skip `codex mcp get` and `fxguard verify codex` and use the [in-chat test](#test). See [Codex MCP documentation](https://developers.openai.com/codex/mcp/).

<a id="dsh"></a>

### DeepSeek Harness

Select the profile you use. For the web profile run these commands on the machine hosting the Harness process.

| Profile | Register | Verify | File under `DSH_HOME` |
| --- | --- | --- | --- |
| Desktop | `fxguard install desktop` | `fxguard verify desktop` | `profiles/desktop/cordis.patch.yml` |
| Web | `fxguard install web` | `fxguard verify web` | `profiles/web/cordis.patch.yml` |

The default root is `~/.dsh`. Aliases `dsh-desktop` and `dsh-web` also work. The installer can create a missing patch file once the selected profile directory exists. Restart the corresponding process and ensure the MCP client plugin is enabled. Tool names may include a prefix such as `mcp__fxguard__fx_status`.

**Manual installation or a custom profile**　Run `fxguard config desktop` or `fxguard config web`. Back up the profile’s `cordis.patch.yml`. Append the printed `- insert:` block as another top-level list item. Replace an empty `[]` with the block. Preserve existing patches and avoid registering in both the global and profile layers. For a custom profile, verify inside that profile. Automatic removal only handles blocks marked by the installer. See the [Harness MCP guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/mcp-memory.md).

<a id="workbuddy"></a>

### WorkBuddy

1. Open WorkBuddy once and complete setup. Quit it fully, including the tray process. The installer will create or update `mcpServers.fxguard` in `~/.workbuddy/mcp.json` when the directory exists. The default Windows path is `%USERPROFILE%\.workbuddy\mcp.json`.
2. Run the commands below. Restart WorkBuddy and open MCP service management → My MCP → fxguard (MCP 服务管理 → 我的 MCP → fxguard). Check the Node binary, absolute script path and `mcp` argument before trusting and enabling the server. Labels can differ by release.
3. If the client uses another configuration location, run `fxguard config workbuddy`. Merge only the `fxguard` entry under `mcpServers`. For a form, enter the command and both arguments separately. Approve individual tool requests only as needed. See the [WorkBuddy connector guide](https://open.workbuddy.cn/en/docs/connector).

```sh
fxguard install workbuddy
fxguard verify workbuddy
```

<a id="other"></a>

### Other local MCP clients

Use `fxguard config mcp` for clients accepting `mcpServers` JSON. Use `fxguard config vscode` for the `servers` format in VS Code user settings or `.vscode/mcp.json`. Merge the new entry without removing other servers. The generated paths are specific to your machine. Keep them out of public repositories. See the [VS Code MCP reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

The client should start Node over **stdio** with two arguments, the absolute entry path and `mcp`. The URL from `fxguard ui --open` contains a temporary dashboard credential. Keep it private. It cannot serve as a remote MCP endpoint. Clients limited to remote HTTP cannot directly launch this local package.

<a id="test"></a>

## 3. Verify the connection and first call

- `fxguard check workbuddy` inspects registration. `fxguard verify workbuddy` checks the expected Node and script paths and arguments, then starts the registered command via the MCP SDK. It initializes the server, lists tools and calls status, order analysis, rollover and offline rates. Substitute your target name. Custom environment variables, wrappers or different paths may fail this strict check.
- Confirm that the actual host allows the tools. Restart it, open a fresh conversation and send the following. Inspect the tool call details in the client.

> Call fx_status on fxguard and give me its version and the nine tool names. Then call fx_rates with {"currencies":["USD","EUR","JPY"],"days":1,"offline":true}. Report asOf, origin and stale. Tell me if either tool is unavailable.

Expect two tool calls. Offline rates should include `stale: true` and `alerts: []`. Continue with the [worked order and rollover examples](USAGE.en.md#order) or run `fxguard ui --open`.

<a id="help"></a>

## 4. Troubleshoot

| Symptom | Action |
| --- | --- |
| PowerShell blocks scripts | Use `npm.cmd` and `fxguard.cmd` or Command Prompt. You can keep your execution policy. |
| Command missing or permission denied | Reopen the terminal. Run `npm prefix -g`. Check that the prefix on Windows or its `bin` directory on macOS and Linux is on PATH. The ZIP also works without global installation. |
| Download or live refresh fails | Check access to GitHub release assets or the ECB feed separately. Transfer a verified archive from another machine for offline use. Old prices suppress rate alerts. |
| Missing profile, conflicting name or unsupported format | Check the active account and profile. If another copy is registered, follow migration below. Use manual configuration for custom paths, symlinks or complex settings. |
| Self-test passes but no tools appear | Check the active profile, local trust, tool switches, model settings and organization policies. Fully quit, reopen and inspect the tool call details. |
| Nothing appears after `fxguard mcp` | The process waits for protocol messages on stdin. Use Ctrl+C to quit, then run `fxguard doctor` for an interactive check. |

<a id="upgrade"></a>

## 5. Migrate, update or remove

1. Close the dashboard and clients. Securely back up `~/.fxguard` or the directory selected by `FXGUARD_HOME`. Program files and ledger data are stored separately. Include only the targets you use in the commands below.
2. **From the v1.0 ZIP**, run `node scripts/connect.mjs --remove codex workbuddy desktop web` in the old directory before moving it or switching to the global command. For **v1.1**, use a command such as `fxguard uninstall workbuddy`. Remove any manually added sections in the file where you added them.
3. **Update** by installing the new release, running `fxguard doctor` and repeating `install` and `verify` for the selected clients. If changing the Node path, deregister using the old environment first.
4. **Remove the program** after deregistration. Use `npm uninstall -g fxguard-local` for the global command or move the extracted folder out of use. Deregistration preserves ledger data. Newly created configuration files may remain empty. To restore a backup, close the client and compare it with the current file so you preserve subsequent additions.

[Continue to the user guide](USAGE.en.md) · [Rights and data sources](../NOTICE.md)
