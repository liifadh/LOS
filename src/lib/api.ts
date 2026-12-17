// src/lib/api.ts
import { auth } from './firebase.ts';

let inMemoryAuthToken: string | null = null;

export function setSessionToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getSessionToken(): string | null {
  return inMemoryAuthToken;
}

export function setCustomDevToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getCustomDevToken(): string | null {
  return inMemoryAuthToken;
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = getSessionToken();
  if (token) {
    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
  }

  const currentUser = auth.currentUser;
  if (currentUser) {
    const idToken = await currentUser.getIdToken();
    return {
      'Authorization': `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
  }

  return {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
}

export async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const response = await fetch(endpoint, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...headers,
      ...(options.headers || {}),
    },
  });

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    const errorBody = isJson
      ? await response.json().catch(() => ({ error: response.statusText }))
      : { error: `Server mengembalikan respons ${response.status} yang tidak valid.` };
    const error: any = new Error(errorBody.error || errorBody.message || 'Request failed');
    error.status = response.status;
    error.code = errorBody.code;
    error.details = errorBody;
    throw error;
  }

  if (!isJson) {
    throw new Error('Respons server tidak berformat JSON yang valid. Muat ulang halaman atau hubungi administrator.');
  }

  return response.json();
}
