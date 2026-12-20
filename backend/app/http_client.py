"""Bounded retries for transient public API failures."""

import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def open_with_retry(request: Request, timeout: int):
    for attempt in range(3):
        try:
            return urlopen(request, timeout=timeout)
        except HTTPError as error:
            if error.code != 429 and error.code < 500:
                raise
            if attempt == 2:
                raise
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
        time.sleep(0.25 * 2 ** attempt)
    raise RuntimeError("Retry loop exhausted")
