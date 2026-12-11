import hashlib
import secrets
from datetime import timedelta
from urllib.parse import urlencode
from urllib.request import Request

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import APIException, AuthenticationFailed, ValidationError

from .models import Account, Session
from .upstream import UpstreamFailure, read_json


class LoginUnavailable(APIException):
    status_code = 503
    default_code = 'wechat_unavailable'
    default_detail = '微信登录暂时不可用，请稍后重试。'
    public_detail = True


class SessionAuthentication(BaseAuthentication):
    def authenticate(self, request):
        header = get_authorization_header(request).split()
        if not header:
            return None
        if len(header) != 2 or header[0].lower() != b'bearer' or len(header[1]) > 128:
            raise AuthenticationFailed()
        session = Session.objects.select_related('account').filter(
            digest=hashlib.sha256(header[1]).hexdigest(), expires_at__gt=timezone.now(),
        ).first()
        if session is None:
            raise AuthenticationFailed()
        return session.account, session

    def authenticate_header(self, request):
        return 'Bearer'


def login_account(code):
    is_demo = settings.DEV_LOGIN and code in {'demo-a', 'demo-b'}
    if is_demo:
        openid, name = f'local-only:{code}', {'demo-a': '小谷', 'demo-b': '阿禾'}[code]
    else:
        if not settings.WECHAT_APP_ID or not settings.WECHAT_APP_SECRET:
            raise LoginUnavailable()
        query = urlencode({
            'appid': settings.WECHAT_APP_ID, 'secret': settings.WECHAT_APP_SECRET,
            'js_code': code, 'grant_type': 'authorization_code',
        })
        try:
            payload = read_json(Request('https://api.weixin.qq.com/sns/jscode2session?' + query), 6, 8192)
        except UpstreamFailure:
            raise LoginUnavailable() from None
        if not isinstance(payload, dict):
            raise LoginUnavailable()
        openid = payload.get('openid')
        if payload.get('errcode') in (40029, 40163):
            raise ValidationError('登录凭证已失效，请重新登录。')
        if payload.get('errcode') or not isinstance(openid, str) or not 1 <= len(openid) <= 128:
            raise LoginUnavailable()
        name = '饭搭子'
    account, created = Account.objects.get_or_create(openid=openid, defaults={'name': name})
    token = secrets.token_urlsafe(32)
    now = timezone.now()
    Session.objects.filter(account=account, expires_at__lte=now).delete()
    Session.objects.create(account=account, digest=hashlib.sha256(token.encode()).hexdigest(), expires_at=now + timedelta(days=30))
    return {'token': token, 'needs_nickname': created and not is_demo}
