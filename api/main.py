import os
import sys
import secrets
import hmac
import hashlib
import logging

# Ensure Windows consoles (cp1252) never throw UnicodeEncodeError on logs/prints
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from pathlib import Path

from fastapi import FastAPI, HTTPException, Header, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import jwt
import httpx
from dotenv import load_dotenv
from supabase import create_client, Client as SupabaseClient

try:
    from api.ingest import router as ingest_router, init_ingest_router
    from api.prediction.engine import router as predict_router, init_predict_router
    from api.alerts import router as alerts_router, init_alerts_router
    from api.users import router as users_router, init_users_router
    from api.sms import SmsError, get_otp_provider, send_otp_sms, validate_sms_config
except ImportError:
    from ingest import router as ingest_router, init_ingest_router
    from prediction.engine import router as predict_router, init_predict_router
    from alerts import router as alerts_router, init_alerts_router
    from users import router as users_router, init_users_router
    from sms import SmsError, get_otp_provider, send_otp_sms, validate_sms_config

# Load environment variables from api/.env first, then fallback to root .env
env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=env_path)
load_dotenv()

# Logging setup (never log sensitive data, phone numbers, messages, keys, or OTPs)
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger("disasterops_api")

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
JWT_SECRET = os.getenv("MFA_SECRET") or os.getenv("JWT_SECRET") or ""
OTP_SECRET = os.getenv("OTP_SECRET") or (
    hmac.new(JWT_SECRET.encode("utf-8"), b"disasterops-otp-hmac", hashlib.sha256).hexdigest()
    if JWT_SECRET
    else ""
)
ALLOWED_ORIGINS_RAW = os.getenv("ALLOWED_ORIGINS") or os.getenv("FRONTEND_URL") or ""

if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
    logger.warning("SUPABASE_URL or SUPABASE_SERVICE_KEY is not configured.")

if not JWT_SECRET:
    logger.warning("MFA_SECRET is not configured. MFA issuance and internal endpoints will reject requests.")

# Supabase Service Role client (ONLY on backend, never exposed to frontend)
supabase: Optional[SupabaseClient] = None
if SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY:
    try:
        supabase = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    except Exception as e:
        logger.error(f"Failed to initialize Supabase client: {e}")

@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_sms_config()
    yield


app = FastAPI(title="DisasterOps API", version="1.0.0", lifespan=lifespan)


# CORS strictly driven by ALLOWED_ORIGINS (comma-separated, no hardcoded origins)
allowed_origins = [
    origin.strip().rstrip("/")
    for origin in ALLOWED_ORIGINS_RAW.split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

init_ingest_router(supabase)
app.include_router(ingest_router)
init_predict_router(supabase)
app.include_router(predict_router)
init_alerts_router(supabase)
app.include_router(alerts_router)
init_users_router(supabase, JWT_SECRET)
app.include_router(users_router)


class VerifyRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=6, description="6-digit verification code")
    access_token: Optional[str] = Field(None, description="Optional Supabase access token in body")


class SendRequest(BaseModel):
    access_token: Optional[str] = Field(None, description="Optional Supabase access token in body")


def hash_code(code: str) -> str:
    """Generate HMAC-SHA256 hash of the 6-digit code using OTP_SECRET."""
    return hmac.new(OTP_SECRET.encode("utf-8"), code.encode("utf-8"), hashlib.sha256).hexdigest()


async def get_current_user(
    authorization: Optional[str] = Header(None),
    body_token: Optional[str] = None
):
    """
    Verify the Supabase access token on every request via the service-role client.
    Supports Authorization: Bearer <token> or body token.
    """
    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ")[1].strip()
    elif body_token:
        token = body_token.strip()

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Supabase authentication token"
        )

    if not supabase:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase client is not configured on the server"
        )

    try:
        user_response = supabase.auth.get_user(token)
        if not user_response or not user_response.user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired Supabase session"
            )
        return user_response.user
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Supabase auth verification failed: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Failed to authenticate user session"
        )


@app.get("/health")
async def health_check():
    return {"status": "ok"}


@app.post("/otp/send")
async def send_otp(
    payload: Optional[SendRequest] = None,
    authorization: Optional[str] = Header(None)
):
    """
    Login Step 2 (SMS 2FA):
    1. Authenticate user via Supabase access token.
    2. Retrieve user's phone from profiles table.
    3. Enforce rate limit using otp_codes: max 3 OTPs/hour and >= 60s between sends.
    4. Generate secure 6-digit OTP with secrets.randbelow.
    5. Store only the HMAC-SHA256 hash (never plaintext) with 5-minute expiry.
    6. Send SMS via Fast2SMS (or return demo_code when OTP_SMS_PROVIDER=demo).
    """
    body_token = payload.access_token if payload else None
    user = await get_current_user(authorization=authorization, body_token=body_token)
    user_id = str(user.id)

    # 1. Fetch user profile
    profile_res = supabase.table("profiles").select("phone, full_name, is_active").eq("id", user_id).single().execute()
    if not profile_res or not profile_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found. Please register first."
        )

    if profile_res.data.get("is_active") is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account suspended. Contact your administrator."
        )

    phone = (profile_res.data.get("phone") or "").strip()
    if not phone:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No phone number registered for this user."
        )

    # 2. Rate limit via otp_codes: max 3 OTPs per hour and at least 60s between sends
    now_utc = datetime.now(timezone.utc)
    one_hour_ago = (now_utc - timedelta(hours=1)).isoformat()
    recent_res = (
        supabase.table("otp_codes")
        .select("id, created_at")
        .eq("user_id", user_id)
        .gte("created_at", one_hour_ago)
        .order("created_at", desc=True)
        .execute()
    )
    recent_rows = (recent_res.data if recent_res else None) or []

    if len(recent_rows) >= 3:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many verification codes requested. Please try again in an hour (maximum 3 per hour)."
        )

    if recent_rows:
        latest_created_raw = recent_rows[0].get("created_at")
        if latest_created_raw:
            latest_dt = datetime.fromisoformat(str(latest_created_raw).replace("Z", "+00:00"))
            elapsed = (now_utc - latest_dt).total_seconds()
            if elapsed < 60:
                wait_sec = max(1, int(60 - elapsed))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Please wait {wait_sec} seconds before requesting another verification code."
                )

    # 3. Generate cryptographically secure 6-digit OTP (secrets.randbelow, never random)
    code_int = secrets.randbelow(1_000_000)
    code = f"{code_int:06d}"

    # 4. Hash the code — plaintext code is NEVER stored or logged
    code_hash = hash_code(code)
    expires_at = (now_utc + timedelta(minutes=5)).isoformat()

    # 5. Send verification code via configured SMS provider (demo or fast2sms)
    otp_provider = get_otp_provider()
    sms_message = f"DisasterOps verification code: {code}. Valid for 5 minutes. Do not share."
    try:
        provider_ref = await send_otp_sms(phone, sms_message)
    except SmsError:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not send SMS. Please try again.",
        )

    # 6. Persist hash + tracking ID (reusing existing twilio_sid column in otp_codes)
    try:
        supabase.table("otp_codes").insert({
            "user_id": user_id,
            "code_hash": code_hash,
            "expires_at": expires_at,
            "attempts": 0,
            "used": False,
            "twilio_sid": provider_ref
        }).execute()
    except Exception as e:
        logger.error(f"Failed to save OTP record: {type(e).__name__}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to record OTP verification state."
        )

    # Mask phone for response (e.g. +91******4321)
    masked_phone = phone
    if len(phone) > 6:
        masked_phone = f"{phone[:3]}{'*' * (len(phone) - 7)}{phone[-4:]}"

    channel = "demo" if otp_provider == "demo" else "sms"
    msg_label = f"Verification code sent to {masked_phone}"

    response_payload: Dict[str, Any] = {
        "sent": True,
        "success": True,
        "channel": channel,
        "message": msg_label,
        "expires_in_seconds": 300,
    }
    if otp_provider == "demo":
        response_payload["demo_code"] = code

    return response_payload


@app.post("/otp/verify")
async def verify_otp(
    payload: VerifyRequest,
    authorization: Optional[str] = Header(None)
):
    """
    Verify entered OTP:
    1. Authenticate user via Supabase access token.
    2. Fetch latest OTP record for this user.
    3. Validate single use, expiration (< 5 min), attempts (< 3).
    4. Compare code hash using hmac.compare_digest (timing-safe).
    5. On success: mark as used, issue signed HS256 JWT MFA token (8h expiry).
    """
    user = await get_current_user(authorization=authorization, body_token=payload.access_token)
    user_id = str(user.id)
    submitted_code = payload.code.strip()

    # 1. Fetch latest OTP record
    records_res = supabase.table("otp_codes") \
        .select("*") \
        .eq("user_id", user_id) \
        .order("created_at", desc=True) \
        .limit(1) \
        .execute()

    if not records_res or not records_res.data or len(records_res.data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No verification code found. Please request a new code."
        )

    otp_record = records_res.data[0]
    otp_id = otp_record["id"]
    attempts = otp_record.get("attempts", 0)
    used = otp_record.get("used", False)
    expires_at_str = otp_record["expires_at"]

    # 2. Single-use check
    if used:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This verification code has already been used. Please request a new code."
        )

    # 3. Lockout check (max 3 wrong attempts)
    if attempts >= 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Too many incorrect attempts. This verification code is locked. Please request a new code."
        )

    # 4. Expiry check
    expires_at = datetime.fromisoformat(expires_at_str.replace("Z", "+00:00"))
    if datetime.now(timezone.utc) > expires_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code has expired. Please request a new code."
        )

    # 5. Timing-safe HMAC comparison (never reveals timing info)
    candidate_hash = hash_code(submitted_code)
    is_valid = hmac.compare_digest(otp_record["code_hash"], candidate_hash)

    if not is_valid:
        new_attempts = attempts + 1
        supabase.table("otp_codes").update({"attempts": new_attempts}).eq("id", otp_id).execute()
        remaining = 3 - new_attempts
        if remaining <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Too many incorrect attempts. Verification code is now locked. Please request a new code."
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid verification code. {remaining} attempt(s) remaining."
        )

    # 6. Mark OTP as used (single-use enforcement)
    supabase.table("otp_codes").update({"used": True}).eq("id", otp_id).execute()

    # 7. Issue signed HS256 MFA JWT token (8h expiry, sub = user id)
    token_iat = datetime.now(timezone.utc)
    token_exp = token_iat + timedelta(hours=8)
    jwt_payload = {
        "sub": user_id,
        "iat": int(token_iat.timestamp()),
        "exp": int(token_exp.timestamp()),
        "type": "mfa"
    }

    if not JWT_SECRET:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="MFA_SECRET is not configured on the server.",
        )

    mfa_token = jwt.encode(jwt_payload, JWT_SECRET, algorithm="HS256")
    logger.info(f"MFA verification successful for user {user_id}. Issued 8h MFA token.")

    return {
        "success": True,
        "mfa_token": mfa_token,
        "user_id": user_id
    }


# ---------------------------------------------------------------------------
# Internal Server-to-Server Endpoints (authenticated via MFA_SECRET JWT)
# Allows the Vercel Next.js server to write audit logs & read staff directory
# without ever holding SUPABASE_SERVICE_KEY on Vercel.
# ---------------------------------------------------------------------------
def _verify_internal_token(x_internal_token: Optional[str]) -> str:
    if not JWT_SECRET:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="MFA_SECRET is not configured on the server.",
        )
    if not x_internal_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-Internal-Token header.",
        )
    try:
        payload = jwt.decode(x_internal_token, JWT_SECRET, algorithms=["HS256"])
        if payload.get("type") != "internal_service":
            raise HTTPException(status_code=403, detail="Invalid internal token type.")
        return str(payload.get("sub") or "system")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired internal token.")


class InternalAuditRequest(BaseModel):
    user_id: str
    action: str
    entity: str
    entity_id: str
    details: Dict[str, Any] = Field(default_factory=dict)


class InternalTeamDirectoryRequest(BaseModel):
    team_ids: List[str] = Field(default_factory=list)
    include_volunteers: bool = False


@app.post("/internal/audit")
async def internal_write_audit(
    payload: InternalAuditRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    _verify_internal_token(x_internal_token)
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase client is not configured.")
    supabase.table("audit_logs").insert({
        "user_id": payload.user_id,
        "action": payload.action,
        "entity": payload.entity,
        "entity_id": payload.entity_id,
        "details": payload.details or {},
    }).execute()
    return {"ok": True}


@app.post("/internal/teams/directory")
async def internal_team_directory(
    payload: InternalTeamDirectoryRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    _verify_internal_token(x_internal_token)
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase client is not configured.")

    members_out: List[Dict[str, Any]] = []
    if payload.team_ids:
        tm_res = (
            supabase.table("team_members")
            .select("team_id, user_id")
            .in_("team_id", payload.team_ids)
            .execute()
        )
        member_rows = tm_res.data or []
        user_ids = list({m["user_id"] for m in member_rows if m.get("user_id")})
        prof_map: Dict[str, Dict[str, Any]] = {}
        if user_ids:
            prof_res = (
                supabase.table("profiles")
                .select("id, full_name, phone, role")
                .in_("id", user_ids)
                .execute()
            )
            for p in prof_res.data or []:
                prof_map[p["id"]] = p

        for m in member_rows:
            p = prof_map.get(m["user_id"], {})
            members_out.append({
                "team_id": m["team_id"],
                "user_id": m["user_id"],
                "full_name": p.get("full_name") or "Volunteer",
                "phone": p.get("phone") or "",
                "role": p.get("role") or "volunteer",
            })

    volunteers_out: List[Dict[str, Any]] = []
    if payload.include_volunteers:
        vol_res = (
            supabase.table("profiles")
            .select("id, full_name, phone, role")
            .eq("role", "volunteer")
            .order("full_name")
            .execute()
        )
        volunteers_out = vol_res.data or []

    return {"members": members_out, "volunteers": volunteers_out}


@app.get("/internal/profiles/{user_id}")
async def internal_get_profile(
    user_id: str,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    _verify_internal_token(x_internal_token)
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase client is not configured.")
    res = (
        supabase.table("profiles")
        .select("id, full_name, phone, role")
        .eq("id", user_id)
        .maybe_single()
        .execute()
    )
    return {"profile": res.data if res else None}


@app.get("/internal/runs/latest")
async def internal_latest_prediction_run(
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    _verify_internal_token(x_internal_token)
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase client is not configured.")
    res = (
        supabase.table("prediction_runs")
        .select("finished_at, started_at")
        .in_("status", ["success", "partial"])
        .order("started_at", desc=True)
        .limit(1)
        .execute()
    )
    row = res.data[0] if res and res.data else None
    latest_at = (row.get("finished_at") or row.get("started_at")) if row else None
    return {"latest_at": latest_at}


class InternalGuestSosRequest(BaseModel):
    ip_hash: str = Field(..., min_length=16, max_length=128)
    guest_category: str
    description: str = Field(..., min_length=5, max_length=300)
    taluka_id: str
    lat: Optional[float] = None
    lon: Optional[float] = None
    guest_contact_phone: Optional[str] = None


_GUEST_SOS_CATEGORY_MAP = {
    "flood": ("flood", "Flood Emergency"),
    "landslide": ("landslide", "Landslide Emergency"),
    "fire": ("fire", "Fire Emergency"),
    "medical": ("other", "Medical Emergency"),
    "trapped_person": ("other", "Trapped Person"),
    "other": ("other", "Emergency Report"),
}


@app.post("/internal/public/sos")
async def internal_create_guest_sos(
    payload: InternalGuestSosRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    """
    Create an unverified Guest SOS incident via service-role client after enforcing:
    1) 7-day cleanup of sos_rate_events
    2) Global circuit breaker (> 100 guest SOS in the last hour)
    3) Per-ip_hash rate limits (max 3/hour and 10/day)
    Never stores raw IPs and never generates public alerts, notifications, or SMS.
    """
    _verify_internal_token(x_internal_token)
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase client is not configured.")

    if payload.guest_category not in _GUEST_SOS_CATEGORY_MAP:
        raise HTTPException(status_code=400, detail="Invalid emergency type.")

    now_utc = datetime.now(timezone.utc)
    seven_days_ago = (now_utc - timedelta(days=7)).isoformat()
    one_hour_ago = (now_utc - timedelta(hours=1)).isoformat()
    one_day_ago = (now_utc - timedelta(hours=24)).isoformat()

    # Best-effort pruning of stale rate-limit records older than 7 days
    try:
        supabase.table("sos_rate_events").delete().lt("created_at", seven_days_ago).execute()
    except Exception:
        pass

    # Global circuit breaker (> 100 guest SOS in 1 hour)
    global_res = (
        supabase.table("sos_rate_events")
        .select("id")
        .gte("created_at", one_hour_ago)
        .execute()
    )
    if len(global_res.data or []) >= 100:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="High volume of emergency requests right now. Please call 112 immediately.",
        )

    # Per-IP-hash hourly & daily limits (max 3/hr, 10/day)
    ip_day_res = (
        supabase.table("sos_rate_events")
        .select("id, created_at")
        .eq("ip_hash", payload.ip_hash)
        .gte("created_at", one_day_ago)
        .execute()
    )
    day_rows = ip_day_res.data or []
    hour_count = sum(1 for r in day_rows if str(r.get("created_at") or "") >= one_hour_ago)
    if hour_count >= 3:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many emergency reports from this connection (max 3 per hour). Call 112 for urgent help.",
        )
    if len(day_rows) >= 10:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Daily report limit reached (max 10 per day). Call 112 for urgent help.",
        )

    # Verify target taluka exists
    taluka_res = (
        supabase.table("talukas")
        .select("id, name")
        .eq("id", payload.taluka_id)
        .maybe_single()
        .execute()
    )
    if not taluka_res or not taluka_res.data:
        raise HTTPException(status_code=400, detail="Selected taluka does not exist.")

    mapped_type, label = _GUEST_SOS_CATEGORY_MAP[payload.guest_category]
    title = f"Guest SOS: {label} ({taluka_res.data['name']})"[:150]

    # Record rate-limit event and insert incident (reporter_id=None, is_guest=True, status='reported')
    supabase.table("sos_rate_events").insert({"ip_hash": payload.ip_hash}).execute()

    inc_res = (
        supabase.table("incidents")
        .insert(
            {
                "reporter_id": None,
                "taluka_id": payload.taluka_id,
                "type": mapped_type,
                "severity": "high",
                "title": title,
                "description": payload.description,
                "lat": payload.lat,
                "lon": payload.lon,
                "photo_url": None,
                "status": "reported",
                "is_guest": True,
                "guest_category": payload.guest_category,
                "guest_contact_phone": payload.guest_contact_phone,
            }
        )
        .execute()
    )
    created = (inc_res.data or [None])[0]
    if not created:
        raise HTTPException(status_code=500, detail="Failed to store SOS report.")

    return {"received": True, "incident_id": created["id"]}
