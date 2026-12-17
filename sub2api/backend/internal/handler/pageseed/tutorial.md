# 1、使用前必读

WarpGate 是模型网关平台：用户在平台上创建和管理 API 密钥，再通过 CC Switch 把网关提供的模型接入 Claude Code 或 Codex。本文档面向使用者，按注册登录、创建密钥、配置 CC Switch、选择模型并测试的顺序说明全部操作步骤。

> **网关地址：**[`http://60.16.5.201:30488/`](http://60.16.5.201:30488/)
>
> 首先保证ccswitch路由服务保持运行中
>
> ![CC Switch 路由服务运行中](fig-1-1.png)

## 1.1 两类模型

网关提供两类模型，创建 API 密钥时通过厂商和分组来区分：

表 1-1 两类模型的厂商与分组

| 模型类型 | 密钥厂商 | 分组 | 示例模型 |
| --- | --- | --- | --- |
| 国产模型 | 「国产模型」 | glm 或 deepseek（本文以 glm 为例） | glm-5.4 |
| 本地模型 | OpenAI | local-qwen | qwen4-35b-a3b-nvfp4 |

## 1.2 快速导航

按使用场景选择对应的小节，再按顺序阅读即可：

表 1-2 按使用场景定位

| 使用场景 | 阅读顺序 |
| --- | --- |
| 用国产模型（glm / deepseek 分组）接入 Claude Code | 2.1 → 2.2 → 2.3 |
| 用国产模型接入 Codex | 2.1 → 2.2 → 2.4 |
| 用本地模型（local-qwen 分组）接入 Codex | 3.1 → 3.2 → 3.3 |
| 用本地模型接入 Claude Code | 3.1 → 3.2 → 3.4 |

## 1.3 通用流程

无论使用哪类模型、哪种工具，操作思路都是一致的，共分为四步：

**1. 注册并登录网关**：打开网关地址，创建账户并登录。

**2. 创建 API 密钥**：选择厂商和分组，创建密钥。

**3. 在 CC Switch 中配置供应商**：把密钥填入 CC Switch，并设置请求地址和模型。

**4. 在 Claude Code 或 Codex 中选择模型**：切换到对应模型，发送消息测试。

# 2、国产模型（glm / deepseek 分组）

## 2.1 注册并登录

**1. 创建账户**：打开网关地址，在<strong>「创建账户」</strong>页面填写邮箱、密码和确认密码，点击<strong>「创建账户」</strong>。

**2. 登录**：已有账户时，点击页面底部的<strong>「已有账户？登录」</strong>，输入邮箱和密码后点击<strong>「登录」</strong>。

## 2.2 创建 API 密钥

**1. 进入 API 密钥页面**：在左侧菜单选择<strong>「API 密钥」</strong>，点击右上角的<strong>「创建密钥」</strong>。

![图 2-1　API 密钥页面与「创建密钥」按钮](fig-2-1.png)

图 2-1 API 密钥页面与「创建密钥」按钮

**2. 填写并创建**：名称可以随意填写，厂商选择<strong>「国产模型」</strong>，分组选择 glm 或 deepseek（这里选择 glm），点击<strong>「创建」</strong>，生成密钥。

表 2-1 创建密钥时填写的内容

| 字段 | 填写内容 |
| --- | --- |
| 名称 | 可随意填写 |
| 厂商 | 国产模型（包含 DeepSeek、Kimi、智谱 GLM、MiniMax） |
| 分组 | glm 或 deepseek（本文选择 glm） |

![图 2-2　「创建密钥」弹窗：选择厂商和分组](fig-2-2.png)

图 2-2 「创建密钥」弹窗：选择厂商和分组

## 2.3 接入 Claude Code

### 2.3.1 将密钥导入 CC Switch

**1. 一键导入**：在刚刚生成好的密钥右侧，点击<strong>「导入到 CCS」</strong>，一键导入 CC Switch。

![图 2-3　点击「导入到 CCS」](fig-2-3.png)

图 2-3 点击「导入到 CCS」

**2. 打开编辑**：导入好之后，点击 WarpGate 供应商右侧的<strong>「编辑」</strong>按钮。

![图 2-4　点击 WarpGate 右侧的「编辑」按钮](fig-2-4.png)

图 2-4 点击 WarpGate 右侧的「编辑」按钮

### 2.3.2 编辑供应商配置

按图 2-7 中红色序号的顺序操作：

**1.** 点击<strong>「高级选项」</strong>。

**2.** 点击<strong>「获取模型列表」</strong>。

**3.** 点击<strong>「实际请求模型」</strong>下拉框。

**4.** 选择要使用的模型（如 glm-5.4）。<strong>「显示名称」</strong>会自动填入相同的名称，目的是替换原有的 Sonnet 模型名。

**5.** 点击右下角<strong>「保存」</strong>。

**6.** 在 CC Switch 中切换到 WarpGate 供应商。

![图 2-5　编辑 WarpGate 供应商（红色序号为操作顺序）](fig-2-5.png)

图 2-5 编辑 WarpGate 供应商（红色序号为操作顺序）

> <strong>注意：</strong>这里一定要点击<strong>「获取模型列表」</strong>，否则调用不了该模型。

### 2.3.3 选择模型并测试

**1. 打开 Claude Code**：以 CLI 方式为例，在 PowerShell 中输入 claude 进入命令行。

**2. 选择模型**：输入 /model 打开模型列表，可以在 Claude 的模型列表中看到 glm-5.4，选择该模型。

![图 2-6　在 /model 列表中选择 glm-5.4](fig-2-6.png)

图 2-6 在 /model 列表中选择 glm-5.4

**3. 测试**：选择该模型后发送 hello，成功收到回复即完成测试。

![图 2-7　发送 hello 测试成功](fig-2-7.png)

图 2-7 发送 hello 测试成功

## 2.4 接入 Codex

> <strong>提示：</strong>国产模型的密钥点击<strong>「导入到 CCS」</strong>后默认接入 Claude Code，想接入 Codex 需要手动配置；本地模型的密钥一键导入 CCS 后，默认接入的则是 Codex。

**1. 复制密钥**：在平台上创建好的密钥（如 feden_glm）处，点击<strong>「复制密钥」</strong>。

![图 2-8　点击「复制密钥」](fig-2-8.png)

图 2-8 点击「复制密钥」

**2. 添加供应商**：回到桌面打开 CC Switch，在左侧导航栏选择 Codex，并在右上角选择<strong>「添加供应商」</strong>。

![图 2-9　Codex 页面右上角的「添加供应商」](fig-2-9.png)

图 2-9 Codex 页面右上角的「添加供应商」

**3. 选择模型厂商**：在<strong>「添加供应商」</strong>页面选择你的模型厂商；如果添加 glm 模型，这里选择 Zhipu GLM。

![图 2-10　选择模型厂商 Zhipu GLM](fig-2-10.png)

图 2-10 选择模型厂商 Zhipu GLM

**4. 填写配置**：将下面的地址复制到<strong>「官网链接」</strong>和<strong>「API 请求地址」</strong>上，并填入 API Key，点击选择模型选择glm最新的glm5.4点击应用，这几项填写好后点击<strong>「添加」</strong>。

```
http://60.16.5.201:30488/v1
```

![图 2-11　填写官网链接、API Key 、 API 请求地址和选择模型](fig-2-11.png)

图 2-11 填写官网链接、API Key 、 API 请求地址和选择模型

**5. 切换并重启**：在 CC Switch 上切换到该路由之后，重启 Codex，就可以正常使用了。

![图 2-12　Codex 使用效果](fig-2-12.png)

图 2-12 Codex 使用效果

# 3、本地模型（local-qwen 分组）

## 3.1 注册并登录

注册并登录的操作与 2.1 节相同；已经注册过的账户直接登录即可。

## 3.2 创建 API 密钥

**1. 进入 API 密钥页面**：点击左侧功能栏的<strong>「API 密钥」</strong>，点击右上角的<strong>「创建密钥」</strong>。

![图 3-1　API 密钥页面与「创建密钥」按钮](fig-3-1.png)

图 3-1 API 密钥页面与「创建密钥」按钮

**2. 填写并创建**：名称可以自定义，厂商选择 OpenAI，分组选择 local-qwen，点击<strong>「创建」</strong>。

表 3-1 创建密钥时填写的内容

| 字段 | 填写内容 |
| --- | --- |
| 名称 | 自定义（示例为 cad） |
| 厂商 | OpenAI |
| 分组 | local-qwen |

![图 3-2　「创建密钥」弹窗：选择厂商和分组](fig-3-2.png)

图 3-2 「创建密钥」弹窗：选择厂商和分组

## 3.3 接入 Codex

**1. 导入 CC Switch**：在刚刚创建好的密钥所在行，点击<strong>「导入到 CCS」</strong>。

![图 3-3　点击「导入到 CCS」](fig-3-3.png)

图 3-3 点击「导入到 CCS」

**2. 打开编辑**：在 CC Switch 中切换到刚刚导入的 WarpGate，点击右边的<strong>「编辑」</strong>按钮。

![图 3-4　点击 WarpGate 右侧的「编辑」按钮](fig-3-4.png)

图 3-4 点击 WarpGate 右侧的「编辑」按钮

**3. 填写配置信息**：按下面的内容填写。

```
官网链接：http://60.16.5.201:30488
API 请求地址：http://60.16.5.201:30488/v1
实际请求模型：qwen4-35b-a3b-nvfp4
```

- 先将 API 请求地址修改为上面的格式。
- 点击<strong>「手动添加」</strong>，将<strong>「实际请求模型」</strong>和<strong>「菜单显示名」</strong>填写为 qwen4-35b-a3b-nvfp4。
- 点击<strong>「获取模型列表」</strong>，选中 qwen4-35b-a3b-nvfp4，点击<strong>「应用」</strong>。
- 点击右下角<strong>「保存」</strong>。

> <strong>注意：</strong>这里一定要先点击右下角<strong>「保存」</strong>，再进行下一步。

![图 3-5　填写 API 请求地址和模型信息](fig-3-5.png)

图 3-5 填写 API 请求地址和模型信息

![图 3-6　勾选 qwen4-35b-a3b-nvfp4 后点击「应用」](fig-3-6.png)

图 3-6 勾选 qwen4-35b-a3b-nvfp4 后点击「应用」

**4. 修改 config.toml**：点击右下角保存后，重新进入刚刚编辑的内容，下拉找到 config.toml，输入下面的内容，然后点击<strong>「保存」</strong>。

```
web_search = "disabled"
```

![图 3-7　在 config.toml 中添加配置](fig-3-7.png)

图 3-7 在 config.toml 中添加配置

**5. 查看使用效果**：打开 Codex 即可。

![图 3-8　Codex 使用效果](fig-3-8.png)

图 3-8 Codex 使用效果

## 3.4 接入 Claude Code

可以复用在网关创建好的 API 密钥。

**1. 添加供应商**：在左侧功能栏选择 Claude Code，然后在右上角选择<strong>「添加供应商」</strong>，选择<strong>「自定义配置」</strong>。

![图 3-9　Claude Code 页面右上角的「添加供应商」](fig-3-9.png)

图 3-9 Claude Code 页面右上角的「添加供应商」

![图 3-10　选择「自定义配置」](fig-3-10.png)

图 3-10 选择「自定义配置」

**2. 填写配置**：填写好名称（示例为 qianwen）、官网链接、API 请求地址、实际请求模型（这里必须填写qwen4-35b-a3b-nvfp4），点击<strong>「保存」</strong>即可使用。

```
官网链接：http://60.16.5.201:30488
API 请求地址：http://60.16.5.201:30488
实际请求模型：qwen4-35b-a3b-nvfp4
```

![图 3-11　填写供应商配置](fig-3-11.png)

图 3-11 填写供应商配置

**3. 选择模型并测试**：

- 打开 PowerShell，输入 /model 选择模型。

![图 3-12　输入 /model 选择模型](fig-3-12.png)

图 3-12 输入 /model 选择模型

- 选择千问模型，按左右方向键可以选择推理强度。

![图 3-13　选择千问模型，用左右方向键调整推理强度](fig-3-13.png)

图 3-13 选择千问模型，用左右方向键调整推理强度

- 发送消息测试效果。

![图 3-14　测试效果](fig-3-14.png)

图 3-14 测试效果

# 4、配置参数速查

网关地址：[`http://60.16.5.201:30488/`](http://60.16.5.201:30488/)。下表汇总了两类模型在各接入场景下的关键配置，熟悉流程后可直接对照填写。

表 4-1 配置参数速查

| 配置项 | 国产模型（glm / deepseek） | 本地模型（local-qwen） |
| --- | --- | --- |
| 创建密钥：厂商 / 分组 | 厂商：国产模型；分组：glm 或 deepseek（示例为 glm） | 厂商：OpenAI；分组：local-qwen |
| 示例模型 | glm-5.4 | qwen4-35b-a3b-nvfp4 |
| 接入 Claude Code | 「导入到 CCS」一键导入再编辑供应商 | 手动「添加供应商」选择「自定义配置」 |
| 接入 Codex | 手动「添加供应商」（glm 选择 Zhipu GLM） | 「导入到 CCS」一键导入再编辑供应商 |
| Claude Code：官网链接 | 「导入到 CCS」自动填入 | http://60.16.5.201:30488 |
| Claude Code：请求地址 | 「导入到 CCS」自动填入 | http://60.16.5.201:30488 |
| Codex：官网链接 | http://60.16.5.201:30488/v1 | http://60.16.5.201:30488 |
| Codex：API 请求地址 | http://60.16.5.201:30488/v1 | http://60.16.5.201:30488/v1 |
| Codex：额外设置 | — | config.toml 中加入：web_search = "disabled" |
