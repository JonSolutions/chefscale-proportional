// In development, requests are forwarded to the backend via the "proxy"
// entry in package.json, so relative paths reach it correctly regardless
// of whether the page itself is being viewed through a host/port the
// browser can otherwise reach directly (e.g. a preview environment that
// only exposes the frontend's own origin). REACT_APP_API_BASE remains
// available as an explicit override for anyone who does need to point at
// a different backend origin.
const API_BASE = process.env.REACT_APP_API_BASE || '';

async function request(path, options) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json().catch(() => null);
  }

  if (!res.ok || data === null) {
    const message = (data && data.error) || `Request to ${path} failed with ${res.status}`;
    throw new Error(message);
  }
  return data;
}

export function getRecipes() {
  return request('/api/recipes');
}

export function createRecipe(name) {
  return request('/api/recipes', { method: 'POST', body: JSON.stringify({ name }) });
}

export function deleteRecipe(id) {
  return request(`/api/recipes/${id}`, { method: 'DELETE' });
}

export function getArchivedRecipes() {
  return request('/api/recipes/archived');
}

export function restoreRecipe(id) {
  return request(`/api/recipes/${id}/restore`, { method: 'POST' });
}

export function mergeRecipes(targetId, sourceId) {
  return request(`/api/recipes/${targetId}/merge`, { method: 'POST', body: JSON.stringify({ sourceId }) });
}

export function duplicateRecipe(id) {
  return request(`/api/recipes/${id}/duplicate`, { method: 'POST' });
}

export function addIngredient(id, payload) {
  return request(`/api/recipes/${id}/ingredients`, { method: 'POST', body: JSON.stringify(payload) });
}

export function removeIngredient(recipeId, ingredientId) {
  return request(`/api/recipes/${recipeId}/ingredients/${ingredientId}`, { method: 'DELETE' });
}

export function renameIngredient(recipeId, ingredientId, name) {
  return request(`/api/recipes/${recipeId}/ingredients/${ingredientId}`, {
    method: 'PUT',
    body: JSON.stringify({ name })
  });
}

export function toggleSystem(id) {
  return request(`/api/recipes/${id}/system`, { method: 'PUT' });
}
