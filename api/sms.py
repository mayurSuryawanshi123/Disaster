"""
DisasterOps Fast2SMS Client (Quick SMS & WhatsApp API) & Indian Phone Normalization.
Never logs phone numbers, message bodies, OTP codes, or the API key.
"""

import os
import re
import logging
from typing import Iterable, List, Optional, Sequence, Set, Union

import httpx

logger = logging.getLogger("disasterops_api.sms")

FAST2SMS_ENDPOINT = "https://www.fast2sms.com/dev/bulkV2"
FAST2SMS_WHATSAPP_ENDPOINT = "https://www.fast2sms.com/dev/whatsapp"
VALID_PROVIDERS = ("demo", "fast2sms", "whatsapp")
_IN_MOBILE_RE = re.compile(r"^[6-9]\d{9}$")
_OTP_DIGITS_RE = re.compile(r"\b(\d{6})\b")


class SmsError(Exception):
    """Raised when SMS/WhatsApp normalization, configuration, or provider delivery fails."""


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
            f"Invalid OTP_SMS_PROVIDER '{val}'. Must be 'demo', 'fast2sms', or 'whatsapp'."
        )
    return val


def get_alert_provider() -> str:
    val = (os.getenv("ALERT_SMS_PROVIDER") or "demo").strip().lower()
    if val not in VALID_PROVIDERS:
        raise RuntimeError(
            f"Invalid ALERT_SMS_PROVIDER '{val}'. Must be 'demo', 'fast2sms', or 'whatsapp'."
        )
    return val


def get_fast2sms_api_key() -> str:
    return (os.getenv("FAST2SMS_API_KEY") or "").strip()


def get_wa_phone_number_id() -> str:
    return (os.getenv("FAST2SMS_WA_PHONE_NUMBER_ID") or "").strip()


def get_wa_otp_message_id() -> str:
    return (os.getenv("FAST2SMS_WA_OTP_MESSAGE_ID") or "").strip()


def get_wa_alert_message_id() -> str:
    return (os.getenv("FAST2SMS_WA_ALERT_MESSAGE_ID") or "").strip()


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
    Validate SMS/WhatsApp provider env flags at startup.
    Fails fast with a clear message if required Fast2SMS credentials are missing.
    """
    otp_prov = get_otp_provider()
    alert_prov = get_alert_provider()
    if otp_prov in ("fast2sms", "whatsapp") or alert_prov in ("fast2sms", "whatsapp"):
        if not get_fast2sms_api_key():
            raise RuntimeError(
                "FAST2SMS_API_KEY is required when OTP_SMS_PROVIDER or ALERT_SMS_PROVIDER is 'fast2sms' or 'whatsapp'."
            )
    if otp_prov == "whatsapp":
        if not get_wa_phone_number_id():
            raise RuntimeError(
                "FAST2SMS_WA_PHONE_NUMBER_ID is required when OTP_SMS_PROVIDER is 'whatsapp'."
            )
        if not get_wa_otp_message_id():
            raise RuntimeError(
                "FAST2SMS_WA_OTP_MESSAGE_ID is required when OTP_SMS_PROVIDER is 'whatsapp'."
            )
    if alert_prov == "whatsapp":
        if not get_wa_phone_number_id():
            raise RuntimeError(
                "FAST2SMS_WA_PHONE_NUMBER_ID is required when ALERT_SMS_PROVIDER is 'whatsapp'."
            )
        if not get_wa_alert_message_id():
            raise RuntimeError(
                "FAST2SMS_WA_ALERT_MESSAGE_ID is required when ALERT_SMS_PROVIDER is 'whatsapp'."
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


async def send_whatsapp_template(
    numbers: Union[List[str], str],
    message_id: str,
    variables_values: Union[str, Sequence[str]],
    *,
    client: Optional[httpx.AsyncClient] = None,
) -> str:
    """
    Send a template message via Fast2SMS WhatsApp API (/dev/whatsapp).
    Returns provider request_id on success, or "skipped" if all numbers are
    filtered by SMS_ALLOWLIST. Raises SmsError on failure.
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
    phone_number_id = get_wa_phone_number_id()
    tmpl_id = (message_id or "").strip()
    if not api_key or not phone_number_id or not tmpl_id:
        raise SmsError("Fast2SMS WhatsApp credentials or template ID are not configured")

    if isinstance(variables_values, str):
        vars_joined = variables_values.replace("\r", " ").replace("\n", " ").strip()
    else:
        vars_joined = "|".join(
            str(v).replace("|", " ").replace("\r", " ").replace("\n", " ").strip()
            for v in variables_values
        )

    headers = {"authorization": api_key}
    params = {
        "message_id": tmpl_id,
        "phone_number_id": phone_number_id,
        "numbers": ",".join(target_numbers),
        "variables_values": vars_joined,
    }

    try:
        if client is not None:
            response = await client.get(
                FAST2SMS_WHATSAPP_ENDPOINT, headers=headers, params=params
            )
        else:
            async with httpx.AsyncClient(timeout=15.0) as owned_client:
                response = await owned_client.get(
                    FAST2SMS_WHATSAPP_ENDPOINT, headers=headers, params=params
                )
    except httpx.TimeoutException:
        logger.error("Fast2SMS WhatsApp request timed out")
        raise SmsError("WhatsApp provider timed out")
    except httpx.HTTPError as exc:
        logger.error("Fast2SMS WhatsApp transport error (%s)", type(exc).__name__)
        raise SmsError("WhatsApp transport error")

    data = None
    try:
        data = response.json()
    except Exception:
        data = None

    if (
        response.status_code == 200
        and isinstance(data, dict)
        and (data.get("status") is True or data.get("return") is True)
    ):
        return str(data.get("request_id") or "sent")

    provider_msg = data.get("message") if isinstance(data, dict) else None
    if provider_msg is not None:
        logger.error("Fast2SMS WhatsApp error: %s", provider_msg)
        raise SmsError(str(provider_msg))

    logger.error("Fast2SMS WhatsApp HTTP error: %s", response.status_code)
    raise SmsError(f"WhatsApp delivery failed (HTTP {response.status_code})")


async def send_otp_sms(
    number: str,
    text: str,
    *,
    code: Optional[str] = None,
    client: Optional[httpx.AsyncClient] = None,
) -> str:
    """Send an OTP respecting OTP_SMS_PROVIDER ('demo', 'fast2sms', 'whatsapp') and SMS_ALLOWLIST."""
    norm = normalize_in(number)
    provider = get_otp_provider()
    if provider == "demo":
        return "demo"
    if not is_number_allowlisted(norm):
        return "skipped"
    if provider == "whatsapp":
        otp_code = (code or "").strip()
        if not otp_code:
            match = _OTP_DIGITS_RE.search(text or "")
            otp_code = match.group(1) if match else ""
        if not otp_code:
            raise SmsError("Missing OTP code for WhatsApp authentication template")
        return await send_whatsapp_template(
            [norm], get_wa_otp_message_id(), [otp_code], client=client
        )
    return await send_sms([norm], text, client=client)


async def send_alert_sms(
    numbers: Union[List[str], str],
    text: str,
    *,
    variables: Optional[Sequence[str]] = None,
    client: Optional[httpx.AsyncClient] = None,
) -> str:
    """Send an alert respecting ALERT_SMS_PROVIDER ('demo', 'fast2sms', 'whatsapp') and SMS_ALLOWLIST."""
    norm_list = _normalize_many(numbers)
    provider = get_alert_provider()
    if provider == "demo":
        return "demo"
    allowlist = get_sms_allowlist()
    if allowlist:
        norm_list = [n for n in norm_list if n in allowlist]
        if not norm_list:
            return "skipped"
    if provider == "whatsapp":
        vars_seq = variables if variables is not None else [text]
        return await send_whatsapp_template(
            norm_list, get_wa_alert_message_id(), vars_seq, client=client
        )
    return await send_sms(norm_list, text, client=client)
