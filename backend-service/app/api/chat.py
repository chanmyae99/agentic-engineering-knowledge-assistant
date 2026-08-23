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

from typing import Annotated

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
