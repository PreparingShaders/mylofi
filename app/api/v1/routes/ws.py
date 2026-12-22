import json
import logging

from app.db.session import async_session_maker
from app.ws.manager import get_websocket_user, manager
from fastapi import (
    APIRouter,
    WebSocket,
    WebSocketDisconnect,
)

router = APIRouter()
logger = logging.getLogger(__name__)

WS_CLOSE_UNAUTHORIZED = 4001
WS_CLOSE_TOO_MANY = 4008
MAX_WS_CONNECTIONS_PER_USER = 5


# ===== WebSocket =====
@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """Live channel for background-analysis updates.

    The socket only carries notifications - "meal 42 is analysed" - and never
    data the REST endpoints do not also serve. A client that loses the socket
    therefore falls back to polling the meal status and misses nothing, which
    is why the handshake is deliberately cheap and the ping/pong exchange is
    the only traffic it expects.

    Authentication uses the same HttpOnly `access_token` cookie as REST: the
    browser attaches it to the same-origin handshake automatically, so the
    long-lived access token never appears in a URL, proxy log or browser
    history.
    """
    token = websocket.cookies.get("access_token") or ""
    # Authenticate with a short-lived session: a request-scoped DB dependency
    # would keep a pool connection occupied for the whole lifetime of the
    # socket, so ~30 open sockets could exhaust the pool for the entire API.
    async with async_session_maker() as db:
        user_id = await get_websocket_user(websocket, db, token) if token else None
    if not user_id:
        # Accepted first, closed second: a browser can only report a close
        # code when the handshake succeeded, and 4001 tells the client that
        # retrying with this token is pointless.
        await websocket.accept()
        await websocket.close(code=WS_CLOSE_UNAUTHORIZED, reason="Invalid or expired token")
        return

    if manager.connection_count(user_id) >= MAX_WS_CONNECTIONS_PER_USER:
        await websocket.accept()
        await websocket.close(code=WS_CLOSE_TOO_MANY, reason="Too many connections")
        return

    await manager.connect(websocket, user_id)
    try:
        while True:
            data = await websocket.receive_text()
            try:
                msg = json.loads(data)
            except (json.JSONDecodeError, TypeError):
                continue

            msg_type = msg.get("type") if isinstance(msg, dict) else None
            if msg_type == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
            elif msg_type == "pong":
                # Answer to the server's own keepalive - nothing to do.
                continue
    except WebSocketDisconnect:
        logger.debug("[WS] Client disconnected (user_id=%s)", user_id)
    except Exception:
        logger.exception("[WS] Connection error (user_id=%s)", user_id)
    finally:
        manager.disconnect(websocket)
