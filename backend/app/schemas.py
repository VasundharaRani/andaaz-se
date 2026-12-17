from pydantic import BaseModel, Field

class RecipeStep(BaseModel):
    step_number: int = Field(description="Sequential 1-based step number.")
    start_sec: float = Field(description="Start timestamp in seconds from the transcript.")
    end_sec: float = Field(description="End timestamp in seconds from the transcript.")
    instruction_en: str = Field(
        description="Complete, clear English cooking instruction for a first-timer."
    )
    hinglish_cue: str = Field(
        description="A sentence-for-sentence Romanised Hinglish (Latin script, NOT Devanagari) "
            "equivalent of `instruction_en`. Must contain the exact same number of actions "
            "and ingredients as `instruction_en`—never summarize or drop a clause."
    )
    visual_cue: str = Field(
        default="",
        description="What the dish or ingredients should look/smell/feel like before moving on, or empty string if not applicable.",
    )
    inferred_measurements: list[str] = Field(
        default_factory=list,
        description="Explicit numeric quantities/units inferred from vague cues (e.g., '2 tbsp ghee', '1 kg carrots'). Empty list if the step has no quantity.",
    )
    duration_seconds: int | None = Field(
        default=None,
        description="Optional active cooking/simmering time in seconds for a Cook Mode timer, or null if instant.",
    )
    thumbnail_url: str | None = Field(
        default=None,
        description="Populated by the backend with a presigned S3 URL for this step's keyframe.",
    )


class StructuredRecipe(BaseModel):
    dish_name: str = Field(description="Name of the dish in English/Hinglish (e.g., 'Gajar ka Halwa').")
    prep_time_minutes: int = Field(description="Estimated total prep and cook time in minutes.")
    servings: int = Field(default=4, description="Default number of servings.")
    ingredients: list[str] = Field(
        description="Deduplicated list of normalized ingredients with standardized quantities (e.g., '1 kg fresh carrots', '2 tbsp ghee')."
    )
    steps: list[RecipeStep] = Field(
        description="Chronological cooking steps. Exclude intro hooks, greetings, and outro chatter."
    )


class RecipeResponse(BaseModel):
    recipe_id: str
    video_url: str
    recipe: StructuredRecipe


class RecipeSummary(BaseModel):
    recipe_id: str
    dish_name: str
    prep_time_minutes: int
    step_count: int