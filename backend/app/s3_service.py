import json
import os
from typing import Any

import boto3
from botocore.exceptions import ClientError
from dotenv import load_dotenv

load_dotenv()

AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
S3_BUCKET = os.getenv("S3_BUCKET_NAME", "")

s3_client = boto3.client("s3", region_name=AWS_REGION)


def _require_bucket() -> str:
    if not S3_BUCKET:
        raise RuntimeError("S3_BUCKET_NAME is not set in backend/.env")
    return S3_BUCKET


def upload_file(local_path: str, s3_key: str, content_type: str) -> str:
    bucket = _require_bucket()
    s3_client.upload_file(
        local_path,
        bucket,
        s3_key,
        ExtraArgs={"ContentType": content_type},
    )
    return s3_key


def save_recipe_json(recipe_id: str, payload: dict[str, Any]) -> str:
    bucket = _require_bucket()
    key = f"recipes/{recipe_id}.json"
    s3_client.put_object(
        Bucket=bucket,
        Key=key,
        Body=json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8"),
        ContentType="application/json",
    )
    return key


def get_recipe_json(recipe_id: str) -> dict[str, Any] | None:
    bucket = _require_bucket()
    key = f"recipes/{recipe_id}.json"
    try:
        obj = s3_client.get_object(Bucket=bucket, Key=key)
        return json.loads(obj["Body"].read().decode("utf-8"))
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("NoSuchKey", "404"):
            return None
        raise


def list_recipes() -> list[dict[str, Any]]:
    bucket = _require_bucket()
    resp = s3_client.list_objects_v2(Bucket=bucket, Prefix="recipes/")
    summaries: list[dict[str, Any]] = []

    for item in resp.get("Contents", []):
        key = item["Key"]
        if not key.endswith(".json"):
            continue
        recipe_id = key.removeprefix("recipes/").removesuffix(".json")
        data = get_recipe_json(recipe_id)
        if not data:
            continue
        summaries.append(
            {
                "recipe_id": recipe_id,
                "dish_name": data.get("dish_name", "Untitled Dish"),
                "prep_time_minutes": data.get("prep_time_minutes", 0),
                "step_count": len(data.get("steps", [])),
            }
        )
    return summaries


def get_presigned_url(s3_key: str, expires_in: int = 3600) -> str:
    bucket = _require_bucket()
    return s3_client.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": s3_key},
        ExpiresIn=expires_in,
    )