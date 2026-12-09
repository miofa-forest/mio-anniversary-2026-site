# Enable scanning on all stages
ARG BUILDKIT_SBOM_SCAN_CONTEXT=true
ARG BUILDKIT_SBOM_SCAN_STAGE=true

FROM node:26.14-trixie AS build

WORKDIR /app

COPY package.json ./
COPY package-lock.json ./
RUN npm ci
COPY . ./
RUN npm run check
RUN npm run build

RUN mkdir ./sbom
RUN npm install --global @cyclonedx/cyclonedx-npm@^6.0.1
RUN cyclonedx-npm --output-format JSON --output-file "./sbom/app.cdx.json" --validate --mc-type application

FROM node:26.14-trixie AS release

ENV NODE_ENV=production

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY drizzle.config.ts ./
COPY drizzle ./drizzle

COPY --from=build /app/build ./build
COPY --from=build /app/sbom ./sbom

USER 1000:1000

CMD [ "node", "build" ]

EXPOSE 3000
