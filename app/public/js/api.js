/** Small fetch wrapper: JSON in, JSON out, errors as { error } */
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return res.ok ? data : { error: data.error ?? `Request failed (${res.status})` };
}
