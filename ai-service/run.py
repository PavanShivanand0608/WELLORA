from __future__ import annotations

import os

import uvicorn


if __name__ == "__main__":
    host = os.getenv("PNWMS_AI_HOST", "127.0.0.1")
    port_value = os.getenv("PNWMS_AI_PORT", "8001")
    try:
        port = int(port_value)
    except ValueError as error:
        raise SystemExit("PNWMS_AI_PORT must be an integer.") from error
    if not 1 <= port <= 65535:
        raise SystemExit("PNWMS_AI_PORT must be between 1 and 65535.")
    uvicorn.run("app.main:app", host=host, port=port, reload=False)
