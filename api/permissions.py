"""
DisasterOps Role-Based Permission Matrix (Backend Mirror).
Mirrored 1:1 with:
  - supabase/migrations/010_roles_permissions.sql
  - web/lib/permissions.ts
Verified automatically by tests/test_rbac_phase_a.py.
"""

from typing import Dict, FrozenSet, Tuple

ALL_ROLES: Tuple[str, ...] = (
    "admin",
    "authority",
    "officer",
    "shelter_manager",
    "rescue_manager",
    "volunteer",
    "citizen",
)

STAFF_ROLES: Tuple[str, ...] = (
    "admin",
    "authority",
    "officer",
    "shelter_manager",
    "rescue_manager",
    "volunteer",
)

ALL_PERMISSIONS: Tuple[str, ...] = (
    "users.view",
    "users.manage_roles",
    "users.suspend",
    "alerts.create",
    "alerts.send",
    "incidents.view_all",
    "incidents.verify",
    "tasks.create",
    "tasks.assign",
    "tasks.view_all",
    "tasks.update_own",
    "shelters.manage",
    "shelters.update_occupancy",
    "resources.manage",
    "resources.request",
    "resources.approve",
    "teams.manage",
    "teams.assign",
    "audit.view",
    "predictions.run",
)

ROLE_PERMISSIONS: Dict[str, FrozenSet[str]] = {
    "admin": frozenset(ALL_PERMISSIONS),
    "authority": frozenset(
        {
            "users.view",
            "users.manage_roles",
            "users.suspend",
            "alerts.create",
            "alerts.send",
            "incidents.view_all",
            "incidents.verify",
            "tasks.create",
            "tasks.assign",
            "tasks.view_all",
            "tasks.update_own",
            "shelters.manage",
            "shelters.update_occupancy",
            "resources.manage",
            "resources.request",
            "resources.approve",
            "teams.manage",
            "teams.assign",
            "audit.view",
            "predictions.run",
        }
    ),
    "officer": frozenset(
        {
            "incidents.view_all",
            "incidents.verify",
            "tasks.create",
            "tasks.assign",
            "tasks.view_all",
            "resources.request",
            "teams.assign",
        }
    ),
    "shelter_manager": frozenset(
        {
            "shelters.manage",
            "shelters.update_occupancy",
            "resources.request",
            "tasks.update_own",
            "tasks.create",
        }
    ),
    "rescue_manager": frozenset(
        {
            "teams.manage",
            "teams.assign",
            "resources.request",
            "tasks.update_own",
            "tasks.create",
        }
    ),
    "volunteer": frozenset({"tasks.update_own"}),
    "citizen": frozenset(),
}

ROLE_RANK: Dict[str, int] = {
    "citizen": 0,
    "volunteer": 1,
    "shelter_manager": 2,
    "rescue_manager": 2,
    "officer": 3,
    "authority": 4,
    "admin": 5,
}


def role_has_permission(role: str, permission: str) -> bool:
    return permission in ROLE_PERMISSIONS.get(role, frozenset())


def can_manage_role(actor_role: str, target_role: str) -> bool:
    if not role_has_permission(actor_role, "users.manage_roles"):
        return False
    if actor_role == "admin":
        return target_role in ALL_ROLES
    if actor_role == "authority":
        return target_role in (
            "officer",
            "shelter_manager",
            "rescue_manager",
            "volunteer",
            "citizen",
        )
    return False


def mask_phone_number(phone: str | None) -> str:
    clean = (phone or "").strip()
    digits = "".join(ch for ch in clean if ch.isdigit())
    if len(digits) < 4:
        return "—"
    return f"******{digits[-4:]}"
