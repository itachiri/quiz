const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const PRIMARY_TIMEOUT_MS = 20000;
let ACTIVE_MODEL = null; // Loaded from /api/config (env.GEMINI_MODEL)

function updateModelBadge(modelName, isFallback = false) {
  const badge = document.getElementById("version-model-badge");
  if (!badge) return;
  const label = isFallback
    ? `${modelName} (fallback)`
    : `${modelName} (fallback: ${FALLBACK_MODEL})`;
  badge.textContent = `Versjon: 01.01.2027 23:17 • Modell: ${label}`;
}

function setLoadingModelText(text) {
  // Matches the loading status element next to the fairy
  const el =
    document.getElementById("loading-text") ||
    document.getElementById("loading-status") ||
    document.querySelector(".loading-text");
  if (el) el.textContent = text;
}

function clearAiError() {
  const box = document.getElementById("ai-error-box");
  if (box) {
    box.textContent = "";
    box.style.display = "none";
  }
}

async function loadActiveModelConfig() {
  try {
    const res = await fetch("/api/config", { method: "GET" });
    if (res.ok) {
      const data = await res.json();
      if (data.model) {
        ACTIVE_MODEL = data.model;
        updateModelBadge(ACTIVE_MODEL, false);
      }
    }
  } catch (_) {
    // Running locally without proxy; leave default badge text
  }
}

loadActiveModelConfig();

async function callGeminiWithFallback(requestBody, timeoutMs = PRIMARY_TIMEOUT_MS) {
  const primaryUrl = "/api/gemini";
  const fallbackUrl = `/api/gemini?model=${encodeURIComponent(FALLBACK_MODEL)}`;
  const primaryLabel = ACTIVE_MODEL || "GEMINI_MODEL";

  clearAiError();
  setLoadingModelText(`Henter spørsmål med ${primaryLabel}...`);

  const fetchWithTimeout = async (url, label) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
      const usedModel = res.headers.get("X-Gemini-Model") || label;
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`[${usedModel}] HTTP ${res.status}: ${errText}`);
      }
      return { data: await res.json(), model: usedModel };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const result = await fetchWithTimeout(primaryUrl, primaryLabel);
    ACTIVE_MODEL = result.model;
    updateModelBadge(result.model, false);
    return result.data;
  } catch (primaryErr) {
    // Log silently to console only — do NOT show #ai-error-box yet
    console.warn(`Primary model (${primaryLabel}) failed after ${timeoutMs / 1000}s:`, primaryErr);

    setLoadingModelText(`Bytter til ${FALLBACK_MODEL}...`);
    updateModelBadge(FALLBACK_MODEL, true);

    try {
      const fallbackResult = await fetchWithTimeout(fallbackUrl, FALLBACK_MODEL);
      updateModelBadge(FALLBACK_MODEL, true);
      return fallbackResult.data;
    } catch (fallbackErr) {
      // Only show error to the user if BOTH primary and fallback fail
      if (typeof showAiError === "function") {
        showAiError(
          `Kunne ikke hente spørsmål.\nPrimær (${primaryLabel}): ${primaryErr.message}\nFallback (${FALLBACK_MODEL}): ${fallbackErr.message}`
        );
      }
      throw fallbackErr;
    }
  }
}