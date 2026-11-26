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
except ImportError:
    from ingest import router as ingest_router, init_ingest_router
    from prediction.engine import router as predict_router, init_predict_router

# Load environment variables from api/.env first, then fallback to root .env
env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=env_path)
load_dotenv()

# Logging setup (never log sensitive data or OTPs)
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
TWILIO_SID = (os.getenv("TWILIO_SID") or "").strip()
TWILIO_TOKEN = (os.getenv("TWILIO_TOKEN") or "").strip()
TWILIO_FROM = (os.getenv("TWILIO_FROM") or "").strip()
TEXTBEE_API_KEY = (os.getenv("TEXTBEE_API_KEY") or "").strip()
TEXTBEE_DEVICE_ID = (os.getenv("TEXTBEE_DEVICE_ID") or "").strip()
ALLOWED_ORIGINS_RAW = os.getenv("ALLOWED_ORIGINS") or os.getenv("FRONTEND_URL") or ""
DEMO_MODE = (os.getenv("DEMO_MODE") or os.getenv("DEV_MODE") or "false").lower() == "true"

if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
    logger.warning("SUPABASE_URL or SUPABASE_SERVICE_KEY is not configured.")

if not JWT_SECRET:
    logger.warning("MFA_SECRET is not configured. MFA issuance and internal endpoints will reject requests.")

if DEMO_MODE:
    logger.warning("=" * 60)
    logger.warning("  DEMO_MODE=true -- OTPs will print to server logs only.")
    logger.warning("  Set DEMO_MODE=false and configure Twilio before SMS delivery.")
    logger.warning("=" * 60)

# Supabase Service Role client (ONLY on backend, never exposed to frontend)
supabase: Optional[SupabaseClient] = None
if SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY:
    try:
        supabase = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    except Exception as e:
        logger.error(f"Failed to initialize Supabase client: {e}")

app = FastAPI(title="DisasterOps API", version="1.0.0")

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
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

init_ingest_router(supabase)
app.include_router(ingest_router)
init_predict_router(supabase)
app.include_router(predict_router)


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


async def send_sms_via_textbee(phone: str, message: str) -> str:
    """
    Send SMS via TextBee API using the connected Android device as gateway.
    Returns the TextBee message ID for tracking.
    Raises HTTPException on delivery failure.
    """
    if not TEXTBEE_API_KEY or not TEXTBEE_DEVICE_ID:
        logger.error("TEXTBEE_API_KEY or TEXTBEE_DEVICE_ID is not configured in api/.env.")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="SMS delivery service is not configured on the server."
        )

    url = f"https://api.textbee.dev/api/v1/gateway/devices/{TEXTBEE_DEVICE_ID}/sendMessage"
    headers = {"x-api-key": TEXTBEE_API_KEY}
    payload = {
        "recipients": [phone],
        "message": message
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(url, headers=headers, json=payload)

        if response.status_code == 200 or response.status_code == 201:
            data = response.json()
            # TextBee returns sendingResults list; extract first message id
            results = data.get("data", {}).get("sendingResults", [])
            msg_id = results[0].get("_id", "unknown") if results else data.get("data", {}).get("_id", "unknown")
            logger.info(f"TextBee SMS dispatched. Message ID: {msg_id} (recipient: ...{phone[-4:]})")
            return str(msg_id)
        else:
            # Parse TextBee error
            try:
                err_data = response.json()
                err_msg = err_data.get("message", response.text)
            except Exception:
                err_msg = response.text
            logger.error(f"TextBee API error [{response.status_code}]: {err_msg}")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"SMS delivery failed: {err_msg}"
            )
    except HTTPException:
        raise
    except httpx.TimeoutException:
        logger.error("TextBee API request timed out.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="SMS service timed out. Please check your TextBee device is online."
        )
    except Exception as e:
        logger.error(f"Unexpected TextBee error: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to dispatch SMS verification code."
        )


async def send_sms_via_twilio(phone: str, message: str) -> str:
    """Send SMS via Twilio REST API when TWILIO_* credentials are configured."""
    url = f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_SID}/Messages.json"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(
                url,
                auth=(TWILIO_SID, TWILIO_TOKEN),
                data={"From": TWILIO_FROM, "To": phone, "Body": message},
            )
        if response.status_code in (200, 201):
            data = response.json()
            sid = data.get("sid", "twilio-sent")
            logger.info(f"Twilio SMS dispatched. SID: {sid} (recipient: ...{phone[-4:]})")
            return str(sid)
        err_msg = response.text
        try:
            err_msg = response.json().get("message", err_msg)
        except Exception:
            pass
        logger.error(f"Twilio API error [{response.status_code}]: {err_msg}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"SMS delivery failed: {err_msg}",
        )
    except HTTPException:
        raise
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Twilio SMS request timed out.",
        )
    except Exception as e:
        logger.error(f"Unexpected Twilio error: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to dispatch SMS verification code.",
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
    3. Enforce rate limit: max 3 requests per user per 10 minutes.
    4. Generate secure 6-digit OTP with secrets.randbelow.
    5. Store only the HMAC-SHA256 hash (never plaintext) with 5-minute expiry.
    6. Send SMS via TextBee (your Android phone as gateway).
    """
    body_token = payload.access_token if payload else None
    user = await get_current_user(authorization=authorization, body_token=body_token)
    user_id = str(user.id)

    # 1. Fetch user profile
    profile_res = supabase.table("profiles").select("phone, full_name").eq("id", user_id).single().execute()
    if not profile_res or not profile_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found. Please register first."
        )

    phone = profile_res.data.get("phone", "").strip()
    if not phone:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No phone number registered for this user."
        )

    # 2. Rate limit: max 3 OTPs per user per 10 minutes
    ten_minutes_ago = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    recent_res = supabase.table("otp_codes") \
        .select("id, created_at") \
        .eq("user_id", user_id) \
        .gte("created_at", ten_minutes_ago) \
        .execute()

    if recent_res and recent_res.data and len(recent_res.data) >= 3:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Maximum 3 verification codes allowed per 10 minutes."
        )

    # 3. Generate cryptographically secure 6-digit OTP (secrets.randbelow, never random)
    code_int = secrets.randbelow(1_000_000)
    code = f"{code_int:06d}"

    # 4. Hash the code — plaintext code is NEVER stored, logged, or returned
    code_hash = hash_code(code)
    expires_at = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()

    # 5. Send SMS or print to terminal in DEMO_MODE
    if DEMO_MODE:
        print("\n" + "=" * 50)
        print("  [DEMO] DisasterOps OTP")
        print(f"  Phone   : {phone}")
        print(f"  Code    : {code}")
        print("  Expires : 5 minutes")
        print("=" * 50 + "\n")
        textbee_msg_id = "demo-mode-no-sms"
    else:
        sms_message = f"Your DisasterOps verification code is: {code}. It expires in 5 minutes. Do not share this code."
        if TWILIO_SID and TWILIO_TOKEN and TWILIO_FROM:
            textbee_msg_id = await send_sms_via_twilio(phone, sms_message)
        elif TEXTBEE_API_KEY and TEXTBEE_DEVICE_ID:
            textbee_msg_id = await send_sms_via_textbee(phone, sms_message)
        else:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="SMS delivery service is not configured (set DEMO_MODE=true or Twilio credentials).",
            )

    # 6. Persist hash + tracking ID (textbee_sid reuses the twilio_sid column)
    try:
        supabase.table("otp_codes").insert({
            "user_id": user_id,
            "code_hash": code_hash,
            "expires_at": expires_at,
            "attempts": 0,
            "used": False,
            "twilio_sid": textbee_msg_id  # column reused for TextBee message ID
        }).execute()
    except Exception as e:
        logger.error(f"Failed to save OTP record: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to record OTP verification state."
        )

    # Mask phone for response (e.g. +91*****4321)
    masked_phone = phone
    if len(phone) > 6:
        masked_phone = f"{phone[:3]}{'*' * (len(phone) - 7)}{phone[-4:]}"

    return {
        "success": True,
        "message": f"Verification code sent to {masked_phone}",
        "expires_in_seconds": 300
    }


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
