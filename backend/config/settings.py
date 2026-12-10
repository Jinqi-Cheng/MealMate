import os
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
DEBUG = os.getenv('MEALMATE_MODE') == 'development'
SECRET_KEY = os.getenv('DJANGO_SECRET_KEY', '')
ALLOWED_HOSTS = [host.strip() for host in os.getenv('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',') if host.strip()]
DEV_LOGIN = DEBUG and os.getenv('DEV_LOGIN') == '1'
AI_MOCK = DEBUG and os.getenv('AI_MOCK') == '1'
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = 'local-development-only-key-never-use-in-production'
    else:
        raise ImproperlyConfigured('DJANGO_SECRET_KEY is required')

INSTALLED_APPS = ['django.contrib.contenttypes', 'rest_framework', 'meals']
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'config.responses.private_api',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
TIME_ZONE = 'Asia/Shanghai'
USE_TZ = True
LANGUAGE_CODE = 'zh-hans'
APPEND_SLASH = False

db_engine = os.getenv('DB_ENGINE', 'sqlite' if DEBUG else 'postgresql')
if db_engine == 'sqlite' and DEBUG:
    DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': BASE_DIR / 'db.sqlite3'}}
elif db_engine == 'postgresql':
    DATABASES = {'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': os.getenv('POSTGRES_DB', 'mealmate'),
        'USER': os.getenv('POSTGRES_USER', 'mealmate'),
        'PASSWORD': os.getenv('POSTGRES_PASSWORD', ''),
        'HOST': os.getenv('POSTGRES_HOST', '127.0.0.1'),
        'PORT': os.getenv('POSTGRES_PORT', '5432'),
        'OPTIONS': {'connect_timeout': 5},
    }}
else:
    raise ImproperlyConfigured('Use PostgreSQL in production or SQLite in development')

SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SECURE_SSL_REDIRECT = not DEBUG
SECURE_HSTS_SECONDS = 86400 if not DEBUG else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = False
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = 'no-referrer'
CSRF_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_SECURE = not DEBUG
X_FRAME_OPTIONS = 'DENY'

PHOTO_MAX_BYTES = 2 * 1024 * 1024
PHOTO_BODY_MAX_BYTES = PHOTO_MAX_BYTES + 8192
FILE_UPLOAD_MAX_MEMORY_SIZE = PHOTO_BODY_MAX_BYTES
FILE_UPLOAD_HANDLERS = ['django.core.files.uploadhandler.MemoryFileUploadHandler']
DATA_UPLOAD_MAX_MEMORY_SIZE = 64 * 1024
DATA_UPLOAD_MAX_NUMBER_FIELDS = 8
DATA_UPLOAD_MAX_NUMBER_FILES = 1

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['meals.identity.SessionAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'UNAUTHENTICATED_USER': None,
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_PARSER_CLASSES': ['config.parsers.BoundedJSONParser'],
    'EXCEPTION_HANDLER': 'config.responses.api_error',
    'DEFAULT_THROTTLE_RATES': {'login': '20/minute', 'invite': '20/hour'},
    'NUM_PROXIES': 0,
}

WECHAT_APP_ID = os.getenv('WECHAT_APP_ID', '')
WECHAT_APP_SECRET = os.getenv('WECHAT_APP_SECRET', '')
API_BASE_URL = os.getenv('API_BASE_URL', '').rstrip('/')
API_KEY = os.getenv('API_KEY', '')
MODEL_NAME = os.getenv('MODEL_NAME', '')
AI_PROVIDER = os.getenv('AI_PROVIDER', 'openai-compatible')
AI_TIMEOUT_SECONDS = int(os.getenv('AI_TIMEOUT_SECONDS', '25'))
AI_DAILY_LIMIT = int(os.getenv('AI_DAILY_LIMIT', '24'))
if AI_PROVIDER not in {'deepseek', 'dashscope', 'openai-compatible'}:
    raise ImproperlyConfigured('AI_PROVIDER is unsupported')
if not 1 <= AI_TIMEOUT_SECONDS <= 35 or AI_DAILY_LIMIT < 1:
    raise ImproperlyConfigured('Check AI timeout and daily limit')
if API_BASE_URL:
    endpoint = urlsplit(API_BASE_URL)
    if endpoint.scheme != 'https' or not endpoint.hostname or endpoint.username or endpoint.password or endpoint.query or endpoint.fragment:
        raise ImproperlyConfigured('API_BASE_URL must be an HTTPS API base without credentials or query parameters')
