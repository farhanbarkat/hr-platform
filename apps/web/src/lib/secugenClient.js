const SERVICES = [
  'https://localhost:8000',
  'https://127.0.0.1:8000',
  'https://localhost:8443',
  'http://127.0.0.1:4499',
];

const READER_SETUP_MESSAGE = [
  'Laptop fingerprint reader is not reachable.',
  'This screen works only with a SecuGen USB reader and the SecuGen WebAPI service on this same computer.',
  'Install the reader driver and WebAPI from https://webapi.secugen.com/, plug in the SecuGen reader, then open https://localhost:8000 once and accept the certificate.',
  'The built-in Windows Hello fingerprint sensor cannot send a finger image to this page.',
].join(' ');

const parseServiceResponse = async (response) => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The fingerprint service returned an unexpected response.');
  }
};

async function postToService(path, body) {
  let lastError = null;
  for (const base of SERVICES) {
    try {
      const response = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (!response.ok) {
        lastError = new Error(`Fingerprint service responded with ${response.status}.`);
        continue;
      }
      return parseServiceResponse(response);
    } catch (error) {
      lastError = error;
    }
  }
  const detail = lastError?.message ? ` (${lastError.message})` : '';
  throw new Error(`${READER_SETUP_MESSAGE}${detail}`);
}

export async function probeFingerprintReader() {
  for (const base of SERVICES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const response = await fetch(base, { method: 'GET', signal: controller.signal });
      clearTimeout(timer);
      if (response.ok || response.status === 404 || response.status === 405) {
        return { ready: true, service: base };
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return { ready: false, service: null, message: READER_SETUP_MESSAGE };
}

export async function captureFingerprint() {
  const payload = await postToService(
    '/SGIFPCapture',
    'Timeout=10000&Quality=50&templateFormat=ISO'
  );
  if (Number(payload.ErrorCode) !== 0 || !payload.TemplateBase64) {
    throw new Error(payload.ErrorMessage || `Fingerprint capture failed (code ${payload.ErrorCode ?? 'unknown'}).`);
  }
  return {
    template: payload.TemplateBase64,
    imageBase64: payload.BMPBase64 || '',
    imageMime: 'image/bmp',
    quality: payload.ImageQuality ?? null,
  };
}

export async function matchFingerprint(capturedTemplate, enrolledTemplate) {
  const body = new URLSearchParams({
    Template1: capturedTemplate,
    Template2: enrolledTemplate,
    TemplateFormat: 'ISO',
  });
  const payload = await postToService('/SGIMatchScore', body.toString());
  if (Number(payload.ErrorCode) !== 0) {
    throw new Error(payload.ErrorMessage || 'Fingerprint match failed.');
  }
  return Number(payload.MatchingScore || 0);
}

export async function bestFingerprintMatch(capturedTemplate, enrolledTemplates) {
  let best = 0;
  for (const enrolled of enrolledTemplates) {
    const score = await matchFingerprint(capturedTemplate, enrolled.template);
    if (score > best) best = score;
  }
  return best;
}
