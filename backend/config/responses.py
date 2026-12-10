from django.http import JsonResponse
from rest_framework.exceptions import ValidationError
from rest_framework.views import exception_handler


ERROR_MESSAGES = {
    400: '请检查填写的内容。',
    401: '请重新登录。',
    403: '你没有权限执行此操作。',
    404: '找不到这条记录。',
    405: '此操作不可用。',
    415: '不支持此数据格式。',
    429: '操作太频繁，请稍后再试。',
}


def api_error(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None
    code = getattr(exc, 'default_code', 'request_error')
    message = ERROR_MESSAGES.get(response.status_code, '暂时无法完成，请稍后再试。')
    if getattr(exc, 'public_detail', False) or isinstance(exc, ValidationError) and not isinstance(exc.detail, (dict, list)):
        message = str(exc.detail)
    response.data = {'code': code, 'message': message}
    return response


def private_api(get_response):
    def middleware(request):
        response = get_response(request)
        response.headers['Cache-Control'] = 'no-store'
        return response
    return middleware


def bad_request(request, exception):
    return JsonResponse({'code': 'bad_request', 'message': ERROR_MESSAGES[400]}, status=400)


def not_found(request, exception):
    return JsonResponse({'code': 'not_found', 'message': ERROR_MESSAGES[404]}, status=404)


def server_error(request):
    return JsonResponse({'code': 'server_error', 'message': '暂时无法完成，请稍后再试。'}, status=500)
