import { API_URL } from './api';

export async function votingApi(path = '', method = 'GET', body) {
  const token = localStorage.getItem('bridge_token');
  const response = await fetch(`${API_URL}/voting${path}`, {
    signal: AbortSignal.timeout(15000),
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error?.message || 'Voting request failed');
  return json.data;
}
