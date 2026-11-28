let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(fn: UnauthorizedHandler | null): void {
  onUnauthorized = fn;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(path, { ...options, headers });
  if (res.status === 401 && authToken) {
    onUnauthorized?.();
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.code);
  }
  return data as T;
}

// Offline Fault Drafts (non-sensitive draft fields only; auth token stays in memory)
const DRAFT_KEY = 'biotrack_offline_fault_drafts';

export interface OfflineFaultDraft {
  localId: string;
  equipment_id: number;
  equipment_label: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  description: string;
  created_at: string;
}

export function getOfflineFaultDrafts(): OfflineFaultDraft[] {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineFaultDraft(draft: OfflineFaultDraft): void {
  const current = getOfflineFaultDrafts();
  current.push(draft);
  localStorage.setItem(DRAFT_KEY, JSON.stringify(current));
}

export function removeOfflineFaultDraft(localId: string): void {
  const current = getOfflineFaultDrafts().filter((d) => d.localId !== localId);
  localStorage.setItem(DRAFT_KEY, JSON.stringify(current));
}
