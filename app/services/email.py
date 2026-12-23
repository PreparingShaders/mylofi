import html
import logging
import os

import httpx

from app.core.config import get_settings

settings = get_settings()

logger = logging.getLogger(__name__)

BREVO_API_BASE = "https://api.brevo.com/v3"

_PLACEHOLDER_KEYS = {
    "your-brevo-api-key",
    "your-api-key",
    "",
    None,
}


def _brevo_key() -> str | None:
    key = os.getenv("BREVO_API_KEY") or settings.BREVO_API_KEY or None
    if key in _PLACEHOLDER_KEYS:
        return None
    return key


def _sender() -> dict:
    return {
        "email": settings.BREVO_SENDER_EMAIL,
        "name": settings.BREVO_SENDER_NAME,
    }


async def send_feedback_reply_email(
    email: str,
    reply_text: str,
) -> bool:
    """Send a support reply email via the Brevo API.

    Best-effort: returns True when the email was dispatched, False when the API
    key is missing or the request failed. A failure to send must never block the
    reply flow — the ticket is still marked resolved, and a logged error is
    enough for an operator to notice.
    """
    api_key = _brevo_key()
    if not api_key:
        logger.warning(
            "[Email] BREVO_API_KEY is not set or is a placeholder; "
            "skipping feedback reply email delivery to %s. "
            "Set a valid BREVO_API_KEY in the environment to enable email sending.",
            email,
        )
        return False

    safe_reply = html.escape(reply_text or "", quote=False)
    subject = "Ответ по вашему обращению в MyLofi"
    body = f"""
    <html>
    <body style="font-family: Inter, sans-serif; color: #18181b; line-height: 1.6;">
        <h2>Ответ на ваше обращение</h2>
        <p>Вы получили ответ от службы поддержки MyLofi:</p>
        <blockquote style="border-left: 3px solid #d1d5db; padding-left: 12px; color: #374151; margin: 12px 0;">
            {safe_reply}
        </blockquote>
        <p>Если у вас остались вопросы, отвечайте на это письмо.</p>
    </body>
    </html>
    """
    text = f"Ответ на ваше обращение в MyLofi:\n\n{reply_text}\n\nЕсли у вас остались вопросы, отвечайте на это письмо."

    payload = {
        "sender": _sender(),
        "to": [{"email": email}],
        "subject": subject,
        "htmlContent": body,
        "textContent": text,
    }

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                f"{BREVO_API_BASE}/smtp/email",
                headers={
                    "accept": "application/json",
                    "content-type": "application/json",
                    "api-key": api_key,
                },
                json=payload,
            )
        response.raise_for_status()
        logger.info("[Email] Feedback reply email sent to %s", email)
        return True
    except httpx.HTTPStatusError as e:
        logger.error("[Email] Brevo API error for %s: %s", email, e.response.text[:300])
        return False
    except Exception as e:
        logger.error("[Email] Failed to send feedback reply email to %s: %s", email, e)
        return False


async def send_verification_email(
    email: str,
    code: str,
    purpose: str = "register",
) -> bool:
    """Send a verification code email via the Brevo API.

    Best-effort: returns True when the email was dispatched, False when the API
    key is missing or the request failed. A failure to send must never block the
    verification flow — the code is stored in the database regardless, and a
    logged error is enough for an operator to notice.
    """
    api_key = _brevo_key()
    if not api_key:
        logger.warning(
            "[Email] BREVO_API_KEY is not set or is a placeholder; "
            "skipping email delivery for %s. "
            "Set a valid BREVO_API_KEY in the environment to enable email sending.",
            email,
        )
        return False

    if purpose == "reset_password":
        subject = "MyLofi — восстановление пароля"
        body = f"""
        <html>
        <body style="font-family: Inter, sans-serif; color: #18181b; line-height: 1.6;">
            <h2>Восстановление пароля</h2>
            <p>Вы запросили сброс пароля. Ваш одноразовый код подтверждения:</p>
            <h1 style="font-size: 32px; font-weight: 700; color: #22c55e; letter-spacing: 4px;">{code}</h1>
            <p>Код действителен 10 минут.</p>
            <p>Если вы не запрашивали сброс пароля, просто игнорируйте это письмо.</p>
        </body>
        </html>
        """
        text = f"Ваш код подтверждения для сброса пароля: {code}\n\nКод действителен 10 минут."
    elif purpose == "link_email":
        subject = "MyLofi — подтверждение email для входа"
        body = f"""
        <html>
        <body style="font-family: Inter, sans-serif; color: #18181b; line-height: 1.6;">
            <h2>Подтверждение email</h2>
            <p>Вы добавляете email и пароль к аккаунту MyLofi, созданному через Telegram. Ваш код подтверждения:</p>
            <h1 style="font-size: 32px; font-weight: 700; color: #22c55e; letter-spacing: 4px;">{code}</h1>
            <p>После подтверждения вы сможете входить на сайт по этому email и паролю. Код действителен 10 минут.</p>
        </body>
        </html>
        """
        text = f"Ваш код подтверждения для добавления email к аккаунту: {code}\n\nКод действителен 10 минут."
    else:
        subject = "MyLofi — подтверждение email"
        body = f"""
        <html>
        <body style="font-family: Inter, sans-serif; color: #18181b; line-height: 1.6;">
            <h2>Подтверждение регистрации</h2>
            <p>Добро пожаловать в MyLofi! Ваш код подтверждения:</p>
            <h1 style="font-size: 32px; font-weight: 700; color: #22c55e; letter-spacing: 4px;">{code}</h1>
            <p>Введите этот код для завершения регистрации. Код действителен 10 минут.</p>
        </body>
        </html>
        """
        text = f"Ваш код подтверждения для регистрации: {code}\n\nКод действителен 10 минут."

    payload = {
        "sender": _sender(),
        "to": [{"email": email}],
        "subject": subject,
        "htmlContent": body,
        "textContent": text,
    }

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                f"{BREVO_API_BASE}/smtp/email",
                headers={
                    "accept": "application/json",
                    "content-type": "application/json",
                    "api-key": api_key,
                },
                json=payload,
            )
        response.raise_for_status()
        logger.info("[Email] Verification email sent to %s", email)
        return True
    except httpx.HTTPStatusError as e:
        logger.error("[Email] Brevo API error for %s: %s", email, e.response.text[:300])
        return False
    except Exception as e:
        logger.error("[Email] Failed to send email to %s: %s", email, e)
        return False
