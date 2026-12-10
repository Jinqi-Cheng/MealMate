from io import BytesIO

from rest_framework.exceptions import APIException
from rest_framework.parsers import JSONParser


class BodyTooLarge(APIException):
    status_code = 413
    default_code = 'body_too_large'
    default_detail = '提交的内容太长，请缩短后重试。'
    public_detail = True


class BoundedJSONParser(JSONParser):
    def parse(self, stream, media_type=None, parser_context=None):
        limit = 64 * 1024
        body = stream.read(limit + 1)
        if len(body) > limit:
            raise BodyTooLarge()
        return super().parse(BytesIO(body), media_type, parser_context)
