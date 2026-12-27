# docker.io/library/node:24.22.1-bookworm-slim
FROM docker.io/library/node@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS tools
RUN npm install --global --ignore-scripts pnpm@10.33.0
WORKDIR /opt/ax
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
WORKDIR /opt/ade
COPY ade/ ./
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm exec tsc -b apps/cli && chmod -R a+rX /opt/ade /opt/ax

# docker.io/library/python:3.13-slim-bookworm
FROM docker.io/library/python@sha256:e7eb637a371cde6969075753238611dfda78dc9eeea4b5790708ebf4f1addee7
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
COPY --from=tools /usr/local/bin/node /usr/local/bin/node
COPY --from=tools /usr/local/lib/node_modules/pnpm /usr/local/lib/node_modules/pnpm
RUN ln -s ../lib/node_modules/pnpm/bin/pnpm.cjs /usr/local/bin/pnpm
COPY --from=tools /opt/ax /opt/ax
COPY --from=tools /opt/ade /opt/ade
RUN useradd --uid 10001 --user-group --no-create-home --home-dir /tmp --shell /usr/sbin/nologin ax-engineering && \
    useradd --uid 10002 --user-group --no-create-home --home-dir /tmp --shell /usr/sbin/nologin ax-reader && \
    node --version && python --version && pnpm --version
USER 10002:10002
