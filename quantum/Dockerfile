FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.9.21 /uv /usr/local/bin/uv
WORKDIR /service
ENV PATH="/service/.venv/bin:$PATH" OPENBLAS_NUM_THREADS=1 RAYON_NUM_THREADS=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY worker.py test_worker.py .
USER 10001
CMD ["python","-u","worker.py"]
