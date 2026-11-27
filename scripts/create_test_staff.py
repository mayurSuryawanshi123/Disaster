"""
DisasterOps safe, repeatable TEST staff account provisioning CLI.

Reads staff definitions from `scripts/test_staff.local.json` (gitignored, user-supplied)
using the format in `scripts/test_staff.example.json` (committed, placeholders only).

Guarantees:
- Verifies schema prerequisites (`officer` in `user_role`, `staff_scopes`, `role_permissions`,
  `audit_logs`, etc.) BEFORE making any changes; never alters schema or RLS.
- Never invents real credentials or writes `test_staff.local.json`.
- Masks phone numbers in summaries and audit details, and never stores passwords in logs.
- Idempotent: re-running compares Auth metadata, `profiles`, and `staff_scopes`, and only
  applies actual diffs without overwriting existing user passwords.

Supported per-entry fields in JSON array (or {"staff": [...]}):
  Required:
    - email: str
    - full_name: str
    - phone: str (Indian mobile, normalized to +91XXXXXXXXXX)
    - role: officer | shelter_manager | rescue_manager | volunteer | authority
            (or admin only with --allow-admin)
  Optional:
    - home_taluka: str (taluka name or "District:Taluka")
    - preferred_language: "mr" (default) | "en"
    - is_active: bool (default true)
    - password: str (min 8 chars; used on create or with --reset-passwords)
    - scope_districts: list[str]  (district names)
    - scope_talukas: list[str]    (taluka names or "District:Taluka")
    - scope_shelters: list[str]   (shelter names or UUIDs)
    - scope_teams: list[str]      (rescue team names or UUIDs)

Usage:
  python scripts/create_test_staff.py --dry-run
  python scripts/create_test_staff.py
  python scripts/create_test_staff.py --file scripts/test_staff.local.json --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_LOCAL_FILE = ROOT / "scripts" / "test_staff.local.json"
DEFAULT_EXAMPLE_FILE = ROOT / "scripts" / "test_staff.example.json"

STANDARD_STAFF_ROLES = {
    "officer",
    "shelter_manager",
    "rescue_manager",
    "volunteer",
    "authority",
}

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)
_PLACEHOLDER_MARKERS = ("...", "<taluka name>", "change_me", "replace_me", "+91xxxxxxxxxx")


class ProvisionError(RuntimeError):
    """Actionable configuration, schema, or validation failure."""


def mask_phone(phone: Optional[str]) -> str:
    raw = (phone or "").strip()
    if not raw:
        return "—"
    digits = re.sub(r"\D", "", raw)
    if len(digits) < 4:
        return "***"
    if raw.startswith("+91") or (len(digits) == 12 and digits.startswith("91")):
        return f"+91XXXXXX{digits[-4:]}"
    return f"{'*' * max(3, len(digits) - 4)}{digits[-4:]}"


def normalize_indian_phone(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        raise ProvisionError("Phone number is required.")
    if any(m in val.lower() for m in ("xxxxxxxx", "...", "<", ">")):
        raise ProvisionError(
            f"Placeholder phone '{val}' found. Replace with a real +91XXXXXXXXXX test number."
        )
    if re.fullmatch(r"\+91[6-9]\d{9}", val):
        return val
    digits = re.sub(r"\D", "", val)
    if re.fullmatch(r"91[6-9]\d{9}", digits):
        return f"+{digits}"
    if re.fullmatch(r"[6-9]\d{9}", digits):
        return f"+91{digits}"
    raise ProvisionError(
        f"Invalid Indian mobile phone '{val}'. Expected +91 followed by 10 digits starting with 6-9."
    )


def generate_temp_password() -> str:
    # 16+ chars with upper, lower, digit, and symbol for Supabase password rules.
    return f"Do!{secrets.token_urlsafe(12)}9a"


def verify_schema_prerequisites(sb: Any) -> None:
    """Stop cleanly if RBAC roles or scope/audit tables are missing in Supabase."""
    required_tables = [
        ("profiles", "supabase/migrations/001_auth.sql"),
        ("districts", "supabase/migrations/002_core.sql"),
        ("talukas", "supabase/migrations/002_core.sql"),
        ("audit_logs", "supabase/migrations/002_core.sql"),
        ("shelters", "supabase/migrations/007_resources.sql"),
        ("rescue_teams", "supabase/migrations/007_resources.sql"),
        ("role_permissions", "supabase/migrations/010_roles_permissions.sql"),
        ("staff_scopes", "supabase/migrations/010_roles_permissions.sql"),
    ]
    missing: List[str] = []
    for table, migration in required_tables:
        try:
            sb.table(table).select("id", count="exact").limit(1).execute()
        except Exception as exc:
            # role_permissions PK has no `id` column; probe `role` instead
            if table == "role_permissions":
                try:
                    sb.table("role_permissions").select("role").limit(1).execute()
                    continue
                except Exception as exc2:
                    exc = exc2
            missing.append(f"table `{table}` (migration `{migration}`): {exc}")

    for role_val in ("officer", "shelter_manager", "rescue_manager"):
        try:
            sb.table("profiles").select("id").eq("role", role_val).limit(1).execute()
        except Exception as exc:
            missing.append(
                f"enum value `user_role.{role_val}` (migration `supabase/migrations/010a_role_enum.sql`): {exc}"
            )

    if missing:
        details = "\n  - ".join(missing)
        raise ProvisionError(
            "Required RBAC schema objects are missing in Supabase; stopping without modifying schema or data:\n"
            f"  - {details}\n"
            "Run the missing migrations in order in Supabase SQL Editor and retry."
        )


def _load_reference_catalogs(sb: Any) -> Dict[str, Any]:
    districts = sb.table("districts").select("id, name").execute().data or []
    talukas = sb.table("talukas").select("id, name, district_id").execute().data or []
    shelters = sb.table("shelters").select("id, name, taluka_id").execute().data or []
    teams = sb.table("rescue_teams").select("id, name, taluka_id").execute().data or []

    district_by_id = {d["id"]: d for d in districts}
    talukas_by_name: Dict[str, List[Dict[str, Any]]] = {}
    for t in talukas:
        talukas_by_name.setdefault(t["name"].strip().lower(), []).append(t)

    shelters_by_name: Dict[str, List[Dict[str, Any]]] = {}
    for s in shelters:
        shelters_by_name.setdefault(s["name"].strip().lower(), []).append(s)

    teams_by_name: Dict[str, List[Dict[str, Any]]] = {}
    for rt in teams:
        teams_by_name.setdefault(rt["name"].strip().lower(), []).append(rt)

    return {
        "districts": districts,
        "district_by_id": district_by_id,
        "district_by_name": {d["name"].strip().lower(): d for d in districts},
        "talukas": talukas,
        "taluka_by_id": {t["id"]: t for t in talukas},
        "talukas_by_name": talukas_by_name,
        "shelters": shelters,
        "shelter_by_id": {s["id"]: s for s in shelters},
        "shelters_by_name": shelters_by_name,
        "teams": teams,
        "team_by_id": {rt["id"]: rt for rt in teams},
        "teams_by_name": teams_by_name,
    }


def _resolve_named_entity(
    value: str,
    kind: str,
    by_id: Dict[str, Dict[str, Any]],
    by_name: Dict[str, List[Dict[str, Any]]],
    district_by_id: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    raw = (value or "").strip()
    if not raw or any(m in raw.lower() for m in _PLACEHOLDER_MARKERS):
        raise ProvisionError(f"Invalid or placeholder {kind} reference: '{value}'.")

    if _UUID_RE.fullmatch(raw):
        found = by_id.get(raw)
        if not found:
            raise ProvisionError(f"{kind.capitalize()} UUID '{raw}' not found in database.")
        return found

    # Support "District:Taluka" disambiguation if needed
    if kind == "taluka" and ":" in raw and district_by_id is not None:
        dist_part, name_part = [p.strip().lower() for p in raw.split(":", 1)]
        candidates = [
            t
            for t in by_name.get(name_part, [])
            if (district_by_id.get(t.get("district_id") or "", {}).get("name") or "").strip().lower()
            == dist_part
        ]
        if len(candidates) == 1:
            return candidates[0]
        raise ProvisionError(f"Taluka '{raw}' not found.")

    matches = by_name.get(raw.lower(), [])
    if not matches:
        sample = sorted({item["name"] for item in by_id.values()})[:8]
        raise ProvisionError(
            f"{kind.capitalize()} '{raw}' not found. Sample valid names: {sample}"
        )
    if len(matches) > 1:
        raise ProvisionError(
            f"Ambiguous {kind} '{raw}' ({len(matches)} matches). Use UUID or 'District:Taluka'."
        )
    return matches[0]


def _as_str_list(entry: Dict[str, Any], field: str) -> List[str]:
    val = entry.get(field)
    if val is None:
        return []
    if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
        raise ProvisionError(f"Field '{field}' must be a list of strings.")
    return [x.strip() for x in val if x.strip()]


def parse_and_validate_entries(
    raw_data: Any,
    catalogs: Dict[str, Any],
    *,
    allow_admin: bool = False,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    if isinstance(raw_data, dict):
        if "staff" in raw_data:
            raw_list = raw_data["staff"]
        elif "accounts" in raw_data:
            raw_list = raw_data["accounts"]
        else:
            raise ProvisionError("JSON object must contain a 'staff' array.")
    elif isinstance(raw_data, list):
        raw_list = raw_data
    else:
        raise ProvisionError("Input JSON must be a list of staff account objects.")

    if not raw_list:
        raise ProvisionError("Input JSON contains zero staff entries.")

    allowed_roles = set(STANDARD_STAFF_ROLES)
    if allow_admin:
        allowed_roles.add("admin")

    parsed: List[Dict[str, Any]] = []
    warnings: List[str] = []
    seen_emails: Set[str] = set()
    seen_phones: Set[str] = set()

    for idx, item in enumerate(raw_list, start=1):
        if not isinstance(item, dict):
            raise ProvisionError(f"Entry #{idx} must be a JSON object.")

        email = str(item.get("email") or "").strip().lower()
        if not email or not _EMAIL_RE.fullmatch(email) or "..." in email:
            raise ProvisionError(f"Entry #{idx}: invalid email '{item.get('email')}'.")
        if email in seen_emails:
            raise ProvisionError(f"Duplicate email in input file: '{email}'.")
        seen_emails.add(email)

        full_name = str(item.get("full_name") or "").strip()
        if not full_name or "..." in full_name or "<" in full_name:
            raise ProvisionError(f"Entry #{idx} ({email}): invalid full_name.")

        try:
            phone = normalize_indian_phone(str(item.get("phone") or ""))
        except ProvisionError as exc:
            raise ProvisionError(f"Entry #{idx} ({email}): {exc}") from exc
        if phone in seen_phones:
            raise ProvisionError(f"Duplicate phone number in input file for '{email}'.")
        seen_phones.add(phone)

        role = str(item.get("role") or "").strip()
        if role not in allowed_roles:
            raise ProvisionError(
                f"Entry #{idx} ({email}): role '{role}' is not allowed. "
                f"Allowed roles: {sorted(allowed_roles)}"
            )

        lang = str(item.get("preferred_language") or "mr").strip().lower()
        if lang not in ("mr", "en"):
            raise ProvisionError(
                f"Entry #{idx} ({email}): preferred_language must be 'mr' or 'en', got '{lang}'."
            )

        is_active = item.get("is_active", True)
        if not isinstance(is_active, bool):
            raise ProvisionError(f"Entry #{idx} ({email}): is_active must be a boolean.")

        password = item.get("password")
        if password is not None:
            if not isinstance(password, str) or len(password) < 8:
                raise ProvisionError(
                    f"Entry #{idx} ({email}): optional 'password' must be at least 8 characters."
                )

        taluka_id: Optional[str] = None
        taluka_name: Optional[str] = None
        home_taluka_raw = item.get("home_taluka")
        if home_taluka_raw is not None and str(home_taluka_raw).strip():
            t = _resolve_named_entity(
                str(home_taluka_raw),
                "taluka",
                catalogs["taluka_by_id"],
                catalogs["talukas_by_name"],
                catalogs["district_by_id"],
            )
            taluka_id = t["id"]
            taluka_name = t["name"]

        scope_rows: List[Tuple[Optional[str], Optional[str], Optional[str], Optional[str]]] = []
        scope_labels: List[str] = []

        for d_name in _as_str_list(item, "scope_districts"):
            d = catalogs["district_by_name"].get(d_name.lower())
            if not d:
                valid = sorted(x["name"] for x in catalogs["districts"])
                raise ProvisionError(
                    f"Entry #{idx} ({email}): unknown district '{d_name}'. Valid: {valid}"
                )
            scope_rows.append((d["id"], None, None, None))
            scope_labels.append(f"district:{d['name']}")

        for t_name in _as_str_list(item, "scope_talukas"):
            t = _resolve_named_entity(
                t_name,
                "taluka",
                catalogs["taluka_by_id"],
                catalogs["talukas_by_name"],
                catalogs["district_by_id"],
            )
            scope_rows.append((None, t["id"], None, None))
            scope_labels.append(f"taluka:{t['name']}")

        for s_name in _as_str_list(item, "scope_shelters"):
            s = _resolve_named_entity(
                s_name,
                "shelter",
                catalogs["shelter_by_id"],
                catalogs["shelters_by_name"],
            )
            scope_rows.append((None, None, s["id"], None))
            scope_labels.append(f"shelter:{s['name']}")

        for rt_name in _as_str_list(item, "scope_teams"):
            rt = _resolve_named_entity(
                rt_name,
                "rescue_team",
                catalogs["team_by_id"],
                catalogs["teams_by_name"],
            )
            scope_rows.append((None, None, None, rt["id"]))
            scope_labels.append(f"team:{rt['name']}")

        # Deduplicate while preserving order
        seen_tuples: Set[Tuple[Optional[str], Optional[str], Optional[str], Optional[str]]] = set()
        dedup_scopes: List[Tuple[Optional[str], Optional[str], Optional[str], Optional[str]]] = []
        dedup_labels: List[str] = []
        for tup, lbl in zip(scope_rows, scope_labels):
            if tup not in seen_tuples:
                seen_tuples.add(tup)
                dedup_scopes.append(tup)
                dedup_labels.append(lbl)

        if role in ("officer", "shelter_manager", "rescue_manager") and not dedup_scopes:
            warnings.append(
                f"{email} ({role}) has no scope_* assignments; they will have empty scope until assigned."
            )
        if role == "authority" and not dedup_scopes:
            warnings.append(
                f"{email} (authority) has no scope_* assignments -> treated as division-wide authority."
            )

        parsed.append(
            {
                "email": email,
                "full_name": full_name,
                "phone": phone,
                "role": role,
                "taluka_id": taluka_id,
                "home_taluka_name": taluka_name,
                "preferred_language": lang,
                "is_active": is_active,
                "password": password,
                "desired_scopes": dedup_scopes,
                "scope_labels": dedup_labels,
            }
        )

    return parsed, warnings


def _list_all_auth_users_by_email(sb: Any) -> Dict[str, Any]:
    users_by_email: Dict[str, Any] = {}
    page = 1
    per_page = 200
    while True:
        batch = sb.auth.admin.list_users(page=page, per_page=per_page)
        if not batch:
            break
        for u in batch:
            em = (getattr(u, "email", None) or "").strip().lower()
            if em:
                users_by_email[em] = u
        if len(batch) < per_page:
            break
        page += 1
    return users_by_email


def _scope_tuple(row: Dict[str, Any]) -> Tuple[Optional[str], Optional[str], Optional[str], Optional[str]]:
    return (
        row.get("district_id") or None,
        row.get("taluka_id") or None,
        row.get("shelter_id") or None,
        row.get("team_id") or None,
    )


def _scope_dict(
    user_id: str,
    tup: Tuple[Optional[str], Optional[str], Optional[str], Optional[str]],
    actor_id: Optional[str],
) -> Dict[str, Any]:
    return {
        "user_id": user_id,
        "district_id": tup[0],
        "taluka_id": tup[1],
        "shelter_id": tup[2],
        "team_id": tup[3],
        "created_by": actor_id,
    }


def provision_staff(
    sb: Any,
    entries: Sequence[Dict[str, Any]],
    *,
    dry_run: bool = False,
    reset_passwords: bool = False,
    actor_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    existing_users = _list_all_auth_users_by_email(sb)
    existing_profiles = {
        p["id"]: p
        for p in (
            sb.table("profiles")
            .select("id, full_name, phone, role, taluka_id, preferred_language, is_active, suspended_reason")
            .execute()
            .data
            or []
        )
    }
    all_scopes = (
        sb.table("staff_scopes")
        .select("id, user_id, district_id, taluka_id, shelter_id, team_id")
        .execute()
        .data
        or []
    )
    scopes_by_user: Dict[str, List[Dict[str, Any]]] = {}
    for s in all_scopes:
        scopes_by_user.setdefault(s["user_id"], []).append(s)

    phone_owner = {
        p["phone"]: p["id"]
        for p in existing_profiles.values()
        if p.get("phone")
    }
    for item in entries:
        auth_u = existing_users.get(item["email"])
        target_uid = str(auth_u.id) if auth_u else None
        owner_id = phone_owner.get(item["phone"])
        if owner_id and owner_id != target_uid:
            raise ProvisionError(
                f"Phone {mask_phone(item['phone'])} for {item['email']} is already assigned to another profile ({owner_id})."
            )

    now_iso = datetime.now(timezone.utc).isoformat()
    results: List[Dict[str, Any]] = []

    for item in entries:
        email = item["email"]
        existing_auth = existing_users.get(email)
        uid = str(existing_auth.id) if existing_auth else None
        existing_prof = existing_profiles.get(uid) if uid else None
        cur_scope_rows = scopes_by_user.get(uid, []) if uid else []
        cur_scope_set = {_scope_tuple(r) for r in cur_scope_rows}
        desired_scope_set = set(item["desired_scopes"])

        to_add = [t for t in item["desired_scopes"] if t not in cur_scope_set]
        to_remove_ids = [r["id"] for r in cur_scope_rows if _scope_tuple(r) not in desired_scope_set]

        desired_meta = {
            "full_name": item["full_name"],
            "phone": item["phone"],
            "preferred_language": item["preferred_language"],
            **({"taluka_id": item["taluka_id"]} if item["taluka_id"] else {}),
        }

        profile_changes: Dict[str, Tuple[Any, Any]] = {}
        if existing_prof:
            checks = {
                "full_name": item["full_name"],
                "phone": item["phone"],
                "role": item["role"],
                "taluka_id": item["taluka_id"],
                "preferred_language": item["preferred_language"],
                "is_active": item["is_active"],
            }
            for k, new_val in checks.items():
                if existing_prof.get(k) != new_val:
                    profile_changes[k] = (existing_prof.get(k), new_val)

        if existing_auth is None:
            action = "CREATE"
        elif profile_changes or to_add or to_remove_ids or reset_passwords:
            action = "SYNC"
        else:
            action = "UNCHANGED"

        issued_password: Optional[str] = None
        if action in ("CREATE", "SYNC") and not dry_run:
            if existing_auth is None:
                pwd = item["password"] or generate_temp_password()
                created = sb.auth.admin.create_user(
                    {
                        "email": email,
                        "password": pwd,
                        "email_confirm": True,
                        "user_metadata": desired_meta,
                    }
                )
                uid = str(created.user.id)
                issued_password = pwd
            else:
                cur_meta = getattr(existing_auth, "user_metadata", None) or {}
                meta_differs = any(cur_meta.get(k) != v for k, v in desired_meta.items())
                if meta_differs or reset_passwords:
                    update_payload: Dict[str, Any] = {
                        "email_confirm": True,
                        "user_metadata": {**cur_meta, **desired_meta},
                    }
                    if reset_passwords:
                        pwd = item["password"] or generate_temp_password()
                        update_payload["password"] = pwd
                        issued_password = pwd
                    sb.auth.admin.update_user_by_id(uid, update_payload)

            if existing_prof is None or profile_changes:
                prof_payload: Dict[str, Any] = {
                    "id": uid,
                    "full_name": item["full_name"],
                    "phone": item["phone"],
                    "role": item["role"],
                    "taluka_id": item["taluka_id"],
                    "preferred_language": item["preferred_language"],
                    "is_active": item["is_active"],
                }
                if existing_prof is None or "role" in profile_changes:
                    prof_payload["role_changed_at"] = now_iso
                    prof_payload["role_changed_by"] = actor_id
                if item["is_active"] and existing_prof and existing_prof.get("suspended_reason"):
                    prof_payload["suspended_reason"] = None
                sb.table("profiles").upsert(prof_payload).execute()

            if to_remove_ids:
                for rid in to_remove_ids:
                    sb.table("staff_scopes").delete().eq("id", rid).execute()
            if to_add:
                sb.table("staff_scopes").insert(
                    [_scope_dict(uid, tup, actor_id) for tup in to_add]
                ).execute()

            # Write audit log only on real changes
            if existing_auth is None:
                sb.table("audit_logs").insert(
                    {
                        "user_id": actor_id,
                        "action": "user.provisioned",
                        "entity": "profile",
                        "entity_id": uid,
                        "details": {
                            "role": item["role"],
                            "home_taluka": item["home_taluka_name"],
                            "scopes": item["scope_labels"],
                            "masked_phone": mask_phone(item["phone"]),
                            "source": "scripts/create_test_staff.py",
                        },
                    }
                ).execute()
            else:
                if "role" in profile_changes:
                    sb.table("audit_logs").insert(
                        {
                            "user_id": actor_id,
                            "action": "user.role_changed",
                            "entity": "profile",
                            "entity_id": uid,
                            "details": {
                                "before": {"role": profile_changes["role"][0]},
                                "after": {"role": profile_changes["role"][1]},
                                "reason": "Synced via scripts/create_test_staff.py",
                                "source": "scripts/create_test_staff.py",
                            },
                        }
                    ).execute()
                non_role_changes = {k: v for k, v in profile_changes.items() if k != "role"}
                if non_role_changes:
                    sb.table("audit_logs").insert(
                        {
                            "user_id": actor_id,
                            "action": "user.profile_synced",
                            "entity": "profile",
                            "entity_id": uid,
                            "details": {
                                "fields": sorted(non_role_changes.keys()),
                                "source": "scripts/create_test_staff.py",
                            },
                        }
                    ).execute()
                if to_add or to_remove_ids:
                    sb.table("audit_logs").insert(
                        {
                            "user_id": actor_id,
                            "action": "user.scopes_updated",
                            "entity": "profile",
                            "entity_id": uid,
                            "details": {
                                "after": {"scopes": item["scope_labels"]},
                                "added_count": len(to_add),
                                "removed_count": len(to_remove_ids),
                                "reason": "Synced via scripts/create_test_staff.py",
                                "source": "scripts/create_test_staff.py",
                            },
                        }
                    ).execute()

        results.append(
            {
                "action": action,
                "email": email,
                "user_id": uid or "(pending)",
                "role": item["role"],
                "masked_phone": mask_phone(item["phone"]),
                "home_taluka": item["home_taluka_name"] or "—",
                "scopes": item["scope_labels"] or ["(none)"],
                "profile_changes": list(profile_changes.keys()),
                "scopes_added": len(to_add),
                "scopes_removed": len(to_remove_ids),
                "issued_password": issued_password,
            }
        )

    return results


def _build_supabase_client() -> Any:
    try:
        from dotenv import load_dotenv
        from supabase import create_client
    except ImportError as exc:
        raise ProvisionError(
            "Missing Python dependencies (`python-dotenv`, `supabase`). "
            "Install `api/requirements.txt` first."
        ) from exc

    load_dotenv(ROOT / "api" / ".env")
    load_dotenv()

    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise ProvisionError(
            "SUPABASE_URL and SUPABASE_SERVICE_KEY (or SUPABASE_SERVICE_ROLE_KEY) must be set in `api/.env` or environment."
        )
    return create_client(url, key)


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Safely create or sync DisasterOps TEST staff accounts from a local JSON file."
    )
    parser.add_argument(
        "--file",
        type=Path,
        default=DEFAULT_LOCAL_FILE,
        help=f"Path to staff JSON file (default: {DEFAULT_LOCAL_FILE.relative_to(ROOT)})",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate schema, inputs, and planned changes without writing to Supabase.",
    )
    parser.add_argument(
        "--reset-passwords",
        action="store_true",
        help="Also generate/apply a fresh password for existing users.",
    )
    parser.add_argument(
        "--allow-admin",
        action="store_true",
        help="Allow provisioning users with role='admin' (blocked by default).",
    )
    parser.add_argument(
        "--actor-email",
        type=str,
        default=None,
        help="Optional existing admin email to record in audit_logs.user_id and staff_scopes.created_by.",
    )
    args = parser.parse_args(argv)

    input_path: Path = args.file if args.file.is_absolute() else (ROOT / args.file)
    if not input_path.exists():
        print(
            f"[ERROR] Input file not found: {input_path}\n"
            f"Copy {DEFAULT_EXAMPLE_FILE.relative_to(ROOT)} to "
            f"{DEFAULT_LOCAL_FILE.relative_to(ROOT)} (gitignored) and fill in real test details.",
            file=sys.stderr,
        )
        return 1

    try:
        raw_data = json.loads(input_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"[ERROR] Invalid JSON in {input_path}: {exc}", file=sys.stderr)
        return 1

    try:
        sb = _build_supabase_client()
        verify_schema_prerequisites(sb)
        catalogs = _load_reference_catalogs(sb)
        entries, warnings = parse_and_validate_entries(
            raw_data, catalogs, allow_admin=args.allow_admin
        )

        actor_id: Optional[str] = None
        if args.actor_email:
            users_map = _list_all_auth_users_by_email(sb)
            actor_user = users_map.get(args.actor_email.strip().lower())
            if not actor_user:
                raise ProvisionError(f"Actor email '{args.actor_email}' not found in Supabase Auth.")
            actor_id = str(actor_user.id)

        for w in warnings:
            print(f"[WARN] {w}")

        mode_label = "DRY-RUN (no writes)" if args.dry_run else "APPLY"
        print(f"\n=== DisasterOps Test Staff Provisioning [{mode_label}] ===")
        results = provision_staff(
            sb,
            entries,
            dry_run=args.dry_run,
            reset_passwords=args.reset_passwords,
            actor_id=actor_id,
        )
        for r in results:
            scope_str = ", ".join(r["scopes"])
            print(
                f"[{r['action']:<9}] {r['email']} | role={r['role']} | phone={r['masked_phone']} "
                f"| home={r['home_taluka']} | scopes=[{scope_str}] | id={r['user_id']}"
            )
            if r["profile_changes"]:
                print(f"            profile fields updated: {r['profile_changes']}")
            if r["scopes_added"] or r["scopes_removed"]:
                print(
                    f"            scopes delta: +{r['scopes_added']} / -{r['scopes_removed']}"
                )
            if r["issued_password"]:
                print(f"            temporary password (shown once): {r['issued_password']}")

        return 0
    except ProvisionError as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
