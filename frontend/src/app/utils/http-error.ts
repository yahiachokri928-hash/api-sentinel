import { HttpErrorResponse } from '@angular/common/http';

export function extractHttpError(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const payload = err.error as
      | { error?: string; details?: Array<{ message?: string }> }
      | null;
    if (payload?.details && payload.details.length > 0 && payload.details[0].message) {
      return payload.details[0].message;
    }
    if (payload?.error) {
      return payload.error;
    }
    if (err.status === 0) {
      return 'Cannot reach backend API (is port 5000 running?)';
    }
  }
  return fallback;
}
