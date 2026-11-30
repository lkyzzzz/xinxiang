#!/usr/bin/env bash
# 心象 · 部署前自检
#
# 用法（服务器上执行，不需要 chmod）：
#   bash preflight.sh
#
# 只读取信息，不安装、不修改任何东西。

echo "================ 1. 系统与架构 ================"
if [ -f /etc/os-release ]; then
  . /etc/os-release
  echo "发行版: ${PRETTY_NAME:-unknown}"
fi
echo "内核: $(uname -r)"
echo "架构: $(uname -m)"

echo
echo "================ 2. 资源 ================"
echo "CPU 核数: $(nproc)"
free -m 2>/dev/null | awk 'NR==1{print "内存总量: "$2" MB"}'
df -h / | awk 'NR==2{print "根分区可用: "$4" / "$2}'

echo
echo "================ 3. Node 运行环境 ================"
if command -v node >/dev/null 2>&1; then
  echo "node: $(node -v)  ($(command -v node))"
  # 单文件产物只需 Node 18+，源码直跑需要 22.18+
  major=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)
  if [ "$major" -ge 18 ]; then echo "结论: 可以跑打包后的单文件产物"; else echo "结论: 版本过低，需要升级到 18+"; fi
else
  echo "node: 未安装"
  echo "安装: curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs"
fi

echo
echo "================ 4. 到 DeepSeek 的出站连通性 ================"
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 https://api.deepseek.com 2>/dev/null)
if [ -n "$code" ] && [ "$code" != "000" ]; then
  echo "api.deepseek.com: HTTP $code（能连通，401 属于正常，没带 Key）"
else
  echo "api.deepseek.com: 无法连通 —— 检查安全组出方向 / DNS / 是否配了错误的代理"
fi

echo
echo "================ 5. 代理环境变量（有不一定是坏事，但会干扰出站） ================"
env | grep -iE "^(http|https|all|no)_proxy=" || echo "未设置代理变量（正常）"

echo
echo "================ 6. 端口占用 ================"
for p in 80 443 8787; do
  if (ss -lnt 2>/dev/null || netstat -lnt 2>/dev/null) | grep -q ":$p "; then
    echo "端口 $p: 已被占用"
  else
    echo "端口 $p: 空闲"
  fi
done

echo
echo "================ 7. 本机防火墙 ================"
if command -v ufw >/dev/null 2>&1; then ufw status 2>/dev/null | head -5; fi
if systemctl is-active firewalld >/dev/null 2>&1; then echo "firewalld: 运行中"; fi
echo "（阿里云还要在控制台「安全组」里放行 80/443，这一层脚本看不到）"

echo
echo "================ 8. nginx / 证书工具 ================"
command -v nginx >/dev/null 2>&1 && echo "nginx: $(nginx -v 2>&1)" || echo "nginx: 未安装"
command -v certbot >/dev/null 2>&1 && echo "certbot: 已安装" || echo "certbot: 未安装（有域名才需要）"

echo
echo "================ 9. 这台机器的公网出口 ================"
echo "公网 IP: $(curl -s --max-time 8 https://api.ipify.org 2>/dev/null || echo 获取失败)"
echo "所属国家: $(curl -s --max-time 8 https://ipinfo.io/country 2>/dev/null || echo 获取失败)"
echo "（CN = 大陆地域，绑域名对外提供 80/443 需要 ICP 备案）"

echo
echo "================ 10. 本机是否残留域名痕迹 ================"
echo "--- nginx server_name ---"
grep -rhE "^[[:space:]]*server_name" /etc/nginx/ 2>/dev/null | tr -s ' ' | sort -u || echo "无 / 未装 nginx"
echo "--- Apache ServerName ---"
grep -rhE "^[[:space:]]*ServerName" /etc/apache2 /etc/httpd 2>/dev/null | sort -u || echo "无"
echo "--- 已有 https 证书（有则说明配过域名）---"
ls /etc/letsencrypt/live 2>/dev/null || echo "无 letsencrypt 证书"
echo "--- 配置里出现过的域名 ---"
grep -rhoE "([a-z0-9-]+\.)+(com|cn|net|org|io|top|xyz|cc|me)" /etc/nginx /etc/apache2 /etc/hosts 2>/dev/null | sort -u | head -10 || echo "无"
echo
echo "注意：即使这里出现域名，也还要确认它的 A 记录指向的是本机公网 IP。"
echo "本机看不到「你名下买了哪些域名」，那要去阿里云控制台看。"

echo
echo "================ 自检结束 ================"
echo "把以上输出整段贴回对话即可，注意：不要贴出任何密码或 Key。"
