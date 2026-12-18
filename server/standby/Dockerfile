# Saathi Standby API + durable worker (zero external npm dependencies)
FROM node:24-slim

WORKDIR /app

COPY server/standby ./server/standby

RUN mkdir -p /data

ENV STANDBY_HOST=0.0.0.0
ENV STANDBY_PORT=8787
ENV STANDBY_DB_PATH=/data/standby.sqlite
ENV STANDBY_DEMO_MODE=true
ENV STANDBY_DELIVERY_MODE=simulated

EXPOSE 8787

CMD ["node", "server/standby/server.mjs"]
