# 工作台页面实现规范

新增录入表单、速记或清单页签时，优先使用 `patch.record_form`。宿主会保留原页签，自动添加表单、最近记录、保存、AI 整理、对话结束后刷新，并创建同名集合与 `list_<id>`、`add_<id>` 工具。选择未使用的 id。字段 kind 可选 text、textarea、date，position 从 0 开始，默认排在最前。可以同时设置工作台 title，不要同时传 tabs、web、collections 或 tools。宿主自动向业务会话提供准确的工具名，除非用户要求补充业务规则，否则省略 system_prompt。

示例补丁 `{"title":"活动助手","record_form":{"id":"events","label":"活动记录","fields":[{"id":"topic","label":"主题","kind":"text","required":true},{"id":"day","label":"日期","kind":"date","required":false}],"chat_label":"让 AI 整理活动"}}`。

其他页面变更用 `patch.tabs` 提交完整的有序页签列表。原生页签用读取草稿时返回的 ID，省略 `web` 保留其原生页面，为同一 ID 提供 `web` 可替换其内容和交互。新增自由布局的页签须提供稳定且唯一的 ID、简短标签和 HTML。删除页签时从数组移除该项，项目记录继续保存在原有数据集合中。需要保留的页签也必须留在数组里。多个改动在同一修订提交。

页面嵌入工作台右栏，常见宽度从 320px 到全屏。默认用单列，确实需要并排对照时在 720px 以上增加第二列。表格放在可横向滚动的容器内，处理长名称和窄屏。避免固定宽度、整页滚动嵌套和固定定位。

沿用宿主提供的 `wb-page`、`wb-header`、`wb-grid`、`wb-card`、`wb-toolbar`、`wb-muted` 和 `wb-primary` 类。这些类提供衬底、卡片、网格、按钮和暗色适配。CSS 使用宿主变量 `--wb-background`、`--wb-surface`、`--wb-text`、`--wb-muted`、`--wb-border`、`--wb-accent`，字体沿用系统。用一行标题、必要的说明和明确的主要动作建立信息层级，正文用窄分隔线或留白分组。不要重复宿主页签、工作台名称或已有操作。避免大色块、渐变、装饰徽章和多层卡片。

用带标签的表单、语义化标题和表格、原生可聚焦按钮。给数据视图提供加载、空列表、成功和错误状态。保留键盘焦点和可见反馈；状态含义用文字表示。显示记录时使用 `textContent`，避免把数据拼入 HTML。

页面使用经典内联脚本和宿主桥接，禁用网络请求和外链资源。工作台的页面和对话共用同一套集合、字段和工具。需要新结构时另建集合和配套的读写工具，保留已有集合的字段。用户指定工作台名称时同步设置 `patch.title`。

- 用 `await dashboard.readSlot(listToolId)` 调用已声明的 `list_records` 工具。它返回最近 100 条记录组成的数组，按写入时间从早到晚排列，字段在 `record.values[fieldId]`。打开页面和保存成功后调用加载函数，并用 `document.addEventListener('workbench-refresh', load)` 在对话结束后更新列表。只替换列表，保留未提交的输入。
- 用 `await dashboard.writeSlot(addToolId, values)` 调用同一集合的 `add_record` 工具。表单控件的 name 使用字段 ID，values 为字段 ID 到字符串的映射，每项最多 4000 字。可用 `Object.fromEntries(new FormData(form))` 取值。宿主会请求确认，只有成功后才清空表单，取消和出错时保留内容。
- 整理已保存记录用 `await dashboard.submit(listToolId)`。把尚未保存的表单交给 AI 整理用 `await dashboard.submit(addToolId, values)`，复用同一个保存工具。不要传提示词或为对话另建工具。用户确认后只会填入对话框，还需用户自行发送。草稿预览只展示空数据，启用后才能保存或带入对话。
- 投顾页签需要原生投顾资料时，在 `advisor_sources` 声明所需的 `customers`、`followups` 或 `visits`，用 `await dashboard.readAdvisorSource(source)` 读取本项目的对应资料。
