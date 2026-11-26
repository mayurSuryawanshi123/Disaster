"""
Central Alert Translation & SMS Formatting Module (Single Source of Truth).
Matching frontend module: web/lib/i18n-alerts.ts.
No runtime machine translation and no free-text translation.
"""

import re
from datetime import datetime, timezone
from typing import Dict, List, Optional, Sequence
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
MARATHI_SMS_MAX_UNITS = 70
ENGLISH_SMS_MAX_CHARS = 160

HAZARD_LABELS: Dict[str, Dict[str, str]] = {
    "mr": {
        "flood": "पूर",
        "landslide": "भूस्खलन",
        "fire": "आग",
        "earthquake": "भूकंप",
        "cyclone": "चक्रीवादळ",
        "heavy_rain": "अतिवृष्टी",
        "other": "आपत्ती",
    },
    "en": {
        "flood": "Flood",
        "landslide": "Landslide",
        "fire": "Fire",
        "earthquake": "Earthquake",
        "cyclone": "Cyclone",
        "heavy_rain": "Heavy Rain",
        "other": "Other Hazard",
    },
}

LEVEL_LABELS: Dict[str, Dict[str, str]] = {
    "mr": {
        "low": "कमी",
        "moderate": "मध्यम",
        "high": "उच्च",
        "critical": "अतिगंभीर",
    },
    "en": {
        "low": "Low",
        "moderate": "Moderate",
        "high": "High",
        "critical": "Critical",
    },
}

UI_PHRASES: Dict[str, Dict[str, str]] = {
    "mr": {
        "alert_suffix": "इशारा",
        "risk_suffix": "धोका",
        "move_to_safety": "सुरक्षित ठिकाणी जा. DisasterOps ॲप पहा.",
        "open_app": "ॲप पहा.",
        "etc": "इ.",
        "valid_until": "वैधता",
        "notifications_title": "सूचना",
        "unread": "न वाचलेल्या",
        "read": "वाचलेल्या",
        "mark_read": "वाचले म्हणून चिन्हांकित करा",
        "mark_all_read": "सर्व वाचले म्हणून चिन्हांकित करा",
        "no_notifications": "अद्याप कोणत्याही सूचना नाहीत.",
        "note_label": "टीप",
    },
    "en": {
        "alert_suffix": "Alert",
        "risk_suffix": "risk",
        "move_to_safety": "Move to safety. Open the DisasterOps app.",
        "open_app": "Open the app.",
        "etc": "etc.",
        "valid_until": "Valid until",
        "notifications_title": "Notifications",
        "unread": "Unread",
        "read": "Read",
        "mark_read": "Mark as read",
        "mark_all_read": "Mark all read",
        "no_notifications": "No notifications yet.",
        "note_label": "Note",
    },
}


def sms_units(text: str) -> int:
    """Count exact UTF-16 code units in text (1 Unicode SMS segment <= 70 units)."""
    if not text:
        return 0
    return len(text.encode("utf-16-le")) // 2


def has_non_gsm(text: str) -> bool:
    """Return True if text contains characters outside basic ASCII/GSM printable range."""
    if not text:
        return False
    return any(ord(ch) > 0x7E or ord(ch) < 0x20 for ch in text)


def to_plain_gsm(text: str) -> str:
    """Sanitize English text to plain ASCII/GSM-7 printable characters."""
    replacements = {
        "\u2014": "-",
        "\u2013": "-",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2026": "...",
    }
    out = text or ""
    for src, dst in replacements.items():
        out = out.replace(src, dst)
    out = re.sub(r"[^\x20-\x7E]", " ", out)
    out = re.sub(r"\s+", " ", out).strip()
    return out


def _normalize_lang(lang: Optional[str]) -> str:
    return "en" if str(lang or "").strip().lower() == "en" else "mr"


def _clean_hazards(hazards: Sequence[str]) -> List[str]:
    seen: List[str] = []
    for h in hazards:
        key = str(h or "").strip().lower()
        if key and key not in seen:
            seen.append(key)
    return seen or ["other"]


def format_hazard_phrase(hazards: Sequence[str], lang: str = "mr") -> str:
    """
    Format 1 or more hazards in the target language.
    When more than 2 hazards apply, list at most 2 and append 'इ.' (mr) / 'etc.' (en).
    """
    norm_lang = _normalize_lang(lang)
    mapping = HAZARD_LABELS[norm_lang]
    ordered = _clean_hazards(hazards)
    labels = [
        mapping.get(h, h.replace("_", " ") if norm_lang == "en" else mapping["other"])
        for h in ordered
    ]
    if norm_lang == "en":
        labels = [lbl.lower() for lbl in labels]
    if len(labels) <= 2:
        return ", ".join(labels)
    etc = UI_PHRASES[norm_lang]["etc"]
    return f"{labels[0]}, {labels[1]} {etc}"


def format_marathi_sms(
    level: str,
    hazards: Sequence[str],
    taluka_name_mr: str,
) -> str:
    """
    Build a Marathi Unicode SMS strictly <= 70 UTF-16 code units (1 SMS segment).
    Tries mr_full -> mr_short -> mr_min -> level-dropped -> single-hazard/trimmed fallback.
    """
    level_key = str(level or "critical").strip().lower()
    level_mr = LEVEL_LABELS["mr"].get(level_key, LEVEL_LABELS["mr"]["critical"])
    ordered = _clean_hazards(hazards)
    taluka = re.sub(r"\s+", " ", (taluka_name_mr or "").strip()) or "पुणे"

    hazard_candidates = [format_hazard_phrase(ordered, "mr")]
    if len(ordered) > 1:
        hazard_candidates.append(f"{HAZARD_LABELS['mr'].get(ordered[0], 'आपत्ती')} इ.")
    hazard_candidates.append(HAZARD_LABELS["mr"].get(ordered[0], "आपत्ती"))

    for haz_text in hazard_candidates:
        templates = [
            f"{level_mr} {haz_text} धोका: {taluka}. सुरक्षित ठिकाणी जा. DisasterOps ॲप पहा.",
            f"{level_mr} {haz_text} धोका: {taluka}. ॲप पहा.",
            f"{level_mr} {haz_text}: {taluka}. ॲप पहा.",
            f"{haz_text}: {taluka}. ॲप पहा.",
            f"{haz_text}: {taluka}.",
        ]
        for msg in templates:
            if sms_units(msg) <= MARATHI_SMS_MAX_UNITS:
                return msg

    # Last-resort guard if an unusually long taluka name still exceeds 70 UTF-16 units
    haz_short = HAZARD_LABELS["mr"].get(ordered[0], "आपत्ती")
    prefix = f"{haz_short}: "
    suffix = ". ॲप पहा."
    avail = MARATHI_SMS_MAX_UNITS - sms_units(prefix) - sms_units(suffix)
    if avail >= 4:
        return f"{prefix}{taluka[:avail]}{suffix}"
    return f"{prefix}{taluka}"[:MARATHI_SMS_MAX_UNITS]


def format_english_sms(
    level: str,
    hazards: Sequence[str],
    taluka_name_en: str,
    valid_until_dt: Optional[datetime] = None,
) -> str:
    """
    Build an English GSM SMS strictly <= 160 characters:
    'DisasterOps {LEVEL} {hazard} risk in {taluka} till {dd Mon HH:MM}. Move to safety. Open the app.'
    """
    level_upper = to_plain_gsm(str(level or "critical").upper()) or "CRITICAL"
    ordered = _clean_hazards(hazards)
    dt = valid_until_dt or datetime.now(timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    till_str = dt.astimezone(IST).strftime("%d %b %H:%M")
    taluka = to_plain_gsm(taluka_name_en or "Pune Division")

    hazard_candidates = [format_hazard_phrase(ordered, "en")]
    if len(ordered) > 1:
        first_en = HAZARD_LABELS["en"].get(ordered[0], ordered[0].replace("_", " ")).lower()
        hazard_candidates.append(f"{first_en} etc.")
        hazard_candidates.append(first_en)

    for haz_text in hazard_candidates:
        msg = to_plain_gsm(
            f"DisasterOps {level_upper} {haz_text} risk in {taluka} till {till_str}. "
            "Move to safety. Open the app."
        )
        if len(msg) <= ENGLISH_SMS_MAX_CHARS:
            return msg

    short_msg = to_plain_gsm(
        f"DisasterOps {level_upper} {hazard_candidates[-1]} risk in {taluka}. "
        "Move to safety. Open the app."
    )
    return short_msg[:ENGLISH_SMS_MAX_CHARS]


def format_alert_sms_for_user(
    lang: Optional[str],
    level: str,
    hazards: Sequence[str],
    taluka_en: str,
    taluka_mr: Optional[str],
    valid_until_dt: Optional[datetime] = None,
) -> str:
    """Format an alert SMS in the user's preferred language ('mr' default, or 'en')."""
    if _normalize_lang(lang) == "en":
        return format_english_sms(level, hazards, taluka_en, valid_until_dt)
    effective_mr = (taluka_mr or "").strip() or taluka_en or "पुणे"
    return format_marathi_sms(level, hazards, effective_mr)


def format_in_app_title(
    lang: Optional[str],
    level: str,
    hazards: Sequence[str],
    taluka_name: str,
) -> str:
    """Format an in-app notification title in the specified language."""
    norm_lang = _normalize_lang(lang)
    lvl = LEVEL_LABELS[norm_lang].get(str(level).lower(), str(level))
    haz = format_hazard_phrase(hazards, norm_lang)
    suffix = UI_PHRASES[norm_lang]["alert_suffix"]
    if norm_lang == "mr":
        return f"{lvl} {haz} {suffix} — {taluka_name}"
    return f"{lvl.upper()} {haz} {suffix} - {taluka_name}"
