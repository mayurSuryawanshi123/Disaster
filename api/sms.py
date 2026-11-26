"""
DisasterOps Fast2SMS Client & Indian Phone Normalization.
Never logs phone numbers, message bodies, OTP codes, or the API key.
"""

import os
import re
import logging
from typing import Iterable, List, Optional, Set, Union

import httpx

logger = logging.getLogger("disasterops_api.sms")

FAST2SMS_ENDPOINT = "https://www.fast2sms.com/dev/bulkV2"
VALID_PROVIDERS = ("demo", "fast2sms")
_IN_MOBILE_RE = re.compile(r"^[6-9]\d{9}$")


class SmsError(Exception):
    """Raised when SMS normalization, configuration, or provider delivery fails."""


def normalize_in(number: str) -> str:
    """
    Accept +91XXXXXXXXXX, 91XXXXXXXXXX, or XXXXXXXXXX.
    Return the 10-digit Indian mobile number matching ^[6-9]\\d{9}$,
    else raise SmsError("Invalid Indian mobile number").
    """
    if not isinstance(number, str):
        raise SmsError("Invalid Indian mobile number")

    raw = number.strip()
    if raw.startswith("+91"):
        digits = raw[3:]
    elif len(raw) == 12 and raw.startswith("91"):
        digits = raw[2:]
    elif len(raw) == 10:
        digits = raw
    else:
        raise SmsError("Invalid Indian mobile number")

    if not _IN_MOBILE_RE.fullmatch(digits):
        raise SmsError("Invalid Indian mobile number")

    return digits


def to_e164_in(number: str) -> str:
    """Normalize an Indian mobile number and return +91XXXXXXXXXX."""
    return f"+91{normalize_in(number)}"


def get_otp_provider() -> str:
    val = (os.getenv("OTP_SMS_PROVIDER") or "demo").strip().lower()
    if val not in VALID_PROVIDERS:
        raise RuntimeError(
            f"Invalid OTP_SMS_PROVIDER '{val}'. Must be 'demo' or 'fast2sms'."
        )
    return val


def get_alert_provider() -> str:
    val = (os.getenv("ALERT_SMS_PROVIDER") or "demo").strip().lower()
    if val not in VALID_PROVIDERS:
        raise RuntimeError(
            f"Invalid ALERT_SMS_PROVIDER '{val}'. Must be 'demo' or 'fast2sms'."
        )
    return val


def get_fast2sms_api_key() -> str:
    return (os.getenv("FAST2SMS_API_KEY") or "").strip()


def get_sms_allowlist() -> Set[str]:
    """
    Parse SMS_ALLOWLIST (comma-separated 10-digit Indian numbers).
    Returns an empty set when unset/empty (meaning send to everyone).
    """
    raw = (os.getenv("SMS_ALLOWLIST") or "").strip()
    if not raw:
        return set()

    allowed: Set[str] = set()
    for part in raw.split(","):
        item = part.strip()
        if not item:
            continue
        allowed.add(normalize_in(item))
    return allowed


def validate_sms_config() -> None:
    """
    Validate SMS provider env flags at startup.
    Fails fast with a clear message if a provider is 'fast2sms' and FAST2SMS_API_KEY is missing.
    """
    otp_prov = get_otp_provider()
    alert_prov = get_alert_provider()
    if (otp_prov == "fast2sms" or alert_prov == "fast2sms") and not get_fast2sms_api_key():
        raise RuntimeError(
            "FAST2SMS_API_KEY is required when OTP_SMS_PROVIDER or ALERT_SMS_PROVIDER is 'fast2sms'."
        )
    # Validate allowlist entries if configured
    get_sms_allowlist()


def _normalize_many(numbers: Union[List[str], str, Iterable[str]]) -> List[str]:
    if isinstance(numbers, str):
        raw_items = [part.strip() for part in numbers.split(",") if part.strip()]
    else:
        raw_items = [str(part).strip() for part in numbers if str(part).strip()]

    if not raw_items:
        raise SmsError("No valid recipient numbers provided")

    seen: Set[str] = set()
    normalized: List[str] = []
    for item in raw_items:
        norm = normalize_in(item)
        if norm not in seen:
            seen.add(norm)
            normalized.append(norm)
    return normalized


def is_number_allowlisted(number: str) -> bool:
    """Return True if allowlist is empty or the normalized number is in SMS_ALLOWLIST."""
    allowlist = get_sms_allowlist()
    if not allowlist:
        return True
    return normalize_in(number) in allowlist


async def send_sms(
    numbers: Union[List[str], str],
    text: str,
    *,
    client: Optional[httpx.AsyncClient] = None,
) -> str:
    """
    Send an SMS via Fast2SMS bulkV2 quick route ("q").
    Per docs.fast2sms.com, Quick SMS ("q") automatically detects English vs Unicode
    (Marathi/Devanagari) from the UTF-8 message string; no extra language flag is needed.
    Returns provider request_id on success, or "skipped" if all numbers are filtered
    by SMS_ALLOWLIST. Raises SmsError on failure.
    Never logs phone numbers, message bodies, OTP codes, or API keys.
    """
    normalized_numbers = _normalize_many(numbers)

    allowlist = get_sms_allowlist()
    if allowlist:
        target_numbers = [n for n in normalized_numbers if n in allowlist]
        if not target_numbers:
            return "skipped"
    else:
        target_numbers = normalized_numbers

    api_key = get_fast2sms_api_key()
    if not api_key:
        raise SmsError("FAST2SMS_API_KEY is not configured")

    headers = {
        "authorization": api_key,
        "Content-Type": "application/json",
    }
    payload = {
        "route": "q",
        "numbers": ",".join(target_numbers),
        "message": text,
    }

    try:
        if client is not None:
            response = await client.post(FAST2SMS_ENDPOINT, headers=headers, json=payload)
        else:
            async with httpx.AsyncClient(timeout=15.0) as owned_client:
                response = await owned_client.post(
                    FAST2SMS_ENDPOINT, headers=headers, json=payload
                )
    except httpx.TimeoutException:
        logger.error("Fast2SMS request timed out")
        raise SmsError("SMS provider timed out")
    except httpx.HTTPError as exc:
        logger.error("Fast2SMS transport error (%s)", type(exc).__name__)
        raise SmsError("SMS transport error")

    data = None
    try:
        data = response.json()
    except Exception:
        data = None

    if response.status_code == 200 and isinstance(data, dict) and data.get("return") is True:
        return str(data.get("request_id") or "sent")

    provider_msg = data.get("message") if isinstance(data, dict) else None
    if provider_msg is not None:
        logger.error("Fast2SMS error: %s", provider_msg)
        raise SmsError(str(provider_msg))

    logger.error("Fast2SMS HTTP error: %s", response.status_code)
    raise SmsError(f"SMS delivery failed (HTTP {response.status_code})")


async def send_otp_sms(
    number: str,
    text: str,
    *,
    client: Optional[httpx.AsyncClient] = None,
) -> str:
    """Send an OTP SMS respecting OTP_SMS_PROVIDER and SMS_ALLOWLIST."""
    norm = normalize_in(number)
    if get_otp_provider() == "demo":
        return "demo"
    if not is_number_allowlisted(norm):
        return "skipped"
    return await send_sms([norm], text, client=client)


async def send_alert_sms(
    numbers: Union[List[str], str],
    text: str,
    *,
    client: Optional[httpx.AsyncClient] = None,
) -> str:
    """Send an alert SMS respecting ALERT_SMS_PROVIDER and SMS_ALLOWLIST."""
    norm_list = _normalize_many(numbers)
    if get_alert_provider() == "demo":
        return "demo"
    allowlist = get_sms_allowlist()
    if allowlist:
        norm_list = [n for n in norm_list if n in allowlist]
        if not norm_list:
            return "skipped"
    return await send_sms(norm_list, text, client=client)
