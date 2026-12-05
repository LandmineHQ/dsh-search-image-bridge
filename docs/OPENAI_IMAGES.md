# OpenAI Images API 契约核对

核对日期：2026-12-05。本文覆盖 `POST /v1/images/generations` 和 `POST /v1/images/edits`，以官方 OpenAPI 为 API 契约依据，并使用官方 Python、Node SDK 核对上传与 SSE 实现。未调用需要凭据的 API，未验证真实生成结果、账号权限或计费。

## 固定来源

| 来源 | 固定提交与文件 |
| --- | --- |
| OpenAI OpenAPI | [`898a052a76ee1bc8f1b9c1b9b48e30f4ef143eeb` / openapi.json](https://github.com/openai/openai-openapi/blob/898a052a76ee1bc8f1b9c1b9b48e30f4ef143eeb/openapi.json) |
| Python 生成参数 | [`3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26` / image_generate_params.py](https://github.com/openai/openai-python/blob/3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26/src/openai/types/image_generate_params.py) |
| Python 编辑参数 | [image_edit_params.py](https://github.com/openai/openai-python/blob/3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26/src/openai/types/image_edit_params.py) |
| Python 资源实现 | [resources/images.py](https://github.com/openai/openai-python/blob/3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26/src/openai/resources/images.py) |
| Python multipart 编码 | [_base_client.py](https://github.com/openai/openai-python/blob/3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26/src/openai/_base_client.py)、[_qs.py](https://github.com/openai/openai-python/blob/3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26/src/openai/_qs.py)、[_utils.py](https://github.com/openai/openai-python/blob/3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26/src/openai/_utils/_utils.py) |
| Python SSE 实现 | [_streaming.py](https://github.com/openai/openai-python/blob/3098933be4ed4bd7fb4f7261679a8fc5c4fe8f26/src/openai/_streaming.py) |
| Node 图片资源与类型 | [`83efc42218d891a37c36c52558241ea6a6bc3306` / images.ts](https://github.com/openai/openai-node/blob/83efc42218d891a37c36c52558241ea6a6bc3306/src/resources/images.ts) |
| Node multipart 编码 | [uploads.ts](https://github.com/openai/openai-node/blob/83efc42218d891a37c36c52558241ea6a6bc3306/src/internal/uploads.ts) |

[独立测试快照](../test/fixtures/openai-images-contract.json) 从上述固定 OpenAPI JSON 原样摘录两个端点、请求类型、响应类型和所有传递引用的 schema，并记录整个原始文档的 SHA-256。快照不从插件实现生成。

本次抓取中，官方文档站返回 HTTP 403；工具提供方的 `web_search` / `web_fetch` 返回 provider HTTP 404；系统 curl 的 Schannel 返回 `SEC_E_NO_CREDENTIALS`。内置 Python `urllib.request` 成功读取官方 GitHub 源码。没有修改证书、代理或凭据配置。

## 三种请求契约

| 请求 | 内容类型 | 规范 schema | 必填 | 顶层字段数 |
| --- | --- | --- | --- | --- |
| 生成 | `application/json` | `CreateImageRequest` | `model`、`prompt` | 19 |
| 编辑文件 | `multipart/form-data` | `CreateImageEditRequest` | `model`、`prompt`、`image` | 21 |
| 编辑引用 | `application/json` | `EditImageBodyJsonParam` | `prompt`、`images` | 21 |

官方 SDK 的 `images.edit` 公开方法封装 multipart，但官方 OpenAPI 同时明确支持 JSON 编辑。不能根据 SDK 的公开方法类型推断 API 不支持 JSON。

另一个已核对的差异：生成与 multipart 编辑的 OpenAPI 都要求非空、非 `null` 的 `model`；生成 SDK 类型却把它声明为可省略、可 `null`。应优先遵循 API 规范。JSON 编辑的 `model` 确实可省略或为 `null`，当前默认是 `gpt-image-2.6-sunburst`。

## 图片生成：19 个字段

下面的 `?` 表示可省略，`null` 表示官方允许显式空值；可省略字段不会由插件补为某个 provider 的专属默认值。

| 字段 | 类型 | 约束、默认值及模型范围 |
| --- | --- | --- |
| `model` | `string` | 必填；模型 ID；允许自定义字符串，不是封闭枚举；没有官方默认值 |
| `prompt` | `string` | 必填；最多 32,000 字符 |
| `n` | `integer? \| null` | 1–10；默认 1 |
| `size` | `string? \| null` | 默认 `auto`；支持模型允许的 `WIDTHxHEIGHT`，详见尺寸限制 |
| `quality` | `enum? \| null` | `low` / `medium` / `high` / `xhigh` / `max` / `auto` / `standard` / `hd`；默认 `auto`；最后两个是退役模型的兼容枚举 |
| `background` | `enum? \| null` | `transparent` / `opaque` / `auto`，默认 `auto` |
| `output_format` | `enum? \| null` | `png` / `webp` / `jpeg` / `gif` / `svg`，默认 `png` |
| `output_compression` | `integer? \| null` | 0–100；默认 100；用于 WebP、JPEG |
| `moderation` | `enum? \| null` | `low` / `auto`，默认 `auto` |
| `stream` | `boolean? \| null` | 默认 `false`；`true` 使用 SSE |
| `partial_images` | `integer? \| null` | 0–3，默认 0；0 表示只有最终事件，最终图片可能在达到请求的中间图数量前完成 |
| `complexity` | `enum? \| null` | `low` / `medium` / `high`；省略时使用模型默认值；控制规划计算量，与渲染质量独立 |
| `frame_count` | `integer? \| null` | GIF 专用，2–16；省略时 9 |
| `frame_duration_ms` | `integer? \| null` | GIF 专用，至少 20 毫秒；省略时 200；编码时取最接近的 10 毫秒，编码延迟上限 655,350 毫秒；规范未将此上限声明为请求值 maximum |
| `svg` | `object? \| null` | SVG 作者模型与推理设置；生成请求传入对象时 `svg.model` 必填 |
| `safety_identifier` | `string? \| null` | 最多 128 字符；非空时优先于 `user`；应使用不直接暴露用户名或邮箱的稳定标识 |
| `user` | `string?` | 不可为 `null`；已弃用的用户标识，当安全标识省略、空或 `null` 时作为回退 |
| `response_format` | `enum? \| null` | `url` / `b64_json`；已弃用；GPT Image 不支持此参数，始终返回 Base64 |
| `style` | `enum? \| null` | `vivid` / `natural`；已弃用；GPT Image 不支持，应把风格写进提示词 |

### SVG 对象

生成请求的 `svg` 引用规范组件 `svg`：

```json
{
  "model": "SVG_AUTHOR_MODEL_ID",
  "reasoning": { "effort": "high" }
}
```

`svg.model` 为必填非空字符串；`svg.reasoning` 可省略或为 `null`；`svg.reasoning.effort` 可省略或为 `null`，枚举为 `none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。可用推理档位由作者模型决定。

生成 SVG 需 `output_format=svg` 和项目访问权限；要求 `n=1`，不支持流式、中间图、`output_compression`。规范还提及不支持 `prompt_rewriter`，但它并未出现在当前生成请求 schema 中，不能据此新增一个公开参数。

## 编辑文件：21 个字段

完整字段名：

```text
image, prompt, model, background, complexity, frame_count,
frame_duration_ms, input_fidelity, markup, mask, n, size,
response_format, output_format, svg, output_compression,
safety_identifier, user, stream, partial_images, quality
```

与生成参数共有的字段遵循上面的约束，差异如下：

- `image` 必填，为一个文件或文件数组；最多 16 张。GPT Image 输入为 PNG、WebP 或 JPEG，每张小于文档所称的 50 MB。规范未把 MB 换算成精确字节，宿主仍可施加自己的读取限制。文档输入类型不包含 GIF、SVG。
- `model`、`prompt` 必填，不能为 `null`；`image`、`mask`、`markup` 都不能为 `null`。
- `mask` 为可选的二进制 PNG 文件，小于 4 MB，尺寸与第一张输入图相同；alpha 为 0 的区域指定编辑区域。多张图片时仅应用到第一张。
- `markup` 为可选的透明 PNG 文件，覆盖第一张输入图，要求方向矫正后尺寸一致且包含透明像素；不能与 `mask` 同用。基础组件 `markup` 明确写 GPT Image 2.5 和 2.6，属性描述及 SDK 注释中有仍只写 2.5 的地方；不扩大为所有模型支持。
- `input_fidelity` 可省略或为 `null`；`high` / `low`。GPT Image 1.5 支持两种、mini 仅支持 `low`，GPT Image 2 应省略；支持该参数的模型默认 `low`。规范没有为 2.5/2.6 给出更细的该参数规则。
- `quality` 没有 `hd`，保留旧版 `standard`；其余为 `low` / `medium` / `high` / `xhigh` / `max` / `auto`。
- 没有 `moderation`、`style`。
- 编辑的 `svg` 使用 `SvgParam`，`model` 在对象中可省略；`reasoning` 可省略或为 `null`，但 `reasoning.effort` 是可省略、不可为 `null` 的同一推理枚举。这与生成的 SVG 对象不同。

### multipart 编码

文件作为二进制 part 上传，不把文件路径或 Base64 字符串直接放入文件 part。下面分别展示字段的编码方式；SVG 与流式等互斥选项不能照此同时开启：

```text
model = gpt-image-2.6-flare
prompt = Add a watercolor effect
image[] = <first image binary; filename=first.png>
image[] = <second image binary; filename=second.webp>
mask = <PNG binary; filename=mask.png>
svg[model] = SVG_AUTHOR_MODEL_ID
svg[reasoning][effort] = high
stream = true
```

单文件使用 `image`，数组使用多个同名 `image[]`；`mask`、`markup` 各自是独立文件 part。嵌套 SVG 使用括号字段名，不是一个 JSON 字符串。multipart 的 `Content-Type` 必须包含与请求体一致的 boundary，使用平台 FormData 时应交给运行时生成。

Python `_serialize_multipartform` 调用 `_qs.stringify_items`，`None` 值返回空列表，因而省略该字段，嵌套空值也被省略。布尔转换为 `true` / `false`。不是空字符串、`None` 或字符串 `null`。

Node 的通用 FormData 代码对 `null` 抛错，`images.edit` 只在编码前特意省略 `safety_identifier`、`complexity`、`frame_count`、`frame_duration_ms`、`svg`、`svg.reasoning` 的空值。因此两个官方 SDK 的表单空值行为并不完全相同；本插件按 Python 的省略行为处理可空 multipart 参数。必填参数和不可空文件仍应拒绝 `null`。

## 编辑引用：21 个字段

JSON 编辑正式存在，发送 `application/json`，完整字段名：

```text
images, prompt, model, background, complexity, frame_count,
frame_duration_ms, input_fidelity, markup, mask, n, size,
moderation, output_format, svg, output_compression,
safety_identifier, user, stream, partial_images, quality
```

与 multipart 的差异：

- `images` 取代 `image`，必须包含 1–16 个 `ImageRefParam`。
- `model` 可省略或为 `null`，当前默认 `gpt-image-2.6-sunburst`。
- `mask`、`markup` 也是 `ImageRefParam` 对象，不能为 `null`。
- 支持 `moderation=low|auto|null`，默认 `auto`；没有 `response_format`。
- `quality` 只接受 `low`、`medium`、`high`、`xhigh`、`max`、`auto` 或 `null`，不包含旧版 `standard`、`hd`。
- SVG 使用与 multipart 编辑相同的 `SvgParam`。

每个 `ImageRefParam` **恰好包含以下两个字段之一**，不允许额外字段：

```json
{ "image_url": "https://example.com/source.png" }
```

```json
{ "image_url": "data:image/png;base64,..." }
```

```json
{ "file_id": "file-abc123" }
```

`image_url` 为完整 URI 或 Base64 data URL，最大长度 20,971,520 字符；`file_id` 为 Files API 上传图片的 ID。官方 JSON 编辑示例同时给出 URL 输入和 `file_id` 输入，并给出 `mask: {"file_id":"file-mask123"}`。URL 交给 API 获取；本地路径和会话附件地址不是 API 原生 `image_url`。

## 模型与输出限制

- 当前官方列出的模型包括 GPT Image 1 mini、1.5、2、2 的 `2026-04-21` 快照、2.5 sunburst/flare 及 `2026-09-08` 快照、2.6 sunburst/flare、`chatgpt-image-latest`。允许自定义模型字符串，最终由 API 决定是否可用。
- `gpt-image-1` 标为于 2026-10-23 关闭；DALL-E 2/3 于 2026-05-12 退役。保留旧枚举不表示仍可调用。
- GPT Image 通用渲染质量为 `low` / `medium` / `high`；2.5 sunburst/flare 及其快照另支持 `xhigh`、`max`。不凭这些注释推断所有模型都支持同样档位。
- 自定义尺寸规则明确列出 GPT Image 2 及 2.5 系列：宽高都是 16 的倍数，比例为 1:3 至 3:1；超过 `2560x1440` 为实验能力，文档最大 `3840x2160`，另外受模型当前像素和边长限制。不要把全部模型都限制成三个固定尺寸，或将某一型号规则无条件应用于自定义 provider 模型。
- 2.5 sunburst/flare 及其快照支持透明背景；GPT Image 2 的透明背景仍标为预览。透明背景需 PNG 或 WebP，不能 JPEG。
- GIF 需所选模型的预览权限，并满足该模型的 GIF 尺寸限制。不支持流式、中间图、遮罩、自定义压缩。规范没有提供统一的 GIF 分辨率数值上限。
- SVG 要求受支持模型和项目权限，`n=1`，不支持流式、中间图、输出压缩。SVG 作者模型与参考图模型分别由 `svg.model`、顶层 `model` 选择。
- `/images/variations` 已明确标为退役且不可用，不需要为本次生成与编辑范围新增一个 variations 工具。

## 非流式响应

`ImagesResponse` 的唯一必填字段是 `created`（Unix 秒整数）。可选字段：

```text
created
safety_identifier?: string | null
background?: transparent | opaque
data?: Image[]
output_format?: png | webp | jpeg | gif | svg
size?: string
quality?: low | medium | high | xhigh | max
usage?: ImageGenUsage
svg_usage?: SvgUsage
```

`Image` 只有三个可选字段：`b64_json`、`url`、`revised_prompt`。官方 GPT Image 始终返回 Base64，不支持 URL 响应格式，也不返回修订提示词。GIF、SVG 没有单独的 `gif` 或 `svg` 文本字段，同样按标准图片响应处理；应使用服务端 `output_format` 识别最终结果格式。

`usage` 必填子字段：`input_tokens`、`input_tokens_details`、`output_tokens`、`total_tokens`。输入明细为 `image_tokens`、`text_tokens`；可选输出明细 `output_tokens_details` 也包含 `image_tokens`、`text_tokens`。

`svg_usage` 子字段全部必填：`model`、`input_tokens`、`output_tokens`、`reasoning_tokens`、`total_tokens`，记录 SVG 作者用量，与参考图渲染用量分开。

## SSE 事件

生成流只有两个正式事件类型：

```text
image_generation.partial_image
image_generation.completed
```

编辑流为：

```text
image_edit.partial_image
image_edit.completed
```

四种事件共有字段：

```text
type
b64_json: string
background: transparent | opaque | auto
created_at: integer
output_format: png | webp | jpeg
quality: low | medium | high | xhigh | max | auto
size: string
```

中间图另有必填 `partial_image_index`，从 0 开始。完成事件另有必填 `usage`（`input_tokens`、输入明细、`output_tokens`、`total_tokens`），以及可选可空 `safety_identifier`。事件没有 `image_index`，不能把 `partial_image_index` 当作最终图片序号。流式事件的 `usage` 未列出非流式支持的输出明细或 `svg_usage`，GIF/SVG 本身也不支持流式。

官方示例使用 SSE `event:` 加 `data:`：

```text
event: image_generation.partial_image
data: {"type":"image_generation.partial_image","b64_json":"...","partial_image_index":0}

event: image_generation.completed
data: {"type":"image_generation.completed","b64_json":"...","usage":{"total_tokens":100,"input_tokens":50,"output_tokens":50,"input_tokens_details":{"text_tokens":10,"image_tokens":40}}}

```

官方示例省略部分 schema 必填元数据，因此客户端处理真实兼容服务时应避免仅因缺失这些可选展示信息而丢弃有效最终图片。

Python SSE 解码支持 CR、LF、CRLF，跨网络 chunk 组装行，空行分隔事件，多个 `data:` 行以换行连接，忽略冒号注释；`event`、`id`、`retry` 为标准 SSE 字段。`data` 以 `[DONE]` 开头时停止；错误数据带 `error` 时抛出 API 错误。不能将每一个网络 chunk 当作完整 JSON 或完整事件。

## HTTP 错误

两个端点的 OpenAPI 都列出：400（无效参数/输入）、403（模型或项目无权限）、410（已退役的 DALL-E 端点）、429（限流）、500（处理失败）、503（暂不可用）。异常响应应按 API 错误处理，不作为空图片成功。公开契约核对没有验证任何账号的可用模型、额度或费用。
