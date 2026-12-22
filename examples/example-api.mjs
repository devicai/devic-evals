const base = process.env.EVALS_API_URL ?? 'http://127.0.0.1:3100/api/v1';
const headers = JSON.parse(process.env.EVALS_EXTENSION_HEADERS || '{}');
export async function api(path, body, extra) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: {
      ...headers,
      'content-type': 'application/json',
      ...(process.env.EVALS_API_KEY ? { 'x-api-key': process.env.EVALS_API_KEY } : {}),
      ...extra,
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw Error(path + ' returned ' + res.status);
  return res.json();
}
