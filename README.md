# Andaaz Se 

**Turn Hinglish and silent cooking reels into structured, step-by-step recipes you can actually cook from.**

Built solo for **WeMakeDevs AWS Winter Hacks 2026**.

**Live Demo:** https://andaaz-se.duckdns.org *(Use Chrome/Edge for voice control)*

## The Problem
Following Indian cooking reels in the kitchen is frustrating:
- Recipes switch between **Hindi, Hinglish, and English** with fast cuts and intro/outro chatter.
- Quantities are almost always *"andaaz"* (*thoda sa*, *swaad anusaar*, *ek chutki*).
- Plenty of trending reels are **music-only or silent**, so transcript-only tools completely miss them.

## How It Works
**Andaaz Se** uses a **dual-mode multimodal pipeline** backed by **AWS S3**:
1. **Local Transcription:** Uploaded videos are transcribed with `faster-whisper` (`small`, `int8`).
2. **Structured Extraction (Audio Path):** Narrated recipes go to a **Strands Agent** (`extract_recipe`) that standardizes *"andaaz"* quantities, keeps 1-to-1 Romanised Hinglish cues, and adds visual cues with exact timestamps.
3. **Automatic Vision Fallback:** If a video is silent, sparse (`< 15` words), or contains non-recipe song lyrics (empty `steps` returned), the backend automatically samples keyframes via `ffmpeg` and runs **Gemini Vision** (`vision_fallback.py`) to extract the recipe visually.
4. **Cloud Persistence:** Videos, step midpoint thumbnails, and validated JSON recipes are stored in **AWS S3** and served via presigned URLs.

## Features
- **Interactive Chapter Bar:** Skips intro/outro chatter and lets you click any step to jump straight to that timestamp.
- **Synced Captions (`Hinglish | EN`):** Live caption bar below the player showing 1-to-1 Romanised Hinglish cues or clean English instructions.
- **Ingredient Scaler & Prep Tracker:** Scale quantities (`1× / 2× / 4×`), check off prepped ingredients with a progress bar, and copy the shopping list in one click.
- **Hands-Free Cook Mode + Voice Control:** Distraction-free step-by-step modal with browser-native Web Speech API support—say *"Next" / "Aage"*, *"Back" / "Peeche"*, or *"Close"* (Chrome/Edge).
- **Export JSON:** Download the schema-validated `StructuredRecipe` object directly.

## Tech Stack
- **Frontend:** React (Vite), Lucide Icons, Web Speech API
- **Backend:** FastAPI, Pydantic, `faster-whisper`, `ffmpeg`, Strands Agents, `google-genai`
- **Cloud & Deployment:** AWS S3 (`boto3` + presigned URLs), AWS EC2 (Ubuntu 24.04), IAM Role for S3 auth, Nginx, Certbot (HTTPS via DuckDNS)

## Engineering Notes / What Broke & How I Fixed It
- **Brittle keyword fallbacks:** Checking for words like *"salt"* or *"pan"* failed on Devanagari Hindi transcripts and song lyrics. Replaced it with word-count (`< 15` words) and empty-steps validation before triggering Vision fallback.
- **Initial S3 seek lag:** Newly uploaded videos buffered briefly when jumping between timestamps. Added `preload="auto"` and keyed the `<video>` element by `recipe_id` for clean switching.

## Local Setup

### Backend
> **Prerequisite:** Install `ffmpeg` on your system first (e.g., `sudo apt install -y ffmpeg` on Ubuntu/Debian).
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# Add S3_BUCKET_NAME, GEMINI_API_KEY, and AWS credentials (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) to .env
uvicorn app.main:app --reload
```

*Note on AWS Authentication:* For local runs, provide `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` in `backend/.env`. On EC2 deployment, omit static keys and attach an IAM role (`AmazonS3FullAccess`) to the instance instead.

### Frontend
```bash
cd frontend
npm install
npm run dev
```

## API Endpoints
- `GET /api/recipes` — List saved recipes from S3
- `GET /api/recipes/{recipe_id}` — Fetch recipe JSON with presigned S3 video & thumbnail URLs
- `POST /api/recipes/analyze` — Upload and process a cooking video (audio or vision fallback)