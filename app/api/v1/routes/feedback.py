import json
import logging

from app.api.deps import get_optional_current_user
from app.db.session import get_db
from app.models import Feedback, User
from app.schemas import (
    FeedbackCategory,
    FeedbackResponse,
    FeedbackStatus,
)
from app.services.nutrition import (
    save_uploaded_photo,
)
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Request,
    UploadFile,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

from ._common import (
    FEEDBACK_IP_LIMIT,
    FEEDBACK_USER_LIMIT,
    FEEDBACK_WINDOW_SECONDS,
    _client_key,
    _enforce_rate_limit,
    _read_limited,
)

router = APIRouter()
logger = logging.getLogger(__name__)

# ===== Feedback Routes =====
MAX_FEEDBACK_IMAGES = 3
MAX_IMAGE_SIZE_MB = 10
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}


async def validate_and_save_feedback_images(
    images: list[UploadFile],
    request: Request | None = None,
) -> list[str]:
    """Validate and save uploaded images, return list of saved paths.

    Each image is read through the shared byte-capped helper, so an oversized
    upload is rejected before it is buffered whole. The request-wide
    ``Content-Length`` is not used as a per-file pre-check here because it
    covers all images plus the form fields together; the streaming cap is the
    real guard.
    """
    saved_paths = []
    max_size = MAX_IMAGE_SIZE_MB * 1024 * 1024
    for image in images:
        if not image.content_type or image.content_type not in ALLOWED_IMAGE_TYPES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid file type: {image.content_type}. Allowed: JPEG, PNG, WebP, GIF",
            )

        content = await _read_limited(
            image, max_size, request, check_content_length=False
        )

        photo_path, thumbnail_path = await save_uploaded_photo(
            content, image.filename or "photo.jpg"
        )
        # Feedback attachments never use the meal-card thumbnail; remove it so
        # it does not leak disk space as an orphan.
        try:
            import os

            if thumbnail_path and os.path.isfile(thumbnail_path):
                os.remove(thumbnail_path)
        except OSError:
            logger.warning("[Feedback] Could not remove unused thumbnail %s", thumbnail_path)
        saved_paths.append(photo_path)

    return saved_paths


@router.post("/feedback", response_model=FeedbackResponse, status_code=status.HTTP_201_CREATED)
async def create_feedback(
    request: Request = None,
    category: str = Form(...),
    message: str = Form(...),
    email: str | None = Form(None),
    images: list[UploadFile] = File(default=[]),
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_current_user),
):
    """Create a feedback/support ticket from authenticated user or guest."""
    _enforce_rate_limit(
        f"feedback:ip:{_client_key(request)}",
        FEEDBACK_IP_LIMIT,
        FEEDBACK_WINDOW_SECONDS,
        "Слишком много сообщений в поддержку. Попробуйте позже.",
    )
    if current_user is not None:
        _enforce_rate_limit(
            f"feedback:user:{current_user.id}",
            FEEDBACK_USER_LIMIT,
            FEEDBACK_WINDOW_SECONDS,
            "Слишком много сообщений в поддержку. Попробуйте позже.",
        )

    # Validate category
    try:
        feedback_category = FeedbackCategory(category)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid category. Allowed: {[c.value for c in FeedbackCategory]}",
        )

    # Validate message length
    if not message or len(message.strip()) < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message cannot be empty",
        )
    if len(message) > 5000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Message too long (max 5000 characters)",
        )

    # Validate image count
    if len(images) > MAX_FEEDBACK_IMAGES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_FEEDBACK_IMAGES} images allowed",
        )

    # Determine email
    if current_user:
        user_email = current_user.email
        user_id = current_user.id
    else:
        if not email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email is required for guest submissions",
            )
        # Validate email format for guest submissions. The schema re-validates
        # on the way out, so an invalid one must be rejected here with 400 rather
        # than allowed to reach the response serializer and 500.
        if "@" not in email or email.count("@") != 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid email format",
            )
        local, domain = email.split("@")
        if not local or not domain or " " in email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid email format",
            )
        user_email = email
        user_id = None

    # Save images
    image_paths = []
    if images:
        image_paths = await validate_and_save_feedback_images(images, request)

    # Create feedback record
    feedback = Feedback(
        user_id=user_id,
        email=user_email,
        category=feedback_category.value,
        message=message.strip(),
        images=json.dumps(image_paths) if image_paths else None,
        status=FeedbackStatus.NEW.value,
    )
    db.add(feedback)
    await db.commit()
    # No refresh needed: the INSERT ... RETURNING already populated id and
    # created_at, and the session uses expire_on_commit=False so the values
    # stay loaded. Refreshing here would open a second transaction, which is
    # impossible when the caller's session is already inside a closed one.

    return FeedbackResponse(
        id=feedback.id,
        email=feedback.email,
        category=FeedbackCategory(feedback.category),
        message=feedback.message,
        images=json.loads(feedback.images) if feedback.images else None,
        status=FeedbackStatus(feedback.status),
        created_at=feedback.created_at,
    )
