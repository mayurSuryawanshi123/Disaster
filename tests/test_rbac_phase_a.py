"""
Phase A Acceptance & Regression Tests:
- Permission matrix parity across SQL (010_roles_permissions.sql), TypeScript (web/lib/permissions.ts),
  and Python (api/permissions.py).
- Backwards-compatibility regression for the 4 legacy roles (citizen, volunteer, authority, admin).
- Account suspension enforcement across middleware, auth-server, and FastAPI /otp/send.
"""

import os
import re
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

os.environ.setdefault("MFA_SECRET", "test-secret-for-rbac-phase-a-32chars")

import api.main as main_mod
from api.permissions import (
    ALL_PERMISSIONS,
    ALL_ROLES,
    ROLE_PERMISSIONS as PY_MATRIX,
    can_manage_role,
    mask_phone_number,
)
from tests.test_alerts_sms import InMemorySupabase


def _parse_sql_role_permissions() -> dict[str, set[str]]:
    sql = (ROOT / "supabase" / "migrations" / "010_roles_permissions.sql").read_text(
        encoding="utf-8"
    )
    matches = re.findall(
        r"\(\s*'([a-z_]+)'\s*,\s*'([a-z_\.]+)'\s*\)",
        sql.split("INSERT INTO public.role_permissions")[1].split(";")[0],
    )
    out: dict[str, set[str]] = {r: set() for r in ALL_ROLES}
    for role, perm in matches:
        assert role in out, f"Unexpected role in SQL seed: {role}"
        out[role].add(perm)
    return out


def _parse_ts_role_permissions() -> dict[str, set[str]]:
    ts = (ROOT / "web" / "lib" / "permissions.ts").read_text(encoding="utf-8")
    block = ts.split("export const ROLE_PERMISSIONS")[1].split("};")[0]
    out: dict[str, set[str]] = {}
    for role in ALL_ROLES:
        # Match either single-line or multi-line array for each role
        m = re.search(rf"\b{role}\s*:\s*\[(.*?)\]", block, re.DOTALL)
        assert m is not None, f"Role {role} missing from TS ROLE_PERMISSIONS"
        perms = set(re.findall(r'"([a-z_\.]+)"', m.group(1)))
        out[role] = perms
    return out


def test_permission_matrix_identical_across_sql_ts_py():
    sql_matrix = _parse_sql_role_permissions()
    ts_matrix = _parse_ts_role_permissions()

    assert set(sql_matrix.keys()) == set(ALL_ROLES)
    assert set(ts_matrix.keys()) == set(ALL_ROLES)
    assert set(PY_MATRIX.keys()) == set(ALL_ROLES)

    for role in ALL_ROLES:
        assert sql_matrix[role] == ts_matrix[role], f"SQL vs TS mismatch for role {role}"
        assert set(PY_MATRIX[role]) == ts_matrix[role], f"PY vs TS mismatch for role {role}"

    # Verify exact expected permissions per role
    assert PY_MATRIX["admin"] == frozenset(ALL_PERMISSIONS)
    assert PY_MATRIX["authority"] == frozenset(ALL_PERMISSIONS)
    assert PY_MATRIX["officer"] == frozenset(
        {
            "incidents.view_all",
            "incidents.verify",
            "tasks.create",
            "tasks.assign",
            "tasks.view_all",
            "resources.request",
            "teams.assign",
        }
    )
    assert PY_MATRIX["shelter_manager"] == frozenset(
        {
            "shelters.manage",
            "shelters.update_occupancy",
            "resources.request",
            "tasks.update_own",
            "tasks.create",
        }
    )
    assert PY_MATRIX["rescue_manager"] == frozenset(
        {
            "teams.manage",
            "teams.assign",
            "resources.request",
            "tasks.update_own",
            "tasks.create",
        }
    )
    assert PY_MATRIX["volunteer"] == frozenset({"tasks.update_own"})
    assert PY_MATRIX["citizen"] == frozenset()


def test_enum_split_and_sql_helpers_exist():
    enum_sql = (ROOT / "supabase" / "migrations" / "010a_role_enum.sql").read_text(
        encoding="utf-8"
    )
    assert "ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'officer'" in enum_sql
    assert "ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'shelter_manager'" in enum_sql
    assert "ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'rescue_manager'" in enum_sql
    assert "BEGIN;" not in enum_sql.upper()

    perm_sql = (ROOT / "supabase" / "migrations" / "010_roles_permissions.sql").read_text(
        encoding="utf-8"
    )
    assert "ALTER TYPE" not in perm_sql
    for fn in (
        "public.has_permission(perm TEXT)",
        "public.in_scope_district(p_district_id UUID)",
        "public.in_scope_taluka(p_taluka_id UUID)",
        "public.in_scope_shelter(p_shelter_id UUID)",
        "public.in_scope_team(p_team_id UUID)",
        "public.can_manage_role(target_role public.user_role)",
    ):
        assert f"CREATE OR REPLACE FUNCTION {fn}" in perm_sql


def test_legacy_roles_regression_pages_and_actions():
    """
    For each of the 4 old roles (citizen, volunteer, authority, admin):
    verify all prior pages stay allowed and no unexpected privilege creep occurred.
    """
    rbac_ts = (ROOT / "web" / "lib" / "rbac.ts").read_text(encoding="utf-8")

    # Verify citizen cannot access volunteer/authority/admin pages
    expected_routes = {
        "/admin": {"admin"},
        "/dashboard/admin": {"admin"},
        "/dashboard/alerts": {"authority", "admin"},
        "/dashboard/authority": {"authority", "admin"},
        "/dashboard/rescue": {"volunteer", "rescue_manager", "officer", "authority", "admin"},
        "/dashboard/resources": {
            "volunteer",
            "shelter_manager",
            "rescue_manager",
            "officer",
            "authority",
            "admin",
        },
        "/dashboard/teams": {"volunteer", "rescue_manager", "officer", "authority", "admin"},
        "/dashboard/allocations": {
            "volunteer",
            "shelter_manager",
            "rescue_manager",
            "officer",
            "authority",
            "admin",
        },
        "/dashboard": set(ALL_ROLES),
    }
    legacy_set = {"citizen", "volunteer", "authority", "admin"}
    for prefix, allowed in expected_routes.items():
        # Confirm each legacy role appears iff expected in RBAC config block for that prefix
        m = re.search(
            rf'prefix:\s*"{re.escape(prefix)}"[^}}]*allowedRoles:\s*(STAFF_ROLES|ALL_ROLES|\[[^\]]*\])',
            rbac_ts,
        )
        assert m is not None, f"Missing route rule for {prefix}"
        rule_text = m.group(1).strip()
        if rule_text == "ALL_ROLES":
            rule_legacy = legacy_set
        elif rule_text == "STAFF_ROLES":
            rule_legacy = {"volunteer", "authority", "admin"}
        else:
            rule_legacy = {r for r in legacy_set if f'"{r}"' in rule_text}
        assert rule_legacy == (allowed & legacy_set), f"Legacy regression mismatch for {prefix}"

    # Verify can_manage_role rules
    assert can_manage_role("admin", "admin") is True
    assert can_manage_role("admin", "authority") is True
    assert can_manage_role("authority", "officer") is True
    assert can_manage_role("authority", "shelter_manager") is True
    assert can_manage_role("authority", "rescue_manager") is True
    assert can_manage_role("authority", "volunteer") is True
    assert can_manage_role("authority", "authority") is False
    assert can_manage_role("authority", "admin") is False
    for role in ("officer", "shelter_manager", "rescue_manager", "volunteer", "citizen"):
        for target in ALL_ROLES:
            assert can_manage_role(role, target) is False

    # Phone masking sanity check
    assert mask_phone_number("+919876543210") == "******3210"
    assert mask_phone_number("") == "—"


def test_suspended_user_blocked_at_otp_middleware_and_auth_server():
    mw = (ROOT / "web" / "middleware.ts").read_text(encoding="utf-8")
    assert "is_active" in mw
    assert "signOut()" in mw
    assert 'suspendedUrl.searchParams.set("error", "suspended")' in mw

    auth_server = (ROOT / "web" / "lib" / "auth-server.ts").read_text(encoding="utf-8")
    assert "is_active === false" in auth_server

    db = InMemorySupabase()
    uid = "user-suspended-1"
    db.auth.tokens["tok-susp"] = uid
    db.tables["profiles"].append(
        {
            "id": uid,
            "full_name": "Suspended Staff",
            "phone": "+919876543210",
            "role": "officer",
            "is_active": False,
        }
    )

    client = TestClient(main_mod.app)
    with patch.object(main_mod, "supabase", db):
        res = client.post("/otp/send", headers={"Authorization": "Bearer tok-susp"})
        assert res.status_code == 403
        assert "suspended" in res.json()["detail"].lower()
