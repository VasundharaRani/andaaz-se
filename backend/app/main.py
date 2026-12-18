import shutil
import tempfile
import uuid
from pathlib import Path

from fastapi import FastAPI,File,HTTPException,UploadFile
from fastapi.middleware.cors import CORSMiddleware
from app.vision_fallback import extract_recipe_from_frames
from app.pipeline import extract_keyframe,extract_recipe,transcribe_video
from app.s3_service import (
    get_presigned_url,
    get_recipe_json,
    list_recipes,
    save_recipe_json,
    upload_file,
)
from app.schemas import RecipeResponse,RecipeSummary,StructuredRecipe

app = FastAPI(title="Andaaz Se API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def _hydrate_urls(recipe_id: str, recipe_data: dict) -> RecipeResponse:
    """Attaches fresh presigned S3 URLs for the video and each step thumbnail."""
    video_url = get_presigned_url(f"videos/{recipe_id}.mp4")
    steps = recipe_data.get("steps", [])
    for step in steps:
        thumb_key = step.get("thumbnail_key")
        if thumb_key:
            step["thumbnail_url"] = get_presigned_url(thumb_key)
    recipe = StructuredRecipe(**recipe_data)
    return RecipeResponse(recipe_id=recipe_id, video_url=video_url, recipe=recipe)

@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "andaaz-se"}


@app.get("/api/recipes", response_model=list[RecipeSummary])
def get_all_recipes() -> list[RecipeSummary]:
    return [RecipeSummary(**item) for item in list_recipes()]


@app.get("/api/recipes/{recipe_id}", response_model=RecipeResponse)
def get_recipe(recipe_id: str) -> RecipeResponse:
    data = get_recipe_json(recipe_id)
    if not data:
        raise HTTPException(status_code=404, detail="Recipe not found")
    return _hydrate_urls(recipe_id, data)

COOKING_KEYWORDS = {
    "add", "mix", "boil", "fry", "cook", "heat", "pour", "stir", "chop", "cut",
    "peel", "grate", "cup", "spoon", "tbsp", "tsp", "salt", "namak", "tel", "oil",
    "ghee", "butter", "milk", "doodh", "water", "paani", "masala", "sugar", "cheeni",
    "minute", "min", "flame", "gas", "pan", "kadai", "daal", "daalo", "dalo",
    "karo", "lo", "pakao", "bhoon", "thoda", "swad",
}

@app.post("/api/recipes/analyze", response_model=RecipeResponse)
async def analyze_video(file: UploadFile = File(...)) -> RecipeResponse:
    if not file.filename or not file.filename.lower().endswith((".mp4", ".mov", ".mkv", ".webm")):
        raise HTTPException(status_code=400, detail="Please upload a valid video file (.mp4, .mov, .mkv, .webm).")

    recipe_id = uuid.uuid4().hex[:12]

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_video = Path(tmp_dir) / f"{recipe_id}.mp4"
        with tmp_video.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        # 1. Upload raw video to S3
        video_key = f"videos/{recipe_id}.mp4"
        upload_file(str(tmp_video), video_key, content_type=file.content_type or "video/mp4")

        # 2. Transcribe with faster-whisper
        _, transcript = transcribe_video(str(tmp_video))
        transcript_text = transcript.strip()
        word_count = len(transcript_text.split())

        # 3. Extract structured recipe (Vision fallback if silent/music-only)
        if word_count<15:
            print(
                f"[Andaaz Se] Silent or non-recipe audio ({word_count} words). "
                "Switching to Gemini Vision fallback..."
            )
            structured_recipe = extract_recipe_from_frames(str(tmp_video))
        else:
            structured_recipe = extract_recipe(transcript)
            if not structured_recipe.steps:
                print("[Andaaz Se] Non-recipe transcript (e.g., song lyrics). Switching to Gemini Vision fallback...")
                structured_recipe = extract_recipe_from_frames(str(tmp_video))

        recipe_dict = (
            structured_recipe.model_dump()
            if hasattr(structured_recipe, "model_dump")
            else structured_recipe
        )

        # 4. Extract midpoint keyframe thumbnail per step and upload to S3
        for step in recipe_dict["steps"]:
            mid_sec = (step["start_sec"] + step["end_sec"]) / 2.0
            local_thumb = Path(tmp_dir) / f"step_{step['step_number']}.jpg"
            if extract_keyframe(str(tmp_video), mid_sec, str(local_thumb)):
                thumb_key = f"frames/{recipe_id}_step_{step['step_number']}.jpg"
                upload_file(str(local_thumb), thumb_key, content_type="image/jpeg")
                step["thumbnail_key"] = thumb_key

        # 5. Save structured recipe JSON to S3
        save_recipe_json(recipe_id, recipe_dict)

        return _hydrate_urls(recipe_id, recipe_dict)