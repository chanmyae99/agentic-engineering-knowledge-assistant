from collections.abc import Awaitable, Callable

from openai import AsyncOpenAI


DeltaSink = Callable[[str], Awaitable[None]]


class LLMClient:
    """Client for generating grounded responses."""

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4.1-mini",
    ) -> None:
        self._client = AsyncOpenAI(
            api_key=api_key,
        )
        self._model = model

    async def generate(
        self,
        prompt: str,
        on_delta: DeltaSink | None = None,
    ) -> str:
        if on_delta is not None:
            parts = []
            async with self._client.responses.stream(model=self._model, input=prompt) as stream:
                async for event in stream:
                    if event.type == "response.output_text.delta":
                        parts.append(event.delta)
                        await on_delta(event.delta)
                final = await stream.get_final_response()
                if final.status != "completed":
                    raise RuntimeError("Answer generation was interrupted")
            return "".join(parts).strip()

        response = await self._client.responses.create(
            model=self._model,
            input=prompt,
        )

        return response.output_text.strip()
