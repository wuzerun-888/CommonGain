# 共盈沟通在线服务（im-gateway）镜像
# 构建（在仓库根目录执行）：
#   docker build -f services/im-gateway/Dockerfile -t commongain-gateway .
# 运行：
#   docker run -d --name commongain -p 127.0.0.1:8787:8787 \
#     -v commongain-data:/data \
#     -e CG_SMS_WEBHOOK_URL=https://sms.example.com/send -e CG_SMS_WEBHOOK_TOKEN=xxx \
#     commongain-gateway
# 需要 Node ≥ 22.5（使用内置 node:sqlite 持久化）。

FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    CG_DB_PATH=/data/gateway.db \
    CG_WEB_ROOT=/app/apps/commongain \
    CG_CORS_ORIGIN=*

WORKDIR /app

COPY apps/commongain ./apps/commongain
COPY services/im-gateway ./services/im-gateway

RUN mkdir -p /data && chown -R node:node /data /app
USER node

VOLUME ["/data"]
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "services/im-gateway/index.js"]