# build stage
FROM node:lts-alpine AS build-stage
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npx update-browserslist-db@latest
RUN npm run build

FROM node:lts-alpine AS social-preview-stage
WORKDIR /app
COPY --from=build-stage /app/dist ./dist
COPY scripts/generate-social-previews.js scripts/serve-social-previews.js ./scripts/
COPY src/page-carousel-query.js ./src/
COPY package.json ./
EXPOSE 3000
CMD ["node", "scripts/serve-social-previews.js"]

# production stage
FROM nginx:stable-alpine AS production-stage
COPY ./default.conf /etc/nginx/conf.d/default.conf
COPY --from=build-stage /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
