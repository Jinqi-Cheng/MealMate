FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt requirements-prod.txt ./
RUN pip install --no-cache-dir -r requirements-prod.txt \
    && groupadd --gid 10001 mealmate \
    && useradd --uid 10001 --gid mealmate --no-create-home mealmate
COPY --chown=mealmate:mealmate . .
USER mealmate
CMD ["gunicorn", "config.wsgi:application", "--bind", "127.0.0.1:8011", "--workers", "1", "--threads", "4", "--timeout", "45", "--error-logfile", "-"]
