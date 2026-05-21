#!/bin/bash
# 服务监控脚本 - 每 5 分钟检查一次
# 异常时记录日志，可通过 QClaw 配置通知

LOG_FILE="$HOME/business-os/monitor.log"
TIMESTAMP=$(date '+%Y-%m-%d %H:%M:%S')

# 初始化日志
mkdir -p "$(dirname "$LOG_FILE")"
echo "[$TIMESTAMP] ===== 开始检查 =====" >> "$LOG_FILE"

# 1. 检查 BusinessOS API (端口 8293)
if curl -s --connect-timeout 5 http://localhost:8293/health | grep -q "ok"; then
    echo "[$TIMESTAMP] ✅ BusinessOS API (端口 8293) 正常" >> "$LOG_FILE"
else
    echo "[$TIMESTAMP] ❌ BusinessOS API (端口 8293) 未响应！" >> "$LOG_FILE"
    # 尝试重启
    cd ~/business-os && pm2 restart businessos-api >> "$LOG_FILE" 2>&1
    echo "[$TIMESTAMP] 🔄 已尝试重启 BusinessOS API" >> "$LOG_FILE"
fi

# 2. 检查 PM2 管理的服务
PM2_OFFLINE=$(pm2 jlist 2>/dev/null | python3 -c "import sys, json; data=json.load(sys.stdin); print(sum(1 for p in data if p['pm2_env']['status'] != 'online'))" 2>/dev/null || echo "1")
if [ "$PM2_OFFLINE" = "0" ]; then
    echo "[$TIMESTAMP] ✅ PM2 服务全部在线" >> "$LOG_FILE"
else
    echo "[$TIMESTAMP] ❌ PM2 有 $PM2_OFFLINE 个服务异常！" >> "$LOG_FILE"
    pm2 list >> "$LOG_FILE" 2>&1
fi

# 3. 检查 Hermes 本地 (端口 18789)
if curl -s --connect-timeout 5 http://localhost:18789/health 2>/dev/null | grep -q "ok\|active"; then
    echo "[$TIMESTAMP] ✅ Hermes 本地 (端口 18789) 正常" >> "$LOG_FILE"
else
    echo "[$TIMESTAMP] ⚠️ Hermes 本地 (端口 18789) 未响应（可能未启动）" >> "$LOG_FILE"
fi

# 4. 检查磁盘空间（低于 10GB 时警告）
DISK_FREE=$(df -g / | awk 'NR==2 {print $4}')
if [ "$DISK_FREE" -lt 10 ]; then
    echo "[$TIMESTAMP] ⚠️ 磁盘空间不足：${DISK_FREE}GB 剩余" >> "$LOG_FILE"
fi

echo "[$TIMESTAMP] ===== 检查完成 =====" >> "$LOG_FILE"
echo "" >> "$LOG_FILE"

# 只保留最近 1000 行日志
tail -1000 "$LOG_FILE" > "$LOG_FILE.tmp" && mv "$LOG_FILE.tmp" "$LOG_FILE"

# 如果有错误，输出到 stdout（供 cron 邮件通知或 QClaw 捕获）
if tail -1 "$LOG_FILE" | grep -q "❌"; then
    echo "[$TIMESTAMP] 检测到服务异常，查看日志: $LOG_FILE"
fi
