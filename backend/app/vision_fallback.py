import json
import os
import subprocess
import tempfile
from pathlib import Path
from PIL import Image
from google import genai
from google.genai import types


def get_video_duration(video_path: str) -> float:
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        video_path,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return float(result.stdout.strip())


def sample_frames(video_path: str, num_frames: int = 8) -> list[tuple[float, str]]:
    """Extracts evenly spaced JPEG frames and returns [(timestamp_sec, path), ...]."""
    duration = get_video_duration(video_path)
    tmp_dir = Path(tempfile.mkdtemp(prefix="andaaz_vision_"))
    frames = []

    for i in range(num_frames):
        # Avoid exact 0s and exact end frame
        ts = round(((i + 0.5) / num_frames) * duration, 1)
        out_path = tmp_dir / f"frame_{i:02d}.jpg"
        subprocess.run(
            [
                "ffmpeg", "-y", "-ss", str(ts),
                "-i", video_path,
                "-frames:v", "1", "-q:v", "3",
                str(out_path),
            ],
            capture_output=True,
            check=True,
        )
        frames.append((ts, str(out_path)))

    return frames


def extract_recipe_from_frames(video_path: str) -> dict:
    """Fallback for silent or music-only cooking videos using Gemini Vision."""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not set in environment.")

    duration = round(get_video_duration(video_path), 1)
    sampled = sample_frames(video_path, num_frames=8)

    prompt = f"""
You are a culinary AI analyzing a silent or music-only Indian cooking video (total duration: {duration} seconds).
Below are {len(sampled)} evenly spaced keyframes with their exact timestamps.

Infer the recipe strictly from the visuals and return ONLY valid JSON matching this exact structure:
{{
  "dish_name": "string",
  "prep_time_minutes": 20,
  "servings": 2,
  "ingredients": ["1 cup milk", "2 tsp sugar"],
  "steps": [
    {{
      "step_number": 1,
      "start_sec": 0,
      "end_sec": 8,
      "instruction_en": "Clear English step instruction",
      "hinglish_cue": "Visual cue — inferred silently (no spoken audio)",
      "visual_cue": "What is visibly happening in the pan/bowl",
      "inferred_measurements": ["1 cup milk"]
    }}
  ]
}}

Rules:
- Ensure step timestamps cover the cooking actions accurately between 0 and {duration} seconds without overlapping.
- Keep hinglish_cue short and natural (e.g., "Silent reel — visual step").
- Return raw JSON only, no markdown code fences.
"""

    contents = [prompt]
    for ts, path in sampled:
        contents.append(f"Keyframe at {ts}s:")
        contents.append(Image.open(path))

    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model="gemini-3.8-flash",
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.2,
        ),
    )

    return json.loads(response.text)