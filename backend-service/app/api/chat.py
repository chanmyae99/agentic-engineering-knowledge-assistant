"""
Chat API router for the Engineering Knowledge Assistant.

This module exposes the POST /chat endpoint used by the frontend.
It acts as the API/controller layer between the client and AgentService.

Responsibilities:
- Validate incoming chat requests using ChatRequest.
- Obtain AgentService through FastAPI dependency injection.
- Delegate question processing to AgentService.
- Return a structured AgentResponse.
- Convert application-level exceptions into appropriate HTTP responses.

The actual RAG, retrieval, routing, and web-search logic is intentionally
kept outside this API layer and handled by AgentService.
"""

from __future__ import annotations

import hashlib
import fitz
import asyncio
import json
import logging
from io import BytesIO
from PIL import Image, UnidentifiedImageError
from contextlib import suppress
from uuid import UUID
from typing import Annotated

from fastapi.responses import Response, StreamingResponse
from app.core.container import ServiceContainer
from app.api.dependencies import get_service_container

from fastapi import APIRouter, Depends, HTTPException, status

from app.agent.agent_service import AgentService
from app.agent.exceptions import AgentError, EmptyQuestionError
from app.agent.models import AgentResponse
from app.api.dependencies import get_agent_service
from app.schemas.chat import ChatRequest


# ---------------------------------------------------------------------------
# Router configuration
# ---------------------------------------------------------------------------
# All endpoints defined in this module are grouped under the /chat prefix.
# The "Chat" tag is used to organize the endpoint in FastAPI Swagger docs.
router = APIRouter(
    prefix="/chat",
    tags=["Chat"],
)


@router.post(
    "",
    response_model=AgentResponse,
    status_code=status.HTTP_200_OK,
    summary="Ask the engineering knowledge assistant",
)
async def chat(
    request: ChatRequest,
    agent_service: Annotated[
        AgentService,
        Depends(get_agent_service),
    ],
) -> AgentResponse:
    """
    Process a user question through the Engineering Knowledge Assistant.

    FastAPI validates the incoming JSON request against ``ChatRequest``.
    ``AgentService`` is supplied through dependency injection using
    ``get_agent_service`` rather than being instantiated directly here.

    The endpoint delegates the actual AI workflow to ``AgentService.answer()``,
    which determines whether the response should use internal RAG or the
    web-search fallback.

    Args:
        request:
            Validated request containing the user's question.

        agent_service:
            Shared AgentService instance injected by FastAPI.

    Returns:
        AgentResponse:
            Structured response containing the generated answer and associated
            routing/source information.

    Raises:
        HTTPException:
            422 if the submitted question is empty.
            500 if the agent workflow encounters an application-level error.
    """

    try:
        # Delegate the AI workflow to the service layer.
        # The API layer does not contain retrieval or RAG business logic.
        return await agent_service.answer(
            question=request.question,
        )

    except EmptyQuestionError as exc:
        # The request format is valid, but the question itself is invalid.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    except AgentError as exc:
        # Convert known agent-processing failures into an HTTP 500 response.
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc


@router.post("/stream")
async def stream_chat(
    request: ChatRequest,
    agent_service: Annotated[AgentService, Depends(get_agent_service)],
):
    async def events():
        queue = asyncio.Queue(maxsize=32)

        async def send_delta(text: str):
            await queue.put({"type": "delta", "text": text})

        async def generate():
            try:
                reply = await agent_service.answer(request.question, on_delta=send_delta)
                payload = {
                    "answer": reply.answer,
                    "sources": [source.model_dump() for source in reply.sources],
                    "images": [
                        image.model_dump(include={"image_id", "caption", "document_name", "page"})
                        for image in reply.images
                    ],
                }
                await queue.put({"type": "done", "reply": payload})
            except Exception:
                logging.getLogger(__name__).exception("Chat generation failed")
                await queue.put({"type": "error", "message": "Answer generation was interrupted. Please try again."})

        task = asyncio.create_task(generate())
        try:
            while True:
                event = await queue.get()
                yield json.dumps(event) + "\n"
                if event["type"] != "delta":
                    break
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    return StreamingResponse(events(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@router.get("/images/{image_id}")
def get_chat_image(
    image_id: UUID,
    container: Annotated[ServiceContainer, Depends(get_service_container)],
):
    if container.blob_storage is None:
        raise HTTPException(404, "Document images are disabled")
    record = container.image_repository.get_blob_location(image_id)
    if not record:
        raise HTTPException(404, "Image not found")
    try:
        data = container.blob_storage.download_blob(record["image_container"], record["image_blob_name"])
    except FileNotFoundError:
        # Ingestion keeps the original PDF and the embedded image reference.
        xref = record["xref"]
        page = record["page_number"]
        if not page or not str(xref).isdigit() or not record["source_blob_name"].lower().endswith(".pdf"):
            raise HTTPException(404, "The extracted image is missing from storage")
        try:
            source = container.blob_storage.download_blob(record["source_container"], record["source_blob_name"])
        except FileNotFoundError:
            raise HTTPException(404, "The extracted image and source PDF are missing")
        if record["checksum"] and hashlib.sha256(source).hexdigest() != record["checksum"]:
            raise HTTPException(409, "The source PDF has changed since indexing")
        with fitz.open(stream=source, filetype="pdf") as pdf:
            if not 1 <= page <= len(pdf) or int(xref) not in {item[0] for item in pdf[page - 1].get_images()}:
                raise HTTPException(404, "Embedded image missing from the cited page")
            data = pdf.extract_image(int(xref))["image"]
    # Older ingestion records can have generic or missing content types.
    try:
        with Image.open(BytesIO(data)) as preview:
            mime_type = Image.MIME.get(preview.format)
            if mime_type not in {"image/jpeg", "image/png", "image/webp", "image/gif"}:
                converted = BytesIO()
                preview.convert("RGBA").save(converted, format="PNG")
                data = converted.getvalue()
                mime_type = "image/png"
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(415, "Stored file cannot be rendered as an image")
    return Response(data, media_type=mime_type,
                    headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"})
