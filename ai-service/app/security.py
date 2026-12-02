import hmac
import os

from fastapi import Header, HTTPException


def require_internal_api_key(x_internal_api_key: str | None = Header(default=None)):
    expected_key = os.getenv("AI_SERVICE_API_KEY")
    if not expected_key:
        if os.getenv("NODE_ENV") == "production":
            raise HTTPException(status_code=503, detail="Internal API authentication is not configured.")
        return

    if not x_internal_api_key or not hmac.compare_digest(x_internal_api_key, expected_key):
        raise HTTPException(status_code=401, detail="Invalid internal API key.")
