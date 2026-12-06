"""HTTP errors for the Free/PRO feature gates.

A spent quota or a PRO-only feature is *not* an authentication failure: the
user is still signed in, so the frontend must keep the session and offer an
upgrade path instead of clearing tokens. The payload is therefore structured
and the frontend keys off ``detail.code`` (``quota_exceeded`` /
``premium_required``) rather than the bare 403 status.
"""

from datetime import datetime

from fastapi import HTTPException, status

from app.services.limits import LimitDecision


def limit_error_payload(decision: LimitDecision) -> dict:
    """Serialise a denied gate into a stable, client-readable error body."""
    premium_only = decision.code == "combined_ai"
    resets_at: datetime | None = decision.resets_at
    return {
        "code": "premium_required" if premium_only else "quota_exceeded",
        "limit_code": decision.code,
        "message": decision.message,
        "used": decision.used,
        "limit": decision.limit,
        "remaining": decision.remaining,
        "resets_at": resets_at.isoformat() if resets_at is not None else None,
        # Payments are not wired up yet, so the product CTA is the support
        # form. Keeping the field explicit lets the frontend swap it for a
        # checkout URL later without another backend change.
        "cta": "feedback",
    }


def raise_limit(decision: LimitDecision) -> None:
    """Reject a request that hit a tier gate, keeping the session intact."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=limit_error_payload(decision),
    )
