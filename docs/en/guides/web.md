# Using Kimi Code in the browser

Kimi Code Web is the browser-based graphical interface built into Kimi Code CLI: run `kimi web` in a terminal, and you can start sessions, chat, handle approvals, and review file changes in a browser — a friendlier interface, while regular sessions and their data still live entirely on your machine. Hosted Chat sessions run in Kimi Hosted Agents.

![Kimi Code Web UI](../../media/kimi-web-ui.jpg)

## Getting started

<div class="step">
<span class="step-num">1</span> <strong>Install Kimi Code CLI and log in</strong>

`kimi web` is a built-in CLI command — it isn't available without the CLI. See [Getting started](./getting-started.md) for installation and login.
</div>

<div class="step">
<span class="step-num">2</span> <strong>Run <code>kimi web</code> in a terminal</strong>

If you're already in the CLI, you can also type `/web` to hand the current session off to the browser.
</div>

<div class="step">
<span class="step-num">3</span> <strong>The web UI opens in your default browser once ready</strong>

The startup banner prints the access URL — if the browser doesn't open by itself, copy this URL and open it manually:

```text
Local:   http://127.0.0.1:58627/#token=...
Token:   ...
Stop:    Ctrl+C
```

::: warning
The `#token=` fragment is the access credential — don't share it. Stop the server with `Ctrl+C` in the terminal.
:::
</div>

### Startup options

| Option | Description |
| --- | --- |
| `--port <port>` | Bind port; defaults to `58627`, auto-increments when taken |
| `--host [host]` | Let phones, tablets, or other computers on the same LAN access the web address; you can also specify an IP, e.g. `--host 192.168.1.10` |
| `--no-open` | Don't open the browser when ready |
| `--log-level <level>` | Enable server logs at the given level; off by default |

### Common slash commands

| Slash command | Description |
| --- | --- |
| `/new` | Start a new session |
| `/goal` | Enter Goal mode and keep working toward the same objective across turns |
| `/compact` | Compact the current session's context |
| `/tower` | [Tower multi-agent collaboration](./tower.md) (experimental); `/tower <base-branch>` sets the base branch without sending an objective |
| `/export` | Export the session content and troubleshooting logs as a ZIP |
| `/remote-control` | Enable remote control to access the local web session remotely |

## Relationship with the CLI

The web UI and the CLI share the same login state, configuration (`config.toml`), and session data. Browser tab titles show the current project and session so you can distinguish tasks across tabs.

Sidebar pins, order and layout, and whether you finished onboarding are kept in `ui-preferences.json` in your data directory (`~/.kimi-code/ui-preferences.json` by default) rather than in the browser, so Web on another port, Desktop, and Remote Control all show the same ones. Settings a browser already had are carried over the first time it connects.

The web UI supports only a subset of the CLI's slash commands — see [Common slash commands](#common-slash-commands) above. Everything else usually has a point-and-click equivalent in the UI (the settings page, the model picker, the account menu, the task panel).

### Hosted Chat {#hosted-chat}

Chat is available by default on desktop and web and no longer appears under experimental features. An old `hosted_chat = false` setting or `KIMI_CODE_EXPERIMENTAL_HOSTED_CHAT=0` environment variable does not disable Chat. The sidebar shows **Work** for projects and regular sessions and **Chat** for hosted sessions and their history. **Research Templates** in Chat offers prompt cards for securities work.

Chat still requires a KHA API key. If the key is missing when you open Chat, Kimi Code opens **Settings → Model Providers**. Under **Kimi Hosted Agents**, save a KHA API key with access to hosted agents. The key is stored in the server’s local configuration directory, and you can return to Chat as soon as you save it. `KIMI_HOSTED_AGENTS_API_KEY=YOUR_API_KEY` remains available as a fallback; the saved key takes priority.

Select a card in **Research Templates** to open a new session with its prompt filled in and a suitable agent selected from the available options. You can edit the prompt or switch agents before sending. In **Chat**, select **New Session**, type a message, and send it to create a hosted session and start the first task. Chat generates the title from your first message. When **金融投研建模助手** is available, Chat selects it by default and gives the project version priority if both versions are available. Otherwise, Chat tries to select a default agent. Use the selector at the bottom right of the message box to switch the agent for this session. Choose the execution environment for the next session in **Plugins**.

The **华泰证券 · 研序** new session page offers four templates for reviewing the market, comparing companies, tracking an industry, and preparing a morning briefing. Select a card to fill the message box with an editable prompt. In **Deep Research**, you can enter a question, add attachments, or start with a template for industry research, company comparison, financial quality, or policy impact. Edit the prompt and select **Start research** to start a hosted session with the official Financial Deep Research Agent. Research and regular Chat drafts are saved separately. You can reopen a research session from the Chat history.

In **Plugins**, select an agent to browse the full skill and plugin catalog. The items currently linked to the agent are checked. You can add or remove links for project agents. **Save configuration** creates a new agent version in KHA. New sessions use the latest version, and existing sessions use the version they started with. Official agent configurations are read-only. Select **Back to new session** to continue your draft.

Use the plus button to add files of up to 20 MiB each. A new Chat opens as soon as its session is created, and shows progress while uploading attachments and sending the first message. Files are attached before the first message is sent. Kimi Code saves the conversation list and previously loaded messages on the device where it runs. It saves confirmed messages from running conversations even after you close the browser, while the local service is running. When you reopen a conversation, Kimi Code displays local history first and then receives new messages. When the service restarts, it resumes receiving new messages from unfinished conversations. To get changes from another device, use the sync button in the list or conversation header. The controls below each message let you copy its text and see when it was sent. The **Thinking** section for each turn is collapsed by default. Expand it to see the thinking, tool calls, and their results. Drafts and edits to text output files are saved in this browser. You can stop a running task or explicitly resubmit the last message after a failure.

The output panel lists delivered, versioned KHA artifacts and files in the remote `output` directory. You can edit and export local copies of text files, preview PDFs and images, and download other formats.

Hosted Chat runs in the cloud and does not need a local working directory. KHA controls remote file availability and account permissions.

How the two sides compare:

<div class="feature-compare-table">

| Feature | CLI | Web | Notes |
| --- | --- | --- | --- |
| Streaming chat | ✓ | ✓ | Web renders rich formats incrementally (tables, code highlighting, diffs, tool cards) |
| Session management | ✓ | ✓ | Web lets you archive less-used sessions away; the archive page sorts them by time and you can restore them anytime; the Open / Done / Workspaces tabs are a Lab experiment (off by default) — enable them on the settings Lab page |
| Approvals | ✓ | ✓ | Web handles them with clicks in the UI — no commands needed |
| Background tasks | ✓ | ✓ | Web shows live progress in the task panel |
| Files and changes | ✓ | ✓ | Web has a changed-files summary card and per-file diffs. In a regular project session, click **+** in the right panel and choose **Changes** to see Git working tree changes. |
| Settings | ✓ | ✓ | Web adds a settings UI (providers, account & usage, Lab experiments) |
| Mobile layout | — | ✓ | With LAN sharing on (`--host`), it works in phone browsers on the same network |

</div>

## Previewing documents

The file panel previews Office documents, PDF, CSV, images, audio, and video by default in the Web UI, desktop app, and [Remote Control web UI](./remote-control.md). No experimental setting is needed.

Clicking a file in the file tree keeps a tab named after the file. Clicking the same file again activates its existing tab and reloads the file content. You can switch, reorder, and close tabs individually, including in projects without a session. Switching tabs preserves the preview position of open files. Hidden audio and video pause; switch back to resume playback from the same position. Closing a tab releases its preview resources.

Maximize a file, diff, or other preview panel in the desktop app or Web UI, then click the "Tell Kimi what to do" capsule at the bottom to show the current main conversation's history and message box. Scroll up to read previous messages and load older history as needed. Switching between these preview tabs preserves your unsent draft and whether the overlay is expanded or collapsed; collapsing it also keeps your draft. Dashboards do not show the chat overlay. Switch back to chat when needed; **用对话修改** (Modify in chat) on a custom dashboard carries the selected content's context with you.

Browser and terminal panels are available only in the desktop app and use the same capsule. Browser chat floats over the original webpage. Expanding or collapsing it preserves the webpage's dimensions and scroll position, and the webpage outside the overlay remains clickable, editable, and scrollable.

You can send messages, stop the current response, and handle approvals in the overlay. Approval requests and questions that need your response open it automatically. Side chats keep their own message box. The overlay is not shown in the mobile layout.

Before a session has started, your first message creates one in the current project. The usual [permission modes](./interaction.md#the-three-permission-modes) and project trust checks still apply.

| Type | Supported formats |
| --- | --- |
| Documents and spreadsheets | DOCX, XLSX, PPTX, PDF, CSV |
| Images | PNG, JPEG, GIF, WebP, SVG, AVIF, BMP, ICO |
| Audio | MP3, WAV, M4A, AAC, OGG, FLAC, Opus |
| Video | MP4, WebM, OGV |

Audio and video use the browser's playback capabilities. Playback depends on the file's codecs and browser support; for example, prefer H.264 video and AAC audio in MP4 files. Unsupported codecs show an error, and the original file remains available to download. Media does not autoplay and is read on demand during playback and seeking. If another app changes the file while it is open, click it again in the file tree to reload its content. After more than 24 hours offline or asleep, you may need to close and reopen the tab.

Previews are read-only, leave the original file unchanged, and do not use a third-party document conversion service. The download button saves the complete original file. Desktop environments that support native file opening also show "Open in default app". Full-document search and printing are not available in the preview; download the file and open it in another app for those features.

HTML content embedded in DOCX files is not displayed in the preview. Download the original and open it in another app to view that content.

DOCX, XLSX, PPTX, and image previews have a 10 MiB limit (10,485,760 bytes). With previews enabled by default, images larger than 10 MiB that the previous viewer could display inline are now rejected. You can still download the complete original or open local files in the default app on desktop environments that support native file opening. This new limit does not apply to PDF, audio, or video.

CSV files can switch between table and source views; file links with line numbers open the source at the original file line. For CSV files larger than 10 MiB, only the first 10 MiB of source is shown with a truncation notice. Downloads still contain the complete file.

## Securities workspace {#securities-workspace}

The Yanxu new-chat page and the **插件** (Plugins) sidebar entry are available by default on desktop and web, with Chinese interface text. This feature is generally available and no longer appears under experimental features. The old `securities_workspace` setting and `KIMI_CODE_EXPERIMENTAL_SECURITIES_WORKSPACE` environment variable no longer control its visibility.

On desktop, select a preset in **Work → 工作台** (Workbenches), enter a name, and confirm to start a new session. The default workbench is for general questions, organizing materials, and drafting documents.

When you select **新建会话** (New session), the app preselects an available workbench. Use the picker below the composer to switch workbenches. If none are available, the app creates a default workbench when you send your first message. To continue an existing session, select it under **我的工作台** (My workbenches) in the sidebar.

Hover over a workbench name to rename or archive it. After confirming the archive, you can restore workbenches and sessions in **Settings → Archived sessions**.

On the web, use the work-context control below the composer to choose a workspace and execution environment. When you choose a morning brief, daily industry intelligence, or another suggested task, add the scope, dates, and materials it needs.

In **插件**, find capabilities by category or keyword. **数据与工具** (Data and tools) shares its catalog and installation status with **Plugins** in Settings. Open a plugin's details to install, enable, or authorize it. Once enabled, select **在对话中使用** (Use in conversation). Coverage depends on each service and account permissions.

**Kimi 金融插件** (Kimi finance plugins) links to official entries for plugins such as Wind and iFinD. Select **在 Kimi 市场查看** (View in the Kimi marketplace), then sign in to Kimi to install or authorize the plugin.

Under **开源金融插件** (Open-source finance plugins), choose **安装 MCP** (Install MCP), review the prefilled configuration, and select **验证并安装** (Verify and install). Once the connection succeeds, open the plugin details and select **在对话中使用** (Use in conversation). Add the securities, dates, and data you need before sending. Each plugin card lists its runtime requirements. Enabled and authorized Kimi Datasource installations can also query Wind, Hundsun Gildata, and Xinhua Finance.

Select **新增** (Add) to enter a plugin source, paste or upload an MCP configuration, connect a read-only HTTP GET business API, or import a model provider. Business APIs expose the `fetch_data` tool through an MCP plugin and require Node.js 18 or later on the server's `PATH`. For APIs that require a bearer token, use HTTPS and configure the token in a server environment variable. Imported models are available in the model picker.

Zerone skills appear under **全部** (All) and **机构** (Organization). When a skill provides a Chinese name, it appears on the card and in the details, as with 金融情绪分析 (Financial Sentiment Analysis). For supported entries, select **安装** (Install) to download and register the skill and its bundled scripts and templates. After installation, select **使用技能** (Use skill) under **机构** (Organization) to open a conversation. See the source guide for any additional apps or account setup.

You can install the workspace version of a Kimi finance workflow or open the original from its details. Installed workspace workflows are available under **我的** (Mine).

For an open-source finance skill, preview the instructions and choose **安装技能** (Install skill). Once installed, it appears in **我的** (Mine). Select **使用技能** (Use skill) to prefill its native skill command in a workspace conversation. Add your research subject and materials before sending. Other installed workspace skills add their instructions to the conversation. Skills such as meeting-note organization request an editable Markdown file. Check the file link in the reply to confirm the saved result.

**上传技能** (Upload skill) accepts Markdown files and ZIP archives containing one `SKILL.md`. Uploads are limited to 5 MB and skill instructions to 1 MB. Review the name, purpose and instructions, then choose **安装到我的技能** (Install to my skills). Instructions are added to the conversation as a prompt. Role selections, workspace associations and manually uploaded skills are stored in the current browser. Native skills are installed on the server and managed under **Plugins** in Settings.

In **Work → Workbench**, select **Customize workbench** on a preset card or **Derive from this version** on a saved card. Confirm to open a new builder session based on that card. Describe changes to pages, tabs, skills, prompts, or dedicated tools in the conversation, or select a recommendation to fill in an editable prompt. Review the draft in the right pane, then select **Enable in project** when it is ready. Sessions in that project share the enabled workbench version. Publishing through Workbench Hub is planned.

With the Kimi Datasource plugin enabled, try asking the builder to “Add a tab after Follow-ups showing the Shanghai Composite closing prices for the last 30 trading days, with a refresh button.” The draft previews the layout. Data loads only after you enable the version in the project. Pages can show Shanghai and Shenzhen stock quotes and daily stock and index prices through the previous day. You can also specify a refresh interval of 60 to 86,400 seconds or ask Kimi to query the same data in chat.

Other MCP tools run through chat. Select the tool button on the page, review the request, and confirm to put it in the composer. Send the message and approve the operation if prompted. Once the result is saved to the workbench, the page can reload the records.

## Dashboard {#workspace-dashboard}

Select **Work → Dashboard** in the sidebar. Your first visit opens the securities preset with global indices, a watchlist, daily candles and volume, an A-share sample heatmap, and market clocks. The dashboard interface is in Chinese. Saved market cards remain accessible from the dashboard list.

Drag a card's title to move it, drag its lower-right corner to resize it, and press `Escape` to cancel a drag. Grid and free layouts are saved separately. Narrow screens use a single-column view without overwriting the desktop layout. Focus the move handle and use arrow keys to move, or `Shift` + arrow keys to resize. Create blank or preset dashboards, edit titles, add or duplicate cards, undo removal, and expand cards. Restoring a preset first explains what will be replaced.

Edit a watchlist to search securities by name or code, then check their market and currency before adding them. Reorder or empty the list; selecting a security changes only its explicitly linked chart. Charts support 60, 150, or 300 days, moving averages, and price adjustment. Indices use unadjusted data. Heatmaps cover the selected sample, not the whole market. Market clocks estimate regular sessions without a holiday calendar.

Enable the Kimi Datasource plugin in a trusted project and sign in to use its A-share watchlist quotes and its unadjusted or forward-adjusted daily candles for supported Shanghai, Shenzhen, Hong Kong, and Nasdaq stocks. Choose an execution project first on a global dashboard. Search, indices, and heatmaps use public Tencent Finance data. The dashboard can also fall back to Tencent when the plugin has no usable data. Cards share the Kimi Datasource label, and the API's `source` field records the actual provider.

The dashboard shows source timestamps. The latest Tencent daily candle may still be in progress. A failed refresh keeps the last successful data and shows the failure. Fetch time never replaces quote time. Automatic refresh runs only while the page is visible. Background updates require a separate scheduled task.

The dashboard has no chat input. Choose an execution project and click **用对话修改** (Modify in chat) to open a new chat with the dashboard, selected card, or HTML element context in its draft. Add your instructions and send them yourself; opening the chat does not call the model. Changes use the project's existing trust and approval rules.

Custom HTML supports styles, SVG charts, and DOM interactions such as buttons and inputs. Scripts run in a separate environment and use a host bridge for saved state and data. Direct network access, external libraries, Canvas, and scripts that depend on browser layout are unavailable. Open **管理数据来源** (Manage data sources) on the card to explicitly select and authorize project files or existing tasks. Changed or removed sources require fresh authorization before reuse. Task runs require confirmation. Syntax validation failures preserve the current version; runtime errors appear in the card, with rollback to the previous version available.

Dashboards, layouts, and card state are stored on the current host and survive restarts or browser changes. Simultaneous edits report a conflict and reload rather than silently overwriting another client. Existing project market cards remain accessible from their dashboard entry.

### Saved market cards

Open **Dashboard** from the sidebar to see saved market cards from all visible projects in the desktop app or browser. On a narrow screen, open it from the switcher at the top of the page. Each card shows its project and remains available after you close the original chat. Select a card to see its closing price, trade date, and source.

While chatting, open **Dashboard** from the right panel launcher or its **+** menu to see only the current project's market cards. Card details, refresh actions, and price evidence open beside the chat.

If an additional directory is missing or is no longer a directory, market cards in other healthy directories remain readable. The dashboard reports additional directories it cannot read. Restore the directory or correct the project's directory settings, then click **Retry** to check again. Creating a card requires checking every project directory for duplicates; creation is rejected while a directory is unavailable and can be retried after it recovers.

Before creating a card, install and enable the [Kimi Datasource plugin](../customization/plugins.md) and sign in within the environment you are using. Currently, cards support normally listed Nasdaq ordinary shares, with prices from `stock_finance_data`. In a project chat, specify the security code, exact date, and adjustment, and explicitly ask to save a market card. For example:

```
Get the unadjusted daily closing price of Apple AAPL.O for 2026-12-07 and save it as a market card titled "Apple closing price".
```

After creating a card, say "Refresh the market card we just saved" in the same chat. When the agent saves a card or accepts its refresh, a market-card artifact appears below the reply. Select **Open in side panel** to view that card beside the chat. Repeated operations on the same card within one reply produce a single artifact. The artifact confirms the save or accepted refresh; check the card's status to see whether a new quote is ready.

**Refresh** queries the current date in the exchange's time zone; it does not fall back to the latest trading day. Current-day unadjusted quotes are checked against Yahoo Finance's regular trading session and closing price. If the session has not closed, verification is unavailable, or prices disagree, the successful value is not replaced. Historical dates support unadjusted, forward-adjusted, and backward-adjusted prices; current-day adjusted prices are not yet supported. A closing price is the source's published daily close and may be revised later.

Open **Price evidence** for the query behind the displayed price, or **Linked table** to preview the CSV from that same query. **Latest attempt** shows the requested date and status of the most recent query. If a query returns no data, fails validation, fails to complete, or is interrupted, the card keeps the last successful price, trade date, and linked table. A card with no successful result shows **No data** and offers the latest attempt when available.

## Task center {#task-center}

Task Center is available by default, without selecting a project first. Open **Task Center** in the sidebar to see tasks from all visible projects, grouped by project; remote projects also show their device. If you have no projects yet, add one from the empty page. An offline project or a failed request does not prevent viewing tasks from other projects.

Choose **Create in conversation** beside the relevant project, then ask the agent to schedule a prompt in an existing conversation. Return to Task Center to see each card's summary, source conversation and next run time. Select the task title to open its full instruction, schedule and execution history; closing the details returns you to the same card position in the overview.

After a scheduled task is successfully created or changed in a conversation, a task card appears below the reply. Select the card or its **Open** button to view task details over the current conversation; close the dialog to continue where you left off.

Keep the host running with the source conversation loaded. When the conversation is idle, it accepts one scheduled prompt at a time with its existing model, permissions and working directory. Open the original conversation to handle approvals. Reading the list, task details or execution history leaves an unloaded conversation asleep. Opening its conversation or previewing one of its session files can load it and resume scheduling.

From the card's top-right menu or the task details, **Run now** queues one extra execution of the saved prompt. A busy conversation can queue it, but a task with an unresolved execution cannot accept another run. Manual runs preserve the next scheduled time and the one-time firing opportunity. By default, a recurring plan ends on the first scheduled handoff at or after seven days from creation. **Cancel future schedule** also cancels scheduled work still queued for handoff. Work already handed off and accepted manual requests continue.

An accepted request has an execution ID. Open its details to follow its status and check the referenced conversation, file or market result against your goal. **Needs review** means that the recorded evidence cannot confirm the handoff or outcome. Kimi Code does not retry automatically. While the execution is unresolved, the same schedule blocks manual retries. Check the original conversation. If you still need the work, create a new schedule there and cancel the old schedule if it is still active. An empty quote refresh keeps the last successful value. Older tasks can have gaps in their history. The former `workspace_task_center` experimental setting no longer hides the center or disables execution history. Existing schedules and recorded executions survive a restart. See [Scheduled tasks](../reference/tools.md#scheduled-tasks).

## Security notes

- **Set a parallel credential**: when binding a LAN address, also set the `KIMI_CODE_PASSWORD` environment variable; the server then rate-limits authentication failures automatically.
- **Don't disable authentication entirely**: `--dangerous-bypass-auth` turns off all authentication — anyone who can reach the port can control your sessions, file system, and shell. Only use it on trusted networks or behind your own authenticating proxy. See the [kimi command reference](../reference/kimi-command.md#kimi-web).

## FAQ

### The port is already taken

Nothing to do. `kimi web` automatically retries with the next port (58628, 58629, …) — just use the address printed in the startup banner.

### The URL won't open in the browser

First check the server is still running in the terminal (it runs in the foreground there). Copy the full URL including the `#token=` part; opening only `http://127.0.0.1:58627` lands on a token input page, where pasting the `Token` value from the banner also works.

### How to recover from an invalid token

Run `kimi web rotate-token` to generate a new token, then open the new banner URL. All running instances switch to the new token automatically — no restart needed.

### Other devices on the same Wi-Fi can't connect

Make sure you started with `--host` (bare is fine), and use the LAN URL from the banner (like `http://192.168.x.x:58627/#token=...`). If it still fails, check that the machine's firewall allows the port, and that both devices are really on the same network segment — guest Wi-Fi, VPNs, and switching to a 4G/5G hotspot all isolate devices.

## Next steps

- [Print mode](../reference/kimi-command.md#print-mode) — one-shot runs, structured JSONL output, and exit codes
- [Working with Other Agents](../customization/other-agents.md) — drive and hand off sessions from Claude Code, Codex, and Cursor
- [kimi command](../reference/kimi-command.md#kimi-web) — all `kimi web` command-line options
- [Remote Control](./remote-control.md) — remotely view and take over local sessions from any device over the public internet
