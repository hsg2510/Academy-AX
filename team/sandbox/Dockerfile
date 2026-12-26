# docker.io/library/node:24.22.1-bookworm-slim
FROM docker.io/library/node@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS runtime
# docker.io/library/python:3.13-slim-bookworm
FROM docker.io/library/python@sha256:e7eb637a371cde6969075753238611dfda78dc9eeea4b5790708ebf4f1addee7
COPY --from=runtime /usr/local/bin/node /usr/local/bin/node
RUN node --version && python --version
USER 10002:10002
