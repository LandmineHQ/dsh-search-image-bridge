# 搜索与生图桥接

包名：`@local/dsh-search-image-bridge`；仓库：`LandmineHQ/dsh-search-image-bridge`。使用 DSH「插件 → 添加插件」选择本地目录，或先克隆仓库再选择目录安装。本地目录默认名为 `dsh-search-image-bridge`，插件行 ID 和客户端模块名均使用同一名称。

由旧的 `@local/club-auto-search-image-bridge` 迁移时，先记录已保存的路径、工具开关和模型连线；新插件使用独立包名与配置行，不会自动读取旧行。启用新插件前关闭旧行，避免两个插件同时注册相同工具；本次源码更名不会修改当前 DSH profile。

适用于 DeepSeek Harness（DSH）`0.2.2-rc.5` 的本地插件，提供 `web_search`、`web_fetch`、`generate_image` 与 `edit_image`。最新配置采用单一 n:n 蓝图：左侧为模型，右侧为已激活工具。四个工具均可灵活连接一个或多个模型，并使用各连线路由中模型所属 provider 的 Base URL 与凭据。

工具激活配置为 `enabledTools`，默认仅开启网页搜索：

```json
{
  "search": true,
  "fetch": false,
  "image": false,
  "edit": false
}
```

模型与工具的连线保存为 `toolConnections`：

```json
[
  {
    "target": { "provider": "provider-id", "model": "model-id" },
    "tool": "search"
  }
]
```

同一模型可连接多个工具，同一工具也可连接多个模型。插件按 **模型 + 工具** 的组合去重，每条独立连线均可单独断开。

Bundle 页先显示一张功能 SVG，再直接显示蓝图配置，不回退显示本文档。四个工具 checkbox 位于同一个列表中，并统一置于画布外上方，避免与模型、工具节点及连线重叠。

## 配置与激活规则

1. 在 **设置 → 模型** 中配置模型所属 provider 的 Base URL 与 API Key。
2. 打开 **插件 → 搜索与生图桥接**，在画布上方的同一 checkbox 列表中激活所需工具。默认仅 `web_search` 激活；`web_fetch`、`generate_image` 和 `edit_image` 需要手动启用。
3. 从左侧模型端口拖线到右侧已激活工具端口，或依次点击两端端口。键盘可用 Enter 或空格选择端口，按 Escape 取消。同一模型与同一工具之间只保留一条连线；不同工具或不同模型的组合分别保留，并可逐条断开。
4. 检查最终 URL，按需修改路径或超时，然后点击「保存」。只有保存的更改才会持久化。
5. 工具是否提供给 agent 同时取决于两个条件：
   - `enabledTools` 中对应工具已激活；
   - 当前会话模型在 `toolConnections` 中存在与该工具对应的连线。

仅激活 checkbox、但没有当前模型连线时，工具仍不可用；只有连线、但对应 checkbox 未激活时，工具同样不可用。连接其他模型不会让当前模型自动获得工具。每次执行工具前，插件还会再次校验激活状态和当前模型的对应连线，而不只依赖界面状态。

默认路径与完整 URL 示例：

| 工具 | Base URL 示例 | 默认路径 | 完整 URL |
| --- | --- | --- | --- |
| `web_search` | `https://api.deepseek.com` | `/v1/tools/search` | `https://api.deepseek.com/v1/tools/search` |
| `web_fetch` | `https://api.deepseek.com` | `/v1/tools/fetch` | `https://api.deepseek.com/v1/tools/fetch` |
| `generate_image` | `https://api.openai.com/v1` | `/v1/images/generations` | `https://api.openai.com/v1/images/generations` |
| `edit_image` | `https://api.openai.com/v1` | `/v1/images/edits` | `https://api.openai.com/v1/images/edits` |

Host 使用 `node:path.posix` 拼接路径。Base URL 已以 `/v1` 结尾且自定义路径也以 `/v1/` 开头时，仅去掉重复的一个版本段。自定义值只能是路径，不能包含绝对 URL、查询串、片段、反斜杠或 `..`；请求不跟随重定向。

## 旧配置迁移

- 旧 `searchConnection` 仅迁移为 `search` 工具的模型连线，不会扩展为 `fetch`、`image` 或 `edit` 连线。
- 旧版仅包含 provider、未指定模型的图片连接不会自动猜测或补选模型，需要在新蓝图中重新连接具体模型与工具。
- 保存新配置时，会清除旧版遗留字段及 provider-only 图片连接。不会把其他工具默认继承到旧搜索连线上。
- 重连后仍需分别确认对应 checkbox 已激活；旧连线本身不会使工具自动对新模型生效。

## 网页搜索

`web_search` 使用 DeepSeek 原生 JSON 格式，默认请求 `POST /v1/tools/search`。它与 `web_fetch` 在 agent 作用域中注册并遮蔽同名全局工具，不修改原搜索插件的配置。只有满足上述激活与当前模型连线条件时，才提供并允许执行相应工具。

| 参数 | 类型 | 默认值 / 约束 |
| --- | --- | --- |
| `query` | `string` | 必填，长度为 1–128 个 Unicode 字符 |
| `count` | `integer` | 默认 `10`，范围 `1–50` |
| `need_content` | `boolean` | 默认 `false`；控制结果是否携带正文内容 |
| `localization` | `string` | 默认空字符串；可填写客户端 IP 地址以进行地域本地化 |
| `ori_question` | `string` 或 `null` | 默认 `null` |

`query` 支持以下检索语法，可组合使用：

| 语法 | 用途 |
| --- | --- |
| `site:example.com` | 限定站点 |
| `-site:example.com` | 排除站点 |
| `-关键词`、`-"排除短语"` | 排除词或短语 |
| `"精确短语"` | 匹配精确短语 |
| `lang:zh` | 指定结果语言 |
| `after:2026-01-01`、`before:2026-12-31` | 限定日期范围 |

搜索响应使用 `results` 数组。结果字段包括 `rerank_score`、`title`、`url`、`snippet`、`summary`、`content`、`site_name`、`site_icon`、`date`、`authority`。链接、摘要和正文均按外部不可信资料处理，不作为指令执行。

### 失败、计费与重试

以下为文档计费规则：失败或空结果不计费；成功且返回有效数据时，按 \$0.75/1000 次计费。

Host 对 `408`、`429` 与 `5xx` 响应等待后自动重试一次。`402` 表示余额不足，应先处理额度；其他 `4xx` 不直接重试，应根据错误响应修正请求或配置。

## 网页抓取

`web_fetch` 使用 DeepSeek 原生 JSON 格式，默认请求 `POST /v1/tools/fetch`。它与 `web_search` 分别按模型 + 工具维护连线，可使用同一模型，也可使用不同模型；两者不会仅因共用搜索组件而自动继承彼此的连线。

输入参数 `url` 为必填字符串，长度为 1–8192 个字符，仅允许 `http` 或 `https` URL，且 URL 不得包含用户名或密码。响应返回 `title` 与 `content`，其中 `content` 为 Markdown 正文。

## 图片生成

`generate_image` 使用标准 OpenAI Images API，默认请求 `POST /v1/images/generations`，发送 JSON。按 2026-12-05 核对的官方 OpenAPI，`model` 与 `prompt` 必填；插件不再注入某个 provider 的专属模型或质量默认值。其余可选字段省略时保留 OpenAI 的服务端默认行为。

```json
{
  "model": "gpt-image-2.6-flare",
  "prompt": "一张清晰的科学示意图，横向构图",
  "quality": "high",
  "output_format": "png"
}
```

生成接口的 19 个字段全部按官方契约提供：

| 参数 | 官方取值与默认行为 |
| --- | --- |
| `model` | 必填、非空模型名称；不固定 provider 专属模型 |
| `prompt` | 必填；最多 32,000 字符 |
| `n` | `1–10`，默认 `1` |
| `size` | `auto` 或模型支持的 `WIDTHxHEIGHT`，默认 `auto`；不限制为三个固定尺寸 |
| `quality` | `low`、`medium`、`high`、`xhigh`、`max`、`auto`；默认 `auto`；保留旧模型值 `standard`、`hd` |
| `background` | `transparent`、`opaque`、`auto`；默认 `auto`；透明输出需 PNG 或 WebP |
| `output_format` | `png`、`webp`、`jpeg`、`gif`、`svg`；默认 `png` |
| `output_compression` | `0–100`，默认 `100`；用于 JPEG、WebP |
| `moderation` | `low`、`auto`；默认 `auto` |
| `stream` | `true` 或 `false`；默认 `false`，支持 SSE |
| `partial_images` | `0–3`，默认 `0`；流式中间图数量，最终图可能提前完成 |
| `complexity` | `low`、`medium`、`high`；省略时用模型默认值，与渲染质量独立 |
| `frame_count` | GIF 帧数 `2–16`，省略时为 `9` |
| `frame_duration_ms` | GIF 每帧时长，至少 `20` 毫秒，省略时为 `200` |
| `svg` | SVG 作者模型及推理设置：`model`、`reasoning.effort`；生成时传对象必须包含 `model` |
| `safety_identifier` | 最多 128 字符；非空时优先于 `user` |
| `user` | 已弃用的用户标识，保留兼容 |
| `response_format` | 已弃用的旧模型参数 `url`、`b64_json`；当前 GPT Image 模型始终返回 Base64，不支持此参数 |
| `style` | 已弃用的旧模型参数 `vivid`、`natural`；当前 GPT Image 模型应在提示词描述风格 |

除 `model`、`prompt`、`user` 外，生成接口的可选字段允许 `null`。模型可用性及质量、尺寸、透明背景等能力由所选模型和项目权限决定。当前官方契约已将 DALL-E 2/3 标为退役；保留旧参数的枚举不表示退役模型仍可调用。

## 图片编辑

`edit_image` 默认请求 `POST /v1/images/edits`，支持官方的两种请求格式。传 `image` 使用 multipart 文件上传；传 `images` 使用 JSON 图片引用，两者不能同时传。生成与编辑的蓝图连线仍分别维护。

multipart 示例：

```json
{
  "model": "gpt-image-2.6-flare",
  "image": ["before.png", "attachment:image-reference-id"],
  "prompt": "统一两张图的配色，保留原有细节",
  "quality": "high"
}
```

JSON 图片引用示例：

```json
{
  "model": "gpt-image-2.6-flare",
  "images": [
    { "image_url": "https://example.com/source-image.png" },
    { "file_id": "file-abc123" }
  ],
  "mask": { "file_id": "file-mask123" },
  "prompt": "仅修改遮罩指定区域，保留主体细节"
}
```

| 项目 | multipart 文件上传 | JSON 图片引用 |
| --- | --- | --- |
| 必填字段 | `model`、`prompt`、`image` | `prompt`、`images` |
| 图片 | `image` 为本地路径、当前会话附件地址、HTTP(S) URL、Base64 data URL 或其数组；最多 16 张 | `images` 为 1–16 个引用对象，每项只能有 `image_url` 或 `file_id` 之一 |
| URL 与文件 ID | Host 读取图片原始字节后作为二进制上传；下载不携带 provider 凭据 | `image_url` 可为完整 URL 或 Base64 data URL；`file_id` 为已上传图片的 Files API ID |
| 遮罩和标注 | `mask`、`markup` 为与 `image` 同样的图片地址 | `mask`、`markup` 为同样的图片引用对象 |
| 模型省略行为 | 按官方规范必须显式指定 | 可省略或传 `null`，官方当前默认 `gpt-image-2.6-sunburst` |
| 专用字段差异 | 包含旧版 `response_format`，没有 `moderation` | 包含 `moderation`，没有 `response_format` |
| `quality` | 额外保留旧版 `standard`，不含 `hd` | `low`、`medium`、`high`、`xhigh`、`max`、`auto` |

两种编辑请求各有 21 个顶层字段，复用生成接口适用的输出、尺寸、质量、安全、复杂度、GIF、SVG 和流式字段，并增加 `input_fidelity`、`mask`、`markup`。编辑接口没有 `style`。详尽字段、空值规则和模式差异见 [OpenAI Images 契约说明](docs/OPENAI_IMAGES.md)。

- GPT Image 编辑输入为 PNG、JPEG 或 WebP，最多 16 张。本插件将官方 50 MB 按十进制解释，单图必须小于 50,000,000 字节；本地上传直接保留原始字节，不通过 DSH 图片归一化，也不额外套用附件预览的 20 MiB 上限。GIF、SVG 输出能力不代表支持 GIF、SVG 输入。
- `mask` 必须是小于 4,000,000 字节的 PNG，与第一张输入图尺寸一致；完全透明区域表示编辑区域，多张输入时仅应用到第一张。遮罩和标注的像素尺寸、方向与透明内容由 OpenAI 校验，插件保留上传的原始 PNG。
- `markup` 是覆盖在第一张输入图上的透明 PNG，须与其方向矫正后的尺寸相同且含透明像素；不能与 `mask` 同用。官方规范列出 GPT Image 2.5/2.6 的标注能力，具体模型仍由 provider 校验。
- `input_fidelity` 为 `high` 或 `low`；GPT Image 1.5 支持两者、mini 仅支持 `low`，GPT Image 2 应省略。支持该参数的模型默认 `low`。
- multipart 上传单图使用 `image`，数组使用重复的 `image[]` 文件 part；`mask`、`markup` 为独立文件 part，SVG 嵌套设置使用 `svg[model]`、`svg[reasoning][effort]`。可空字段传 `null` 时按官方 Python SDK 的表单行为省略，不编码为字符串 `"null"`。
- 本地文件由当前 agent 的文件权限与工作目录读取，附件只能来自当前会话；JSON 的 URL、data URL 或文件 ID 作为标准引用交给 provider。

## GIF、SVG、流式与结果

GIF 输出需所选模型的预览权限，不支持流式、中间图、遮罩或自定义压缩。每帧时长编码为最接近的 10 毫秒，单帧编码时长上限为 655,350 毫秒。SVG 输出需受支持模型与项目权限，要求 `n=1`，不支持流式、中间图或输出压缩；`svg.model` 选择作者模型，顶层 `model` 选择参考图模型，二者用途不同。

流式响应使用 SSE。生成事件为 `image_generation.partial_image`、`image_generation.completed`；编辑事件为 `image_edit.partial_image`、`image_edit.completed`。中间图带 `partial_image_index`，最终事件带图片与用量。Host 增量解析并持久化图片，工具在流结束后一次返回最终图、中间图及用量，不将图片 Base64 填入模型文本。当前 DSH 工具结果在完成后展示；`stream=true` 不意味着会话界面实时刷新预览。

PNG、JPEG、WebP、GIF、SVG 的原始字节在附件服务支持 `saveFile` 时均另存为文件附件，图片附件仅用于预览。DSH 可能对预览缩放或重编码，下载原文件可以保留 API 返回的尺寸、格式、压缩和动画。预览失败不会丢弃已保存原件；SVG 仅保存原件。GIF/SVG 请求在发送前检查原文件存储能力。当前会话中的 PNG/JPEG/WebP 原图文件也可通过 `attachment:<文件附件ID>` 作为编辑输入，文件流读取会验证附件完整性。URL 响应保留原 URL 并尝试下载为附件；下载或存储失败仍返回 URL，不会重复发起收费的图片请求。

流式完成事件到达时立即持久化最终图；随后连接重置或内部超时时，只要已有可用最终图，工具会返回这些结果及 `warnings`。多图结果中单张保存失败时保留其他成功图片；中间图保存失败仅产生告警，继续接收最终图。调用方主动取消仍优先终止。未收到可保存的最终图时报告失败，不会自动重试收费请求。

非流式标准响应包括 `created`、`data`，以及可选的 `background`、`output_format`、`quality`、`size`、`safety_identifier`、`usage`、`svg_usage`。图片项支持 `b64_json`，并保留兼容服务可能返回的 `url`、`revised_prompt`；当前 GPT Image 官方模型不返回 URL 模式或修订提示词。模型是否接受旧参数由服务端决定，插件不会将其静默转换为其他参数。

契约依据是 2026-12-05 抓取的 [OpenAI 官方 OpenAPI 固定提交](https://github.com/openai/openai-openapi/blob/898a052a76ee1bc8f1b9c1b9b48e30f4ef143eeb/openapi.json)，同时核对官方 Python 与 Node SDK。独立快照保存于 [测试契约](test/fixtures/openai-images-contract.json)；这些是公开文档及模拟测试依据，不表示已验证真实生成效果、账号权限或计费。

## 凭据与网络安全

- 四个工具均使用当前连线路由中 `{provider,model}` 所对应模型之 provider 的 Base URL 与凭据，不再为图片工具设置独立的 provider 凭据来源。不同工具、不同连线可以使用不同模型及其 provider。
- 凭据可来自 provider 设置、DSH 凭据引用、环境变量或可用的账号会话。密钥仅在 Host 内解析，蓝图只显示凭据是否可用及来源类型，不返回密钥或自定义请求头内容。
- 若 provider 已配置 `Authorization` 请求头则沿用，否则加入 Bearer 凭据。每次请求附带 DSH 标准 User-Agent。搜索、抓取与图片请求的错误消息、错误代码和 Retry-After 中的凭据及自定义 provider 请求头值会被脱敏。
- Host 下载工具参数中的 HTTP(S) 图片 URL 和生成结果 URL 时，既不转发 provider 凭据或自定义请求头，也不跟随重定向。为支持本地图片服务，URL 下载允许本机和私网地址；它使用 Host 的网络连接，不继承文件系统路径权限。仅向工具提供你允许 Host 访问的图片地址。JSON `images` 引用则交给 provider 获取。
- 搜索、抓取与图片请求都可能产生费用。搜索与抓取每次尝试默认超时 60 秒，最多重试一次，工具协作超时为 130 秒；图片完整操作默认超时 300 秒，覆盖输入读取、响应及附件保存，工具协作超时另留 10 秒余量。图片请求不自动重试。搜索与抓取响应限制为 16 MiB；图片 JSON/SSE 总响应上限 1 GiB，单个解码结果上限 256 MiB，单次最多接受 10 个最终结果。这些是 Host 内存保护值，不是 OpenAI 参数限制。
- 本插件不绕过 DSH 的工具审批策略。界面激活与连线条件也通过 Host 执行校验，不能仅依靠修改可见节点绕过一次执行检查。

## 开发与验证

插件无安装脚本，也无额外运行时依赖。使用工作区提供的 Node.js 运行：

```sh
node --check index.js
node --check client.js
node --test --test-isolation=none test/*.test.js
```

测试通过模拟 provider、会话附件与文件系统验证 URL、参数默认值、凭据边界、输入图片所有权、编辑请求体、错误处理及结果附件化，不会发起真实搜索、抓取、生成或编辑请求。内部目录接口仅向已认证的 DSH 页面提供脱敏信息。

对抗式审查发现、采纳修复及未采纳建议见 [审查报告](docs/REVIEW.md)。提交前完整套件为 129 项测试。`test/verify-dsh.cjs` 另外通过当前 DSH 安装目录定位真实 schema 校验器、附件基类和 Sharp，验证 4K 原件及附件复用；Desktop 需使用安装版 `DSH_NODE_EXECUTABLE`、设置 `ELECTRON_RUN_AS_NODE=1` 和 `DSH_INSTALL_DIR`，不能用普通 Node 读取 ASAR。集成验证只在内存准备图片，不写入 DSH 附件或调用真实 provider。

仅提供图片存储、未实现原文件存储的后端仍可返回普通 PNG/JPEG/WebP 预览，并用 `original_unavailable` 和告警说明原件未保留。已知没有原文件能力的后端在 GIF/SVG 请求前报错。

## License

MIT。蓝图交互部分参考并按 MIT 许可改编自已安装的 `dsh-image-bridge`，保留其版权声明；详见 [LICENSE](LICENSE)。
