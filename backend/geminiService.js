const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

function extractResponseText(payload) {
  return (payload?.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || '')
    .join('')
    .trim();
}

async function generateGeminiDiagnostic({
  question,
  machine,
  telemetry,
  baselineDiagnosis,
  baselineRecommendation,
  modelVersion
}) {
  if (!GEMINI_API_KEY) return null;

  const evidence = {
    machine: {
      id: machine?.id || null,
      name: machine?.name || 'Unknown machine',
      ratedRpm: machine?.ratedRpm ?? null,
      ratedCurrent: machine?.ratedCurrent ?? null
    },
    telemetry: {
      rpm: telemetry?.rpm ?? null,
      vibrationRms: telemetry?.vibrationRms ?? null,
      kurtosis: telemetry?.kurtosis ?? null,
      crestFactor: telemetry?.crestFactor ?? null,
      temperature: telemetry?.temperature ?? null,
      current: telemetry?.current ?? null,
      isoZone: telemetry?.isoZone ?? null,
      status: telemetry?.status ?? null,
      sourceType: telemetry?.sourceType ?? null
    },
    deterministicModel: modelVersion || 'rule-based-fallback',
    baselineDiagnosis,
    baselineRecommendation
  };

  const prompt = [
    'You are NexusTwin AI, an industrial rotating-machinery diagnostic assistant.',
    'Analyze only the supplied machine evidence. Do not invent measurements, sensor history, standards clauses, or confirmed faults.',
    'Treat statistical anomalies and suspected causes as hypotheses, not confirmed failures.',
    'Never recommend bypassing, disabling, or overriding a safety relay or protective interlock.',
    'If evidence is insufficient or telemetry is stale/simulated, say so clearly and recommend safe inspection or data collection.',
    'Do not issue machine-control commands. Give advisory guidance only.',
    'Return only JSON with keys: diagnosis (string), suspectedCause (string), recommendation (string), confidence (number from 0 to 1), evidenceSummary (string), limitations (string).',
    'User question: ' + String(question || 'Explain the current machine condition').slice(0, 1000),
    'Grounded machine evidence: ' + JSON.stringify(evidence)
  ].join('\n\n');

  try {
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(GEMINI_MODEL) + ':generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': GEMINI_API_KEY
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
            maxOutputTokens: 700
          }
        }),
        signal: AbortSignal.timeout(10000)
      }
    );

    if (!response.ok) {
      console.warn('[Gemini] Diagnostic request failed with HTTP', response.status);
      return null;
    }

    const payload = await response.json();
    const raw = extractResponseText(payload);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed.diagnosis !== 'string' ||
      typeof parsed.recommendation !== 'string' ||
      typeof parsed.confidence !== 'number'
    ) return null;

    return {
      provider: 'gemini',
      model: GEMINI_MODEL,
      diagnosis: parsed.diagnosis.slice(0, 3000),
      suspectedCause: typeof parsed.suspectedCause === 'string' ? parsed.suspectedCause.slice(0, 1000) : '',
      recommendation: parsed.recommendation.slice(0, 2000),
      confidence: Math.max(0, Math.min(1, parsed.confidence)),
      evidenceSummary: typeof parsed.evidenceSummary === 'string' ? parsed.evidenceSummary.slice(0, 1500) : '',
      limitations: typeof parsed.limitations === 'string' ? parsed.limitations.slice(0, 1500) : ''
    };
  } catch (error) {
    console.warn('[Gemini] Diagnostic unavailable:', error.name || 'request_error');
    return null;
  }
}

module.exports = {
  isGeminiConfigured: () => Boolean(GEMINI_API_KEY),
  generateGeminiDiagnostic
};
