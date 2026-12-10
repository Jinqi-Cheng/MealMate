# MealMate 部署手册

以下路径、域名、端口都是 MealMate 的示例。对生产的任何变更需由服务器所有者单独授权。

## 首次部署前

- 核实 ECS 运行状态、内存、磁盘、Nginx 监听和启用站点。部署走独立域名，检查 `mealmate.example.com` 的替代域名未被使用。采用 Compose 时额外确认回环端口 `8011` 可用。
- 准备已备案的 HTTPS 子域名及其域名证书，准备微信 AppID、AppSecret 和经确认的数据处理条款。证书签发用现有证书流程，独立域名证书需在启用示例站点前就绪。
- 记录雀庄当前 HTTPS 健康检查的结果，部署后用相同路径核对。MealMate 保持自己的代码目录、系统服务、数据库、配置和日志。

## 初始化独立 PostgreSQL 数据库

在已有 PostgreSQL 实例使用管理员角色进入 `psql`，执行以下 SQL。`\password` 会交互式读取密码。

```sql
CREATE ROLE mealmate LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\password mealmate
CREATE DATABASE mealmate OWNER mealmate;
REVOKE ALL ON DATABASE mealmate FROM PUBLIC;
```

通过现有的本机 PostgreSQL 访问方式连接，例如 `127.0.0.1:5432`。确认服务环境使用应用专用角色和数据库后，再查看迁移计划并执行。雀庄的数据库对象与角色分别管理。若当前 PostgreSQL 配置阻止专用账号本机连接，先检查配置并单独确认必要变更。

## systemd 部署

1. 以授权的方式把审核过的 Git 版本放到 `/srv/mealmate`。创建独立系统账号 `mealmate`，并让其能读取代码与虚拟环境。`deploy/mealmate.service` 以 `www-data` 为进程组，供本机的 Nginx 工作进程访问 socket。按现有环境核实 Nginx 组名。
2. 在 `/srv/mealmate` 创建独立虚拟环境并安装依赖。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-prod.txt
```

3. 用 `.env.example` 创建 `/etc/mealmate/mealmate.env`，文件由 root 持有且权限为 `0600`。用单独生成的 Django 密钥、数据库凭据、微信凭据和 AI 凭据填充该文件。
4. 用 systemd 临时运行任务加载同一份环境文件，先核对检查和迁移计划，再执行迁移。示例命令需在已授权的服务器管理员会话中执行。

示例的 HSTS 只作用于 API 主机名，Django 会提示子域覆盖和预加载两项可选策略。

```sh
sudo systemd-run --wait --pipe --collect -p User=mealmate -p Group=www-data -p WorkingDirectory=/srv/mealmate/backend -p EnvironmentFile=/etc/mealmate/mealmate.env /srv/mealmate/.venv/bin/python manage.py check --deploy
sudo systemd-run --wait --pipe --collect -p User=mealmate -p Group=www-data -p WorkingDirectory=/srv/mealmate/backend -p EnvironmentFile=/etc/mealmate/mealmate.env /srv/mealmate/.venv/bin/python manage.py migrate --plan
sudo systemd-run --wait --pipe --collect -p User=mealmate -p Group=www-data -p WorkingDirectory=/srv/mealmate/backend -p EnvironmentFile=/etc/mealmate/mealmate.env /srv/mealmate/.venv/bin/python manage.py migrate --noinput
```

5. 安装并启动 MealMate 单元。

```sh
sudo install -m 0644 deploy/mealmate.service /etc/systemd/system/mealmate.service
sudo systemctl daemon-reload
sudo systemctl enable --now mealmate.service
sudo journalctl -u mealmate.service -n 50
```

6. 根据 [Nginx 示例](mealmate.nginx.conf) 启用 MealMate 独立站点。用实际域名替换配置中的全部占位符和证书路径，保留照片路由的大小上限、内存缓冲和 `proxy_request_buffering off`。先执行 `nginx -t`，测试通过后平滑重载 Nginx。保留雀庄的已有站点文件。

```sh
sudo nginx -t
sudo systemctl reload nginx
curl --fail --silent --show-error https://mealmate.example.com/api/v1/health/
```

健康接口确认 HTTP 进程可达。数据库连接通过前面的迁移，以及上线后的微信登录、保存餐食和读取今日统计验证。继续核对原服务健康检查。用两名真实体验者完成一轮邀请绑定、记录、照片请求、权限与解绑测试，确认数据库和日志里只有预期的文字及运行信息。

## Docker Compose 备选

在已经安装 Docker 的 Linux ECS 上，可用独立 Compose 项目替代 `mealmate.service`。现有 PostgreSQL 的数据库及专用角色仍按上文初始化。Compose 使用 Linux host 网络，以便访问 `127.0.0.1` 上的 PostgreSQL，并仅在已核实空闲的回环端口监听。按模板准备根目录 `.env`，Nginx 的 MealMate upstream 改为该回环地址，systemd 方案和 Compose 方案任选其一。

```sh
docker compose -p mealmate config --quiet
docker compose -p mealmate build api
docker compose -p mealmate run --rm api python manage.py check --deploy
docker compose -p mealmate run --rm api python manage.py migrate --plan
docker compose -p mealmate run --rm api python manage.py migrate --noinput
docker compose -p mealmate up -d api
docker compose -p mealmate logs --tail=50 api
```

## 备份、更新与回滚

- 仅备份独立的 `mealmate` 数据库。应用角色拥有该数据库，可以通过安全配置取得连接凭据。用 `pg_dump -Fc` 写入权限受限的目录并设定短期保留窗口。上线前在单独的临时数据库至少演练一次恢复。
- 更新前保存上一版 Git 提交和备份文件路径，查看 `migrate --plan`。确认更新后，仅重启 MealMate 服务或重建独立 Compose 项目的 `api` 容器。后端代码更新与微信体验版、正式版发布分别执行。
- 兼容现有数据库结构时，将 MealMate 应用代码切回上一个验证过的提交或镜像，然后只重启 MealMate。验证健康接口、历史记录、登录和雀庄健康检查。
- 若旧代码与迁移后的结构不兼容，先停止 MealMate 写入、保留当前数据库备份，再用独立临时库验证逆向迁移或备份恢复。备份恢复可能丢失备份后的写入或复现已经删除的数据，确认影响范围后才切换 MealMate 数据库。雀庄数据库和服务不参与回滚。
