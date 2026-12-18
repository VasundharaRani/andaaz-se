import os
import subprocess
from pathlib import Path

from dotenv import load_dotenv
from faster_whisper import WhisperModel
from strands import Agent
from strands.models.gemini import GeminiModel

from app.schemas import StructuredRecipe

load_dotenv()

WHISPER_MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "small")
GEMINI_MODEL_ID = os.getenv("GEMINI_MODEL_ID", "gemini-3.5-flash-lite")

_whisper_model: WhisperModel | None = None


def get_whisper_model() -> WhisperModel:
    global _whisper_model
    if _whisper_model is None:
        _whisper_model = WhisperModel(
            WHISPER_MODEL_SIZE,
            device="cpu",
            compute_type="int8",
        )
    return _whisper_model


def transcribe_video(video_path: str) -> tuple[str, str]:
    """Returns (detected_language, formatted_timestamped_transcript)."""
    model = get_whisper_model()
    segments, info = model.transcribe(
        video_path,
        beam_size=5,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
        condition_on_previous_text=False,
    )

    lines: list[str] = []
    for seg in segments:
        text = seg.text.strip()
        if text:
            lines.append(f"[{seg.start:.1f}s - {seg.end:.1f}s] {text}")

    transcript = "\n".join(lines)
    print("\n--- RAW TRANSCRIPT ---\n", transcript, "\n----------------------\n")
    return info.language or "hi", transcript


def extract_recipe(transcript: str) -> StructuredRecipe:
    """Runs the Strands Agent with GeminiModel to produce a validated StructuredRecipe."""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set in backend/.env")

    gemini_model = GeminiModel(
        client_args={"api_key": api_key},
        model_id=GEMINI_MODEL_ID,
    )

    system_prompt = (
        "You are Andaaz Se, an expert Indian home-cooking assistant. "
        "Convert the timestamped Hindi/Hinglish cooking video transcript into a clean, "
        "chronological StructuredRecipe.\n"
        "Rules:\n"
        "1. Skip ONLY pure intro hooks, greetings, likes/subscribes, and sign-off chatter. NEVER drop the final cooking or garnishing action (e.g., adding dry fruits, nuts, coriander, cardamom, or serving tips)—always keep it as the final step even if the cook says 'ready hai' right after.\n"
        "2. For every step, write `hinglish_cue` as a direct 1-to-1 Romanised Hinglish mirror of `instruction_en` (Latin script, NEVER Devanagari). Every single ingredient and action present in `instruction_en` MUST also appear in `hinglish_cue`.\n"
        "   Example:\n"
        "   - instruction_en: 'Peel the fresh carrots, grate them, and boil the milk on the side.'\n"
        "   - hinglish_cue: 'Fresh gajar ko peel karke grate kar lo, aur side mein milk ko boil hone rakh do.'\n"
        "3. Standardize vague 'andaaz' quantities (e.g., 'thoda sa', 'ek chutki', 'swaad anusaar') into concrete measurements in `inferred_measurements` and `ingredients`.\n"
        "4. Leave `inferred_measurements` as an empty list if a step has no quantity (e.g. just peeling or stirring).\n"
        "5. Include a brief, practical `visual_cue` explaining how the food should look before moving to the next step.\n"
        "6. Break the recipe into granular, single-stage steps (typically 4–6 steps for a short reel). Put prep, sautéing/cooking, adding key ingredients (like mawa, sugar, or cardamom powder), and final mixing/garnishing into separate chronological steps rather than merging them.\n"
        "7. Auto-correct obvious speech-to-text phonetic errors in Hindi/Hinglish (e.g., 'कादिम्म पाव्टर' = cardamom powder, 'मिल्क रडीूज' = milk reduces, 'गीख' = ghee)."
        "8. If the transcript contains ONLY song lyrics, background music hallucinations, or non-cooking chatter with no actual recipe instructions, return an empty `steps` list (`[]`) and an empty `ingredients` list (`[]`)."
    )

    agent = Agent(
        model=gemini_model,
        system_prompt=system_prompt,
    )

    result = agent(
        f"Extract the structured recipe from this transcript:\n\n{transcript}",
        structured_output_model=StructuredRecipe,
    )
    return result.structured_output


def extract_keyframe(video_path: str, timestamp_sec: float, output_path: str) -> bool:
    """Extracts a single lightweight JPEG frame at timestamp_sec using ffmpeg."""
    Path(output_path).parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-ss",
        f"{max(timestamp_sec, 0.0):.2f}",
        "-i",
        video_path,
        "-frames:v",
        "1",
        "-vf",
        "scale=640:-2",
        "-q:v",
        "4",
        output_path,
    ]
    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return res.returncode == 0 and Path(output_path).exists()