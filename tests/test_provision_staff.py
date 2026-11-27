"""Tests for scripts/create_test_staff.py and scripts/test_staff.example.json."""

import json
import re
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, List

import pytest

from scripts.create_test_staff import (
    DEFAULT_EXAMPLE_FILE,
    ROOT,
    ProvisionError,
    mask_phone,
    normalize_indian_phone,
    parse_and_validate_entries,
    provision_staff,
    verify_schema_prerequisites,
)


class _Resp:
    def __init__(self, data: Any = None, count: int = 0):
        self.data = data
        self.count = count


class _FakeTableQuery:
    def __init__(self, tables: Dict[str, List[Dict[str, Any]]], name: str, valid_roles: set[str], missing_tables: set[str]):
        self._tables = tables
        self._name = name
        self._valid_roles = valid_roles
        self._missing = missing_tables
        self._op = "select"
        self._filters: List[tuple[str, Any]] = []
        self._payload: Any = None

    def select(self, *_args: Any, **_kwargs: Any) -> "_FakeTableQuery":
        self._op = "select"
        return self

    def insert(self, payload: Any) -> "_FakeTableQuery":
        self._op = "insert"
        self._payload = payload
        return self

    def upsert(self, payload: Any) -> "_FakeTableQuery":
        self._op = "upsert"
        self._payload = payload
        return self

    def delete(self) -> "_FakeTableQuery":
        self._op = "delete"
        return self

    def eq(self, col: str, val: Any) -> "_FakeTableQuery":
        self._filters.append((col, val))
        return self

    def limit(self, _n: int) -> "_FakeTableQuery":
        return self

    def execute(self) -> _Resp:
        if self._name in self._missing:
            raise RuntimeError(f"relation public.{self._name} does not exist")
        if self._name == "profiles":
            for col, val in self._filters:
                if col == "role" and val not in self._valid_roles:
                    raise RuntimeError(f'invalid input value for enum user_role: "{val}"')

        rows = self._tables.setdefault(self._name, [])
        if self._op == "select":
            matched = [
                r for r in rows if all(r.get(k) == v for k, v in self._filters)
            ]
            return _Resp(data=list(matched), count=len(matched))

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted = []
            for idx, it in enumerate(items):
                row = dict(it)
                row.setdefault("id", f"{self._name}-{len(rows) + idx + 1}")
                rows.append(row)
                inserted.append(row)
            return _Resp(data=inserted, count=len(inserted))

        if self._op == "upsert":
            row = dict(self._payload)
            existing_idx = next(
                (i for i, r in enumerate(rows) if r.get("id") == row.get("id")),
                None,
            )
            if existing_idx is not None:
                rows[existing_idx] = {**rows[existing_idx], **row}
            else:
                rows.append(row)
            return _Resp(data=[row], count=1)

        if self._op == "delete":
            remaining = []
            deleted = []
            for r in rows:
                if all(r.get(k) == v for k, v in self._filters):
                    deleted.append(r)
                else:
                    remaining.append(r)
            self._tables[self._name] = remaining
            return _Resp(data=deleted, count=len(deleted))

        raise AssertionError(f"Unsupported op {self._op}")


class _FakeAuthAdmin:
    def __init__(self, tables: Dict[str, List[Dict[str, Any]]]):
        self._tables = tables
        self.users: List[Any] = []
        self.create_calls: List[Dict[str, Any]] = []
        self.update_calls: List[tuple[str, Dict[str, Any]]] = []

    def list_users(self, page: int = 1, per_page: int = 200) -> List[Any]:
        start = (page - 1) * per_page
        return self.users[start : start + per_page]

    def create_user(self, payload: Dict[str, Any]) -> Any:
        self.create_calls.append(payload)
        uid = f"user-{len(self.users) + 1}"
        u = SimpleNamespace(
            id=uid,
            email=payload["email"],
            user_metadata=payload.get("user_metadata", {}),
        )
        self.users.append(u)
        # Mimic handle_new_user trigger creating initial citizen profile
        self._tables["profiles"].append(
            {
                "id": uid,
                "full_name": payload.get("user_metadata", {}).get("full_name"),
                "phone": payload.get("user_metadata", {}).get("phone"),
                "role": "citizen",
                "taluka_id": payload.get("user_metadata", {}).get("taluka_id"),
                "preferred_language": payload.get("user_metadata", {}).get("preferred_language", "mr"),
                "is_active": True,
                "suspended_reason": None,
            }
        )
        return SimpleNamespace(user=u)

    def update_user_by_id(self, uid: str, payload: Dict[str, Any]) -> None:
        self.update_calls.append((uid, payload))
        for u in self.users:
            if u.id == uid:
                u.user_metadata = payload.get("user_metadata", u.user_metadata)


class _FakeSupabase:
    def __init__(self, *, missing_tables: set[str] | None = None, valid_roles: set[str] | None = None):
        self.missing_tables = missing_tables or set()
        self.valid_roles = valid_roles or {
            "citizen",
            "volunteer",
            "officer",
            "shelter_manager",
            "rescue_manager",
            "authority",
            "admin",
        }
        self.tables: Dict[str, List[Dict[str, Any]]] = {
            "districts": [
                {"id": "dist-kolhapur", "name": "Kolhapur"},
                {"id": "dist-pune", "name": "Pune"},
            ],
            "talukas": [
                {"id": "tal-karvir", "name": "Karvir", "district_id": "dist-kolhapur"},
                {"id": "tal-haveli", "name": "Haveli", "district_id": "dist-pune"},
                {"id": "tal-mulshi", "name": "Mulshi", "district_id": "dist-pune"},
            ],
            "shelters": [
                {"id": "sh-1", "name": "Demo: Shivajinagar Civic Relief Camp", "taluka_id": "tal-haveli"},
            ],
            "rescue_teams": [
                {"id": "rt-1", "name": "Demo: Alpha Flood Response", "taluka_id": "tal-haveli"},
            ],
            "role_permissions": [{"role": "officer", "permission": "incidents.verify"}],
            "staff_scopes": [],
            "profiles": [],
            "audit_logs": [],
        }
        self.auth = SimpleNamespace(admin=_FakeAuthAdmin(self.tables))

    def table(self, name: str) -> _FakeTableQuery:
        return _FakeTableQuery(self.tables, name, self.valid_roles, self.missing_tables)


def _sample_catalogs(sb: _FakeSupabase) -> Dict[str, Any]:
    from scripts.create_test_staff import _load_reference_catalogs

    return _load_reference_catalogs(sb)


def test_example_file_and_gitignore_rules() -> None:
    gitignore = (ROOT / ".gitignore").read_text(encoding="utf-8")
    assert "scripts/test_staff.local.json" in gitignore

    data = json.loads(DEFAULT_EXAMPLE_FILE.read_text(encoding="utf-8"))
    assert isinstance(data, list) and len(data) == 2
    assert data[0]["role"] == "officer" and data[0]["scope_districts"] == ["Kolhapur"]
    assert data[1]["role"] == "officer" and data[1]["scope_districts"] == ["Pune"]
    for row in data:
        # Must remain placeholder phone numbers in committed example
        assert row["phone"] == "+91XXXXXXXXXX"
        assert not re.fullmatch(r"\+91[6-9]\d{9}", row["phone"])


def test_schema_guard_stops_when_migrations_missing() -> None:
    sb_missing_scope = _FakeSupabase(missing_tables={"staff_scopes"})
    with pytest.raises(ProvisionError, match="010_roles_permissions.sql"):
        verify_schema_prerequisites(sb_missing_scope)

    sb_missing_enum = _FakeSupabase(valid_roles={"citizen", "volunteer", "authority", "admin"})
    with pytest.raises(ProvisionError, match="010a_role_enum.sql"):
        verify_schema_prerequisites(sb_missing_enum)


def test_validation_rejects_placeholders_and_admin_by_default() -> None:
    sb = _FakeSupabase()
    catalogs = _sample_catalogs(sb)

    example_raw = json.loads(DEFAULT_EXAMPLE_FILE.read_text(encoding="utf-8"))
    with pytest.raises(ProvisionError, match="Placeholder phone"):
        parse_and_validate_entries(example_raw, catalogs)

    with pytest.raises(ProvisionError, match="not allowed"):
        parse_and_validate_entries(
            [
                {
                    "email": "boss@example.com",
                    "full_name": "Boss",
                    "phone": "+919876543210",
                    "role": "admin",
                }
            ],
            catalogs,
            allow_admin=False,
        )

    assert normalize_indian_phone("9876543210") == "+919876543210"
    assert mask_phone("+919876543210") == "+91XXXXXX3210"


def test_all_staff_roles_and_idempotent_provisioning() -> None:
    sb = _FakeSupabase()
    catalogs = _sample_catalogs(sb)

    payload = [
        {
            "email": "off.kop@example.com",
            "full_name": "Officer Kolhapur",
            "phone": "+919811111111",
            "role": "officer",
            "home_taluka": "Karvir",
            "scope_districts": ["Kolhapur"],
        },
        {
            "email": "sh.mgr@example.com",
            "full_name": "Shelter Manager",
            "phone": "+919822222222",
            "role": "shelter_manager",
            "home_taluka": "Haveli",
            "scope_shelters": ["Demo: Shivajinagar Civic Relief Camp"],
        },
        {
            "email": "rt.mgr@example.com",
            "full_name": "Rescue Manager",
            "phone": "+919833333333",
            "role": "rescue_manager",
            "scope_teams": ["Demo: Alpha Flood Response"],
        },
        {
            "email": "vol@example.com",
            "full_name": "Field Volunteer",
            "phone": "+919844444444",
            "role": "volunteer",
            "scope_talukas": ["Mulshi"],
        },
        {
            "email": "auth@example.com",
            "full_name": "Division Authority",
            "phone": "+919855555555",
            "role": "authority",
        },
    ]
    entries, warnings = parse_and_validate_entries(payload, catalogs)
    assert len(entries) == 5
    assert any("division-wide authority" in w for w in warnings)

    # Dry-run writes nothing
    dry_res = provision_staff(sb, entries, dry_run=True)
    assert all(r["action"] == "CREATE" for r in dry_res)
    assert sb.tables["profiles"] == []
    assert sb.tables["staff_scopes"] == []
    assert sb.tables["audit_logs"] == []

    # 1st live run creates everything
    run1 = provision_staff(sb, entries, dry_run=False)
    assert all(r["action"] == "CREATE" and r["issued_password"] for r in run1)
    assert len(sb.tables["profiles"]) == 5
    assert len(sb.tables["staff_scopes"]) == 4  # authority has global empty scope
    assert len(sb.tables["audit_logs"]) == 5
    assert all(a["action"] == "user.provisioned" for a in sb.tables["audit_logs"])

    # 2nd live run is strictly a NO-OP without changing passwords or adding audit logs
    audit_count_after_1 = len(sb.tables["audit_logs"])
    run2 = provision_staff(sb, entries, dry_run=False)
    assert all(r["action"] == "UNCHANGED" and r["issued_password"] is None for r in run2)
    assert len(sb.tables["audit_logs"]) == audit_count_after_1
    assert sb.auth.admin.update_calls == []

    # 3rd run after updating volunteer -> officer scoped to Pune applies minimal delta
    payload[3]["role"] = "officer"
    payload[3].pop("scope_talukas")
    payload[3]["scope_districts"] = ["Pune"]
    entries3, _ = parse_and_validate_entries(payload, catalogs)
    run3 = provision_staff(sb, entries3, dry_run=False)
    vol_row = next(r for r in run3 if r["email"] == "vol@example.com")
    assert vol_row["action"] == "SYNC"
    assert vol_row["scopes_added"] == 1
    assert vol_row["scopes_removed"] == 1
    assert any(a["action"] == "user.role_changed" for a in sb.tables["audit_logs"])
    assert any(a["action"] == "user.scopes_updated" for a in sb.tables["audit_logs"])


def test_phone_conflict_blocks_orphan_auth_creation() -> None:
    sb = _FakeSupabase()
    catalogs = _sample_catalogs(sb)
    sb.tables["profiles"].append(
        {
            "id": "existing-other-user",
            "full_name": "Existing User",
            "phone": "+919899999999",
            "role": "citizen",
            "taluka_id": None,
            "preferred_language": "mr",
            "is_active": True,
        }
    )
    entries, _ = parse_and_validate_entries(
        [
            {
                "email": "new.officer@example.com",
                "full_name": "New Officer",
                "phone": "+919899999999",
                "role": "officer",
                "scope_districts": ["Pune"],
            }
        ],
        catalogs,
    )
    with pytest.raises(ProvisionError, match="already assigned"):
        provision_staff(sb, entries, dry_run=False)
    assert sb.auth.admin.create_calls == []
