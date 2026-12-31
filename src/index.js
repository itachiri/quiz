const userKey = (document.getElementById('input-api-key')?.value || '').trim();
const model = 'gemini-3-flash-preview';

const apiUrl = userKey
  ? `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(userKey)}`
  : `/api/gemini?model=${encodeURIComponent(model)}`;

const res = await fetch(apiUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});
