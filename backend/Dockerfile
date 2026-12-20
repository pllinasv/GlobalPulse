FROM python:3.13-slim AS base
COPY --from=ghcr.io/astral-sh/uv:0.9.21 /uv /usr/local/bin/uv
WORKDIR /service
ENV UV_COMPILE_BYTECODE=0 UV_LINK_MODE=copy PATH="/service/.venv/bin:$PATH" PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./

FROM base AS bindings
RUN uv sync --frozen --only-dev
COPY app/rpc/ingestion.proto app/rpc/
RUN python -m grpc_tools.protoc -I. --python_out=. --grpc_python_out=. app/rpc/ingestion.proto

FROM base
RUN uv sync --frozen --no-dev
COPY app app
COPY --from=bindings /service/app/rpc/ app/rpc/
USER 10001
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
