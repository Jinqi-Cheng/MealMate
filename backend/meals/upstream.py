import json
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, build_opener


class UpstreamFailure(Exception):
    pass


class UpstreamTimeout(UpstreamFailure):
    pass


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def read_json(request, timeout, max_bytes):
    try:
        with build_opener(RejectRedirects()).open(request, timeout=timeout) as response:
            content = response.read(max_bytes + 1)
        if len(content) > max_bytes:
            raise UpstreamFailure()
        return json.loads(content)
    except TimeoutError:
        raise UpstreamTimeout() from None
    except HTTPError as error:
        error.close()
        raise UpstreamFailure() from None
    except URLError as error:
        if isinstance(error.reason, TimeoutError):
            raise UpstreamTimeout() from None
        raise UpstreamFailure() from None
    except (OSError, HTTPException, ValueError, RecursionError):
        raise UpstreamFailure() from None
