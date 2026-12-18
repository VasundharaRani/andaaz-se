import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChefHat,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  Loader2,
  Play,
  Upload,
  Users,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Mic,
  MicOff,
  UtensilsCrossed,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8000";

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function scaleIngredient(text, factor) {
  if (factor === 1) return text;
  const match = text.match(/^(\d+\s*\/\s*\d+|\d+(?:\.\d+)?)\s*(.*)$/);
  if (!match) return text;

  const rawNum = match[1];
  const rest = match[2];
  let value = 0;

  if (rawNum.includes("/")) {
    const [num, den] = rawNum.split("/").map((n) => parseFloat(n.trim()));
    if (!den) return text;
    value = num / den;
  } else {
    value = parseFloat(rawNum);
  }

  const scaled = value * factor;
  const formatted = Number.isInteger(scaled)
    ? String(scaled)
    : scaled.toFixed(2).replace(/\.?0+$/, "");

  return `${formatted} ${rest}`;
}

export default function App() {
  const [summaries, setSummaries] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [activeData, setActiveData] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingRecipe, setLoadingRecipe] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const [currentTime, setCurrentTime] = useState(0);
  const [captionLang, setCaptionLang] = useState("hinglish");
  const [scaleFactor, setScaleFactor] = useState(1);
  const [checkedItems, setCheckedItems] = useState({});
  const [copied, setCopied] = useState(false);

  const [cookModeOpen, setCookModeOpen] = useState(false);
  const [cookStepIdx, setCookStepIdx] = useState(0);
  const [voiceActive, setVoiceActive] = useState(false);

  const videoRef = useRef(null);
  const fileInputRef = useRef(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef(null);

  const [videoDuration, setVideoDuration] = useState(0);
  const stepRefs = useRef({});

  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const currentSummary = summaries.find((s) => s.recipe_id === selectedId);

  async function fetchRecipeList(selectAfter = true) {
    setLoadingList(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/recipes`);
      if (!res.ok) throw new Error("Failed to load recipes from S3.");
      const list = await res.json();
      setSummaries(list);
      if (selectAfter && list.length > 0 && !selectedId) {
        setSelectedId(list[0].recipe_id);
      }
    } catch (err) {
      setError(err.message || "Could not connect to backend API.");
    } finally {
      setLoadingList(false);
    }
  }

  async function fetchRecipeById(id) {
    if (!id) return;
    setLoadingRecipe(true);
    setError("");
    setCheckedItems({});
    setScaleFactor(1);
    setCurrentTime(0);
    setCookStepIdx(0);
    try {
      const res = await fetch(`${API_BASE}/api/recipes/${id}`);
      if (!res.ok) throw new Error("Recipe not found.");
      const data = await res.json();
      setActiveData(data);
    } catch (err) {
      setError(err.message || "Failed to fetch recipe details.");
    } finally {
      setLoadingRecipe(false);
    }
  }

  useEffect(() => {
    fetchRecipeList(true);
  }, []);

  useEffect(() => {
    if (selectedId) {
      fetchRecipeById(selectedId);
    }
  }, [selectedId]);

  const steps = activeData?.recipe?.steps || [];

  const activeStepIndex = useMemo(() => {
    if (!steps.length) return -1;
    return steps.findIndex(
      (s) => currentTime >= s.start_sec && currentTime < s.end_sec
    );
  }, [steps, currentTime]);

  const activeStep = activeStepIndex >= 0 ? steps[activeStepIndex] : null;

  // Smoothly scroll the active step card into view as the video plays
  useEffect(() => {
    if (!activeStep || cookModeOpen) return;
    const el = stepRefs.current[activeStep.step_number];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activeStep?.step_number, cookModeOpen]);

  // Hands-free voice control inside Cook Mode (Chrome / Edge)
  useEffect(() => {
    if (!cookModeOpen || !voiceActive) return;

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = "en-IN";

    recognition.onresult = (event) => {
      const cmd = event.results[event.results.length - 1][0].transcript
        .trim()
        .toLowerCase();

      if (cmd.includes("next") || cmd.includes("aage")) {
        setCookStepIdx((i) => Math.min(i + 1, steps.length - 1));
      } else if (
        cmd.includes("back") ||
        cmd.includes("previous") ||
        cmd.includes("peeche")
      ) {
        setCookStepIdx((i) => Math.max(i - 1, 0));
      } else if (cmd.includes("exit") || cmd.includes("close")) {
        closeCookMode();
        setVoiceActive(false);
      }
    };

    recognition.onerror = () => setVoiceActive(false);
    recognition.start();

    return () => {
      recognition.stop();
    };
  }, [cookModeOpen, voiceActive, steps.length]);

  // Compute ingredient prep progress (using your actual state names)
  const totalIngredients = activeData?.recipe?.ingredients?.length || 0;
  const checkedCount = Object.values(checkedItems).filter(Boolean).length;
  const prepPercent =
    totalIngredients > 0 ? Math.round((checkedCount / totalIngredients) * 100) : 0;

  // Fallback video duration from the final step if metadata hasn't loaded yet
  const effectiveDuration =
    videoDuration || (steps.length > 0 ? steps[steps.length - 1].end_sec : 0);

  const isBeforeFirstStep =
    steps.length > 0 && currentTime < steps[0].start_sec;
  const isAfterLastStep =
    steps.length > 0 && currentTime >= steps[steps.length - 1].end_sec;
  const nextStep =
    !activeStep && !isBeforeFirstStep && !isAfterLastStep
      ? steps.find((s) => s.start_sec > currentTime)
      : null;

  const scaledIngredients = useMemo(() => {
    const raw = activeData?.recipe?.ingredients || [];
    return raw.map((item) => scaleIngredient(item, scaleFactor));
  }, [activeData, scaleFactor]);

  function handleSeek(sec) {
    if (!videoRef.current) return;
    videoRef.current.currentTime = sec;
    videoRef.current.play().catch(() => {});
  }

  async function handleUploadFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError("");
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`${API_BASE}/api/recipes/analyze`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || "Upload failed.");
      }
      const data = await res.json();
      setActiveData(data);
      setSelectedId(data.recipe_id);
      await fetchRecipeList(false);
    } catch (err) {
      setError(err.message || "Failed to analyze video.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  function handleCopyShoppingList() {
    if (!scaledIngredients.length) return;
    const text = `${activeData.recipe.dish_name} (${
      activeData.recipe.servings * scaleFactor
    } servings)\n\n${scaledIngredients.map((i) => `- ${i}`).join("\n")}`;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  function handleExportJson() {
    if (!activeData) return;
    const blob = new Blob([JSON.stringify(activeData.recipe, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeData.recipe.dish_name
      .toLowerCase()
      .replace(/\s+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleIngredient(idx) {
    setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }

  function closeCookMode() {
    setCookModeOpen(false);
    setVoiceActive(false);
  }

  const cookStep = steps[cookStepIdx];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1>Andaaz Se</h1>
            <p>Turn Hinglish cooking videos into step-by-step recipes</p>
          </div>

          <div className="topbar-actions">
          {summaries.length > 0 && (
              <div className="custom-dropdown" ref={dropdownRef}>
                <button
                  type="button"
                  className={`dropdown-trigger ${menuOpen ? "open" : ""}`}
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={menuOpen}
                >
                  <UtensilsCrossed size={15} className="dropdown-icon" />
                  <span className="dropdown-label">
                    {currentSummary
                      ? currentSummary.dish_name
                      : "Select recipe"}
                  </span>
                  {currentSummary && (
                    <span className="dropdown-count">
                      {currentSummary.step_count} steps
                    </span>
                  )}
                  <ChevronDown
                    size={15}
                    className={`dropdown-chevron ${menuOpen ? "rotated" : ""}`}
                  />
                </button>

                {menuOpen && (
                  <div className="dropdown-menu" role="listbox">
                    <div className="dropdown-menu-header">Saved Recipes</div>
                    {summaries.map((item) => {
                      const isActive = item.recipe_id === selectedId;
                      return (
                        <button
                          key={item.recipe_id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`dropdown-item ${isActive ? "active" : ""}`}
                          onClick={() => {
                            setSelectedId(item.recipe_id);
                            setMenuOpen(false);
                          }}
                        >
                          <div className="dropdown-item-text">
                            <span className="dropdown-item-title">
                              {item.dish_name}
                            </span>
                            <span className="dropdown-item-sub">
                              {item.step_count} steps
                            </span>
                          </div>
                          {isActive && <Check size={15} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
              onChange={handleUploadFile}
              style={{ display: "none" }}
            />
            <button
              className="btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? (
                <Loader2 size={16} className="spin" />
              ) : (
                <Upload size={16} />
              )}
              {uploading ? "Analyzing…" : "Upload Video"}
            </button>
          </div>
        </div>
      </header>

      {uploading && (
        <div className="status-banner info">
          <Loader2 size={16} className="spin" />
          Uploading to Amazon S3, transcribing Hinglish audio, extracting
          keyframes & structured steps…
        </div>
      )}

      {error && (
        <div className="status-banner error">
          <span>{error}</span>
        </div>
      )}

      {!activeData && !loadingList && !loadingRecipe && (
        <div className="card empty-state">
          <h2>No recipes yet</h2>
          <p>
            Upload a short Hinglish cooking video (.mp4) to extract standardized
            measurements, Romanised cues, and S3 keyframe snapshots.
          </p>
          <button
            className="btn btn-primary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={16} /> Upload Cooking Video
          </button>
        </div>
      )}

      {activeData && (
        <main className="workspace">
          {/* Left: Video Player + Live EN/Hinglish Caption Bar */}
          <section className="card video-column">
            <video
              key={activeData.recipe_id}
              ref={videoRef}
              className="video-player"
              src={activeData.video_url}
              controls
              preload="auto"
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration || 0)}
            />
            {effectiveDuration > 0 && steps.length > 0 && (
              <div className="chapter-bar" aria-label="Recipe video chapters">
                <div className="chapter-track">
                  {/* Skipped intro segment */}
                  {steps[0].start_sec > 0.5 && (
                    <button
                      type="button"
                      className="chapter-segment intro"
                      style={{
                        width: `${(steps[0].start_sec / effectiveDuration) * 100}%`,
                      }}
                      title={`Intro (00:00 – ${formatTime(steps[0].start_sec)})`}
                      onClick={() => handleSeek(0)}
                    />
                  )}

                  {/* Clickable step segments */}
                  {steps.map((step) => {
                    const segWidth = Math.max(
                      ((step.end_sec - step.start_sec) / effectiveDuration) * 100,
                      2
                    );
                    const isActive = activeStep?.step_number === step.step_number;
                    const isPast = currentTime >= step.end_sec;
                    return (
                      <button
                        key={step.step_number}
                        type="button"
                        className={`chapter-segment step ${isActive ? "active" : ""} ${
                          isPast ? "past" : ""
                        }`}
                        style={{ width: `${segWidth}%` }}
                        title={`Step ${step.step_number}: ${formatTime(
                          step.start_sec
                        )} – ${formatTime(step.end_sec)}`}
                        onClick={() => handleSeek(step.start_sec)}
                      >
                        <span className="chapter-tooltip">S{step.step_number}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="chapter-legend">
                  <span className="legend-dot intro" /> Intro skipped
                  <span className="legend-dot step" /> Steps 1–{steps.length} (click to jump)
                </div>
              </div>
            )}
            <div className="caption-bar">
              <div className="caption-header">
                <span className="caption-label">
                  {activeStep
                    ? `Now Cooking · Step ${activeStep.step_number}`
                    : isBeforeFirstStep
                      ? "Intro"
                      : isAfterLastStep
                        ? "Outro"
                        : "Non-recipe chatter"}
                </span>
                <div className="lang-toggle">
                  <button
                    className={captionLang === "hinglish" ? "active" : ""}
                    onClick={() => setCaptionLang("hinglish")}
                  >
                    Hinglish
                  </button>
                  <button
                    className={captionLang === "en" ? "active" : ""}
                    onClick={() => setCaptionLang("en")}
                  >
                    EN
                  </button>
                </div>
              </div>

              <p className="caption-text">
                {activeStep ? (
                  captionLang === "hinglish" ? (
                    `“${activeStep.hinglish_cue}”`
                  ) : (
                    activeStep.instruction_en
                  )
                ) : isBeforeFirstStep ? (
                  <>
                    Intro skipped —{" "}
                    <button
                      type="button"
                      className="inline-seek-btn"
                      onClick={() => handleSeek(steps[0].start_sec)}
                    >
                      Step 1 begins at {formatTime(steps[0].start_sec)}
                    </button>
                    .
                  </>
                ) : nextStep ? (
                  <>
                    Skipped brief chatter —{" "}
                    <button
                      type="button"
                      className="inline-seek-btn"
                      onClick={() => handleSeek(nextStep.start_sec)}
                    >
                      Step {nextStep.step_number} begins at{" "}
                      {formatTime(nextStep.start_sec)}
                    </button>
                    .
                  </>
                ) : isAfterLastStep ? (
                  "Recipe complete — outro chatter skipped."
                ) : (
                  "Press play to follow along step by step."
                )}
              </p>

              <div className="caption-meta">
                {formatTime(currentTime)} · Stored on AWS S3
              </div>
            </div>
          </section>

          {/* Right: Structured Recipe Workspace */}
          <section className="recipe-column">
            <div className="card">
              <div className="recipe-header">
                <div>
                  <h2 className="recipe-title">
                    {activeData.recipe.dish_name}
                  </h2>
                  <div className="recipe-meta">
                    <span>
                      <Clock size={14} /> {activeData.recipe.prep_time_minutes}{" "}
                      mins
                    </span>
                    <span>
                      <Users size={14} />{" "}
                      {activeData.recipe.servings * scaleFactor} servings
                    </span>
                  </div>
                </div>
                <div className="header-actions">
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      setCookStepIdx(Math.max(0, activeStepIndex));
                      setCookModeOpen(true);
                    }}
                  >
                    <ChefHat size={16} /> Cook Mode
                  </button>
                  <button
                    className="btn btn-secondary"
                    onClick={handleExportJson}
                  >
                    <Download size={16} /> Export JSON
                  </button>
                </div>
              </div>

              <div className="ingredients-section">
                <div className="section-top">
                  <h3>Ingredients ({scaledIngredients.length})</h3>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <div className="scaler" aria-label="Serving scaler">
                      {[1, 2, 4].map((f) => (
                        <button
                          key={f}
                          className={scaleFactor === f ? "active" : ""}
                          onClick={() => setScaleFactor(f)}
                        >
                          {f}×
                        </button>
                      ))}
                    </div>
                    <button
                      className="btn btn-secondary"
                      onClick={handleCopyShoppingList}
                    >
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                      {copied ? "Copied!" : "Copy List"}
                    </button>
                  </div>
                </div>
                <div className="prep-progress">
                  <div className="prep-progress-track">
                    <div
                      className="prep-progress-fill"
                      style={{ width: `${prepPercent}%` }}
                    />
                  </div>
                  <span className="prep-progress-text">
                    {checkedCount} of {totalIngredients} prepped
                  </span>
                </div>      
                <ul className="ingredients-grid">
                  {scaledIngredients.map((item, idx) => (
                    <li
                      key={idx}
                      className={`ingredient-item ${
                        checkedItems[idx] ? "checked" : ""
                      }`}
                      onClick={() => toggleIngredient(idx)}
                    >
                      <input
                        type="checkbox"
                        checked={!!checkedItems[idx]}
                        onChange={() => {}}
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="timeline-list">
              {steps.map((step, idx) => {
                const isActive = idx === activeStepIndex;
                const isPast = currentTime >= step.end_sec;

                return (
                  <div
                    key={step.step_number}
                    className={`timeline-item ${isActive ? "active" : ""} ${
                      isPast ? "past" : ""
                    }`}
                    ref={(el) => {
                      stepRefs.current[step.step_number] = el;
                    }}
                  >
                    <div className="timeline-rail" aria-hidden="true">
                      <span className="timeline-node">{step.step_number}</span>
                      <span className="timeline-line" />
                    </div>

                    <article
                      className={`card step-card ${isActive ? "active" : ""}`}
                      onClick={() => handleSeek(step.start_sec)}
                    >
                      {step.thumbnail_url ? (
                        <img
                          className="step-thumb"
                          src={step.thumbnail_url}
                          alt={`Step ${step.step_number}`}
                        />
                      ) : (
                        <div className="step-thumb" />
                      )}

                      <div className="step-content">
                        <div className="step-top">
                          <span className="step-badge">
                            Step {step.step_number}
                          </span>
                          <span className="timestamp-pill">
                            <Play size={11} /> {formatTime(step.start_sec)} →{" "}
                            {formatTime(step.end_sec)}
                          </span>
                        </div>

                        <p className="step-instruction">{step.instruction_en}</p>

                        {step.visual_cue && (
                          <div className="visual-cue">
                            <Eye size={14} />
                            <span>{step.visual_cue}</span>
                          </div>
                        )}

                        <div className="andaaz-row">
                          <span className="hinglish-pill">
                            “{step.hinglish_cue}”
                          </span>
                          {step.inferred_measurements?.map((m, i) => (
                            <span key={i} className="measure-pill">
                              {m}
                            </span>
                          ))}
                        </div>
                      </div>
                    </article>
                  </div>
                );
              })}
            </div>
          </section>
        </main>
      )}

      {/* Hands-Free Cook Mode Modal */}
      {cookModeOpen && cookStep && (
        <div className="cook-overlay" onClick={() => closeCookMode()}>
          <div className="cook-card" onClick={(e) => e.stopPropagation()}>
            <div className="cook-header">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ChefHat size={18} color="#c85527" />
                <strong>
                  Cook Mode · Step {cookStep.step_number} of {steps.length}
                </strong>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className={`btn ${voiceActive ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setVoiceActive((v) => !v)}
                >
                  {voiceActive ? <Mic size={16} /> : <MicOff size={16} />}
                  {voiceActive ? "Listening…" : "Voice"}
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    closeCookMode()
                  }}
                >
                  <X size={16} /> Close
                </button>
              </div>
            </div>
            <div className="cook-progress-track">
              <div
                className="cook-progress-fill"
                style={{
                  width: `${((cookStepIdx + 1) / steps.length) * 100}%`,
                }}
              />
            </div>

            <div className="cook-body">
              {cookStep.thumbnail_url && (
                <img
                  className="cook-thumb"
                  src={cookStep.thumbnail_url}
                  alt={`Cook mode step ${cookStep.step_number}`}
                />
              )}
              <div>
                <span className="timestamp-pill">
                  {formatTime(cookStep.start_sec)} →{" "}
                  {formatTime(cookStep.end_sec)}
                </span>
                <p className="cook-instruction">{cookStep.instruction_en}</p>
                {cookStep.visual_cue && (
                  <div className="visual-cue" style={{ marginBottom: 10 }}>
                    <Eye size={14} />
                    <span>{cookStep.visual_cue}</span>
                  </div>
                )}
                <div className="andaaz-row">
                  <span className="hinglish-pill">
                    “{cookStep.hinglish_cue}”
                  </span>
                  {cookStep.inferred_measurements?.map((m, i) => (
                    <span key={i} className="measure-pill">
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="cook-footer">
              <button
                className="btn btn-secondary"
                disabled={cookStepIdx === 0}
                onClick={() => setCookStepIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft size={16} /> Previous
              </button>
              <button
                className="btn btn-primary"
                disabled={cookStepIdx === steps.length - 1}
                onClick={() =>
                  setCookStepIdx((i) => Math.min(steps.length - 1, i + 1))
                }
              >
                Next <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}