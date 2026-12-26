FROM node:20-alpine
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/api

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN npm run build --workspace=@krikbuzz/shared && npm run build --workspace=@krikbuzz/api

EXPOSE 4000
CMD ["npm", "run", "start", "--workspace=@krikbuzz/api"]
