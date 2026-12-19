# MealMate 饭搭子

给两个人一起用的微信小程序。拍照或写一句话，核对 AI 的食物和份量估算，再保存到当天。首次微信登录会引导填写昵称、每日热量和目标体重，均可稍后设置。绑定后，饭搭子可互看历史饮食记录和当前热量、体重目标。体重趋势默认显示本人，可切换到饭搭子的近 7 天或 30 天记录，包括这个范围内的补记。

## 项目结构

```text
MealMate/
├─ backend/
│  ├─ config/               Django 与 REST API 配置
│  ├─ meals/                登录、绑定、饮食记录、目标、体重和 AI 识别
│  │  ├─ migrations/        Django 数据库迁移
│  │  ├─ recognition.schema.json
│  │  └─ tests.py
│  ├─ Dockerfile
│  └─ manage.py
├─ miniprogram/              微信开发者工具导入目录
│  └─ miniprogram/          原生 TypeScript、WXML、WXSS
├─ deploy/                  systemd、Nginx 与上线回滚手册
├─ compose.yml               独立 Docker Compose 备选
└─ .env.example              后端配置模板
```

## 本地开发

在项目根目录用 PowerShell 启动服务。Python 3.10 或以上均可，生产镜像使用 3.12。

```powershell
python -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
$env:MEALMATE_MODE = 'development'
$env:DB_ENGINE = 'sqlite'
$env:DEV_LOGIN = '1'
$env:AI_MOCK = '1'
& .\.venv\Scripts\python.exe backend/manage.py migrate
& .\.venv\Scripts\python.exe backend/manage.py runserver 127.0.0.1:8011
```

另开一个终端安装小程序类型检查依赖。

```powershell
Set-Location miniprogram
npm ci
npm run typecheck
```

在微信开发者工具中导入 `miniprogram/`。仓库使用游客 AppID 占位，开发版默认连本机后端。模拟器联调 `127.0.0.1` 时，可在该项目的本地设置中临时跳过域名校验。想用上面的模拟后端体验时，在 `config.ts` 把 `LOCAL_DEMO` 设为 `true`。点击「我的 → 体验登录」后，点「今日」饮食记录旁的「＋」选择拍照、相册或文字。模拟识别可用「一杯生米」「半碗熟米饭」试用份量换算。用「今日 → 饭搭子 → 生成邀请码」复制代码，再从「我的」切换本地体验账号并接受邀请。

### 本机联调真实微信登录和 AI

将 MealMate 的 AppID 写入开发者工具项目配置。在项目根目录的 `.env.local` 填入 `WECHAT_APP_ID`、`WECHAT_APP_SECRET` 和 DeepSeek 的 `API_KEY`。该文件由 Git 忽略。将 `config.ts` 中的 `LOCAL_DEMO` 设为 `false`，如有正在运行的本机后端，结束后再启动以下命令。

```powershell
& .\scripts\start-local.ps1 -WeChat -LiveAI
```

两个开关可以独立启用。省略 `-WeChat` 会使用体验账号，省略 `-LiveAI` 会使用模拟识别。

在项目根目录运行后端测试和迁移检查。

```powershell
$env:MEALMATE_MODE = 'development'
$env:DB_ENGINE = 'sqlite'
& .\.venv\Scripts\python.exe backend/manage.py test meals
& .\.venv\Scripts\python.exe backend/manage.py makemigrations --check --dry-run
```

## 微信小程序配置

1. 用 MealMate 自己的正式小程序 AppID 导入项目，在后端设置 `WECHAT_APP_ID` 和 `WECHAT_APP_SECRET`。小程序直接调用 `wx.login`，后端换取 OpenID，所以无需另建微信云函数或准备一个微信登录接口。
2. 在 `miniprogram/miniprogram/config.ts` 将 `RELEASE_API` 更新为 MealMate 的 HTTPS `/api/v1` 地址。要在开发版也连正式配置，设置 `USE_LOCAL_BACKEND = false`。体验版和正式版始终使用 `RELEASE_API`。
3. 在微信公众平台分别配置相同的 HTTPS **request 合法域名**和 **uploadFile 合法域名**。填写主机名，实际请求路径由小程序拼接。开发者工具恢复 TLS 和域名校验。
4. 在微信公众平台的「用户隐私保护指引」中声明「选中的照片或视频信息」和「剪贴板」，确认当前体验版使用的指引已生效。说明用户通过相机或相册提交食物照片用于识别，点「复制邀请码」时小程序把邀请码写入剪贴板。写清食物照片和文字发给哪家 AI 服务商、其处理和留存条款，以及数据导出和删除入口。用两名授权体验者验证登录、相机、相册、邀请码复制、分享导出和绑定。[微信小程序隐私指引适配说明](https://cloud.tencent.com/document/product/1301/97930)

## 环境变量

以 [.env.example](.env.example) 为模板。systemd 使用 `/etc/mealmate/mealmate.env`，Compose 使用项目根目录的 `.env`，本地 PowerShell 将需要的值设为进程环境变量。示例配置文件中的凭据均为占位符。

| 变量 | 用途 |
| --- | --- |
| `MEALMATE_MODE` | 默认为生产，只有 `development` 启用本地开发模式 |
| `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` | 独立随机密钥和允许的 API 主机列表。多个主机用逗号分隔 |
| `DB_ENGINE` | 生产使用 `postgresql`，本地开发可用 `sqlite` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT` | MealMate 专用数据库与账号及现有数据库实例的连接信息 |
| `WECHAT_APP_ID`, `WECHAT_APP_SECRET` | MealMate 的微信小程序凭据，AppSecret 仅设置在服务端 |
| `API_BASE_URL`, `API_KEY`, `MODEL_NAME` | AI API 的 HTTPS 基地址、服务端密钥、模型 ID。基地址不带 `/chat/completions` |
| `AI_PROVIDER` | `dashscope`、`deepseek` 或 `openai-compatible`。前两者分别发送各自关闭思考模式的参数 |
| `AI_TIMEOUT_SECONDS`, `AI_DAILY_LIMIT` | 默认连接及读取超时为 25 秒，每账号每日最多 24 次调用，识别失败也可能计入用量 |
| `DEV_LOGIN`, `AI_MOCK` | 本地体验开关，两个开关均受开发模式约束 |
| `MEALMATE_PORT` | Compose 备选在服务器回环地址的端口，默认 `8011`，上线前核实 |

## AI 接入与照片处理

拍照和文字接口使用相同的 JSON Schema。模型提取食物、重量、热量、三大营养素、置信度和估算依据。识别结果先进入可编辑草稿。微信登录码、昵称、体重、目标和饭搭子关系不会发送给模型。线上模型通过服务端直接调用 OpenAI 兼容 Chat Completions。

所有食物在核对页和日记中都使用克。生米和熟米饭分别使用对应的营养参考值。文字可以输入实测克数，也可以描述容积或大小供 AI 估算。没有明确容器大小时，生米按 180 mL 量米杯平盛一杯约 150 克，熟米饭按 250 mL 家用碗松盛一碗约 165 克。实际重量受米种、含水量和盛装方式影响。[象印量米杯说明](https://www.zojirushi.co.jp/toiawase/TR_PDF/NPZW.pdf#page=4) · [USDA 米饭重量和营养参考](https://www.ars.usda.gov/ARSUserFiles/oc/np/NutritiveValueofFoods/NutritiveValueofFoods.pdf#page=56)

- **阿里云百炼。** 方案默认候选为 `qwen3-vl-flash` 非思考模式。将控制台为实际业务空间和地域提供的兼容模式地址填入 `API_BASE_URL`，`AI_PROVIDER=dashscope`。官方文档列出图片输入和 JSON Object 支持。[视觉输入](https://help.aliyun.com/zh/model-studio/vision) · [结构化输出](https://help.aliyun.com/zh/model-studio/qwen-structured-output)
- **DeepSeek。** 可以设置 `AI_PROVIDER=deepseek`、`API_BASE_URL=https://api.deepseek.com`、`MODEL_NAME=deepseek-flash`，并在环境变量里填入自己的 API Key。这个模型的 Chat Completions 支持内联图片和 JSON 输出。[视觉输入](https://api-docs.deepseek.com/guides/vision/) · [JSON 输出](https://api-docs.deepseek.com/guides/json_mode/)
- 真金钥第一次联调时，先各用一条测试文字和一张无个人信息的测试照片验证所选 API 基地址、模型和 JSON 模式，再用两部手机验证速度与识别质量。

客户端使用微信临时文件，压缩后通过 HTTPS 上传。选图后可以补充菜名、配料和实际吃下的份量，说明会随照片一起发给模型。Nginx 的照片路由关闭请求体代理缓冲并用内存缓冲限制体积，Django 使用内存上传处理器，照片经验证、去元数据后直接以内联数据发送给模型。应用只在用户确认保存时写入文字和营养数据，媒体文件、URL、Base64 和请求正文不进入数据库、业务日志或历史页面。服务器部署时同时检查系统和反向代理的调试日志、转储和请求采集设置。

**第三方留存由服务商和实际账户条款决定。** DeepSeek 开放平台隐私政策第六、七章说明平台处理 API 的输入、输出和图片，并可能在去标识化等条件下将输入输出用于模型及服务改进，另有书面约定时以约定为准。百炼国际站公开政策说明推理输入输出默认保留不超过 30 天，并按条件提供零持久化留存选项。需单独核对所选账号、地域、模型和调用方式适用的政策。请将最终选用的服务商及条款写入小程序隐私指引。[DeepSeek 开放平台政策](https://cdn.deepseek.com/policies/zh-CN/deepseek-open-platform-privacy-policy.html) · [百炼国际站数据留存政策](https://www.alibabacloud.com/help/zh/model-studio/data-retention-policy)

「我的目标」可单独设置每日热量和目标体重。体重每天保留一条记录，没有自动到期时间。趋势页按所选范围显示近 7 天或 30 天，完整体重历史可随个人数据导出。

用户可导出自己的 JSON 数据，也可以删除饮食记录或账号。删除账号会一并删除个人目标、体重和会话。数据库备份按部署者设置的保留窗口到期，恢复备份时需保留已执行的删除结果。

## GitHub 版本管理

项目使用 `main` 分支。日常推送、拉取、换电脑克隆，以及 GitHub 连不上时的 Windows 代理排查，见 [GitHub 同步指南](docs/github-sync.md)。

## 部署和回滚

生产建议沿用 systemd、Gunicorn 和 Nginx。备选 Compose 只启动应用容器，连接同台 ECS 的 PostgreSQL。数据库初始化、首次部署、更新、备份和回滚见 [部署手册](deploy/README.md)。
