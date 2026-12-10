# MealMate GitHub 同步指南

仓库使用 `main` 分支，远端名为 `origin`。以下命令在 Windows PowerShell 中运行。本机项目在 `D:\MealMate`，换电脑时按实际路径替换。[GitHub 仓库](https://github.com/Jinqi-Cheng/MealMate)

## 把本机改动推到 GitHub

```powershell
Set-Location D:\MealMate
git status --short --branch
git add -- README.md miniprogram/miniprogram/pages/today
git diff --cached --name-only
git diff --cached
git commit -m "更新首页交互"
git push
```

`git add` 里的路径和提交说明都是示例，按这次的改动替换。提交前核对暂存列表，尤其是 `miniprogram/project.config.json`。微信开发者工具可能把本机 AppID 和调试选项写进去，仓库内应保持游客 AppID。真实 `.env`、开发者工具私有配置、SQLite 和数据库备份已由 `.gitignore` 排除。

推送后运行 `git status --short --branch` 检查是否与 `origin/main` 同步。也可以用下面两条命令核对提交号，输出的哈希应一致。

```powershell
git rev-parse HEAD
git ls-remote origin refs/heads/main
```

## 把 GitHub 上的更新拉到本机

```powershell
Set-Location D:\MealMate
git status --short --branch
git pull --ff-only origin main
```

有未提交的业务改动时，先检查 `git diff`，保存或提交自己的工作。如果 Git 提示本机微信配置会被覆盖，可单独暂存该文件，拉取成功后再恢复。

```powershell
git stash push -m "本机微信配置" -- miniprogram/project.config.json
git pull --ff-only origin main
git stash apply 'stash@{0}'
```

只有刚才的暂存成功创建且拉取成功时，才运行 `git stash apply`。它会保留暂存备份。如果 `--ff-only` 提示无法快进，用 `git fetch origin` 和 `git log --oneline --left-right HEAD...origin/main` 看清两边的提交，再合并。推送出现 `non-fast-forward` 时也用这两条命令检查。

## 第一次在新电脑下载

在准备存放项目的目录运行。

```powershell
git clone https://github.com/Jinqi-Cheng/MealMate.git
Set-Location MealMate
git remote -v
```

克隆会自动配置 `origin` 和分支跟踪。已有本地项目但 `git remote -v` 没有列出 `origin` 时，先运行 `git remote add origin https://github.com/Jinqi-Cheng/MealMate.git`。等本地与远端历史对齐后，首次推送用 `git push -u origin main`。

## GitHub 连不上时怎么查

先区分网络和账号问题。上次 Git 报 `Failed to connect … over proxy 127.0.0.1`，原因是它用了旧端口 `7890`，而本机 Clash Verge 实际监听 `7897`。如果端口以后变了，以代理软件里显示的 HTTP 或混合代理端口为准。

```powershell
$mealMateRepo = 'https://github.com/Jinqi-Cheng/MealMate.git'
git remote -v
git config --show-origin --get-urlmatch http.proxy $mealMateRepo
git ls-remote origin HEAD
```

如果报代理连接失败，确认代理已运行，再用实际端口测试。看到 `TcpTestSucceeded : True` 表示本机端口可达，`git ls-remote` 返回提交号才表示 GitHub 也已连通。

```powershell
$mealMateProxyPort = 7897
Test-NetConnection 127.0.0.1 -Port $mealMateProxyPort
$mealMateProxy = "http://127.0.0.1:$mealMateProxyPort"
git -c "http.https://github.com/.proxy=$mealMateProxy" ls-remote origin HEAD
```

临时测试通过后，在 MealMate 项目目录保存代理设置，再重试原来的推送或拉取命令。

```powershell
git config --local 'http.https://github.com/.proxy' $mealMateProxy
git ls-remote origin HEAD
```

这个设置只写入当前克隆的 `.git/config`。如果还在新电脑克隆前，可以用同一个临时代理参数运行 `git -c "http.https://github.com/.proxy=$mealMateProxy" clone $mealMateRepo`，进到项目目录后再保存。

如果 Git 返回 `Authentication failed`、`403` 或 `Repository not found`，先核对仓库地址和登录账号。Windows 上可用 `git credential-manager github list` 查看已有登录；如果 Git 弹出登录窗口，用有仓库权限的账号授权后再试。拉取需要读取权限，推送需要写入权限。
