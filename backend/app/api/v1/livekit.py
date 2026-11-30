from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.dependencies import get_current_user_id, get_user_repository
from app.core.response import error_response, success_response
from app.repositories.user_repository import UserRepository
from app.schemas.common import ErrorResponse, SuccessResponse
from app.schemas.livekit import LiveKitOptionsResponse, LiveKitTokenResponse
from app.services import livekit_service

router = APIRouter(tags=["livekit"])


@router.post(
    "/token",
    responses={200: {"model": SuccessResponse[LiveKitTokenResponse]}, 404: {"model": ErrorResponse}},
)
async def create_livekit_token(
    preemptive_generation: bool = True,
    llm_model: str | None = None,
    tts_provider: str | None = None,
    stt_provider: str | None = None,
    turn_detector: str | None = None,
    user_id: str = Depends(get_current_user_id),
    user_repo: UserRepository = Depends(get_user_repository),
) -> JSONResponse:
    user = await user_repo.get_by_id(user_id)
    if user is None:
        return error_response(404, "USER_NOT_FOUND", "User not found")
    # Allowlist: these values select server-side models/providers.
    await livekit_service.refresh_live_llm_models()
    if llm_model is not None and llm_model not in settings.llm_choices:
        return error_response(400, "INVALID_LLM_MODEL", "Unknown LLM model")
    if tts_provider is not None and tts_provider not in settings.tts_providers:
        return error_response(400, "INVALID_TTS_PROVIDER", "TTS provider is unknown or not configured")
    if stt_provider is not None and stt_provider not in settings.stt_providers:
        return error_response(400, "INVALID_STT_PROVIDER", "STT provider is unknown or not configured")
    if turn_detector is not None and turn_detector not in settings.turn_detectors:
        return error_response(400, "INVALID_TURN_DETECTOR", "Unknown turn detector")
    token, room = livekit_service.mint_token(
        user_id, user.email, preemptive_generation, llm_model, tts_provider, stt_provider, turn_detector
    )
    return success_response(LiveKitTokenResponse(token=token, url=settings.LIVEKIT_URL, room=room).model_dump())


@router.get("/options", responses={200: {"model": SuccessResponse[LiveKitOptionsResponse]}})
async def get_livekit_options(_user_id: str = Depends(get_current_user_id)) -> JSONResponse:
    await livekit_service.refresh_live_llm_models()
    return success_response(
        LiveKitOptionsResponse(
            llm_models=settings.llm_choices,
            tts_providers=settings.tts_providers,
            default_tts_provider=settings.TTS_PROVIDER,
            stt_providers=settings.stt_providers,
            default_stt_provider=settings.STT_PROVIDER,
            turn_detectors=settings.turn_detectors,
            default_turn_detector=settings.TURN_DETECTOR,
        ).model_dump()
    )
