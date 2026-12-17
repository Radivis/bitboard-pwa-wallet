FROM node:20-alpine

WORKDIR /app
COPY server.mjs address-utxos.mjs chain-view.mjs ./

ENV PORT=8080
EXPOSE 8080

CMD ["node", "server.mjs"]
