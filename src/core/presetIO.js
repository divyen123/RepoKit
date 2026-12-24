const PRESET_FORMAT = 'repokit-agent-presets';
const PRESET_VERSION = 1;

function cleanStringArray(arr, maxItems = 60, maxLen = 80) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const val = String(item ?? '').trim().slice(0, maxLen);
    if (!val || seen.has(val)) continue;
    seen.add(val);
    out.push(val);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeAgentPreset(raw, fallbackId = null) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = String(raw.name ?? '').trim().slice(0, 60);
  if (!name) return null;

  const id = String(raw.id || fallbackId || `preset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).slice(0, 80);

  return {
    id,
    name,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    selectedStacks: cleanStringArray(raw.selectedStacks),
    selectedScriptNames: cleanStringArray(raw.selectedScriptNames),
    selectedRules: cleanStringArray(raw.selectedRules),
    selectedGuardrails: cleanStringArray(raw.selectedGuardrails),
    customCommands: String(raw.customCommands ?? '').slice(0, 4000),
    customNotes: String(raw.customNotes ?? '').slice(0, 12000),
  };
}

export function exportAgentPresetsJson(presets) {
  const clean = (presets || []).map((p) => sanitizeAgentPreset(p)).filter(Boolean);
  return JSON.stringify(
    {
      format: PRESET_FORMAT,
      version: PRESET_VERSION,
      presets: clean,
    },
    null,
    2,
  );
}

export function parseAgentPresetsJson(rawJson) {
  if (!rawJson || !String(rawJson).trim()) {
    return { presets: [], error: 'Preset file is empty.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return { presets: [], error: `Invalid preset JSON: ${err?.message || 'parse error'}` };
  }

  let rawList = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.presets)) {
    rawList = parsed.presets;
  } else if (parsed && typeof parsed === 'object' && typeof parsed.name === 'string') {
    rawList = [parsed];
  } else {
    return {
      presets: [],
      error: 'Expected a RepoKit presets bundle ({ presets: [...] }) or a single preset object.',
    };
  }

  const presets = rawList.map((item) => sanitizeAgentPreset(item)).filter(Boolean);
  if (presets.length === 0) {
    return { presets: [], error: 'No valid AGENTS.md presets found in JSON.' };
  }

  return { presets, error: null };
}

export function mergeAgentPresets(existing, incoming) {
  const map = new Map();
  for (const item of existing || []) {
    const clean = sanitizeAgentPreset(item);
    if (clean) map.set(clean.name.toLowerCase(), clean);
  }
  for (const item of incoming || []) {
    const clean = sanitizeAgentPreset(item);
    if (clean) map.set(clean.name.toLowerCase(), clean);
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}
