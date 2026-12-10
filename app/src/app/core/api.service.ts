import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { SessionStore } from './session.store';

/** Error with the server's message and optional machine code (e.g. PASS_EXPIRED). */
export class ApiError extends Error {
  constructor(message: string, public status = 0, public code?: string) {
    super(message);
  }
}

/** Thin promise-based wrapper around the REST API. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private session = inject(SessionStore);
  readonly baseUrl = environment.apiUrl;
  /** Fires when the server says this login was replaced by a login on another phone. */
  readonly sessionReplaced$ = new Subject<void>();

  private headers(): HttpHeaders {
    const token = this.session.token();
    return new HttpHeaders(token ? { Authorization: `Bearer ${token}` } : {});
  }

  private async run<T>(obs: Promise<T>): Promise<T> {
    try {
      return await obs;
    } catch (e) {
      if (e instanceof HttpErrorResponse) {
        const msg = e.error?.error || (e.status === 0 ? 'No internet / server unreachable' : e.message);
        if (e.status === 401 && e.error?.code === 'SESSION_REPLACED') this.sessionReplaced$.next();
        throw new ApiError(msg, e.status, e.error?.code);
      }
      throw e;
    }
  }

  get<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== '') p = p.set(k, String(v));
    return this.run(firstValueFrom(this.http.get<T>(this.baseUrl + path, { headers: this.headers(), params: p })));
  }

  post<T>(path: string, body: unknown = {}): Promise<T> {
    return this.run(firstValueFrom(this.http.post<T>(this.baseUrl + path, body, { headers: this.headers() })));
  }

  put<T>(path: string, body: unknown = {}): Promise<T> {
    return this.run(firstValueFrom(this.http.put<T>(this.baseUrl + path, body, { headers: this.headers() })));
  }

  patch<T>(path: string, body: unknown = {}): Promise<T> {
    return this.run(firstValueFrom(this.http.patch<T>(this.baseUrl + path, body, { headers: this.headers() })));
  }

  delete<T>(path: string): Promise<T> {
    return this.run(firstValueFrom(this.http.delete<T>(this.baseUrl + path, { headers: this.headers() })));
  }

  /** Authenticated image (e.g. my uploaded document) as an object URL for <img src>. */
  async blobUrl(path: string): Promise<string> {
    const blob = await this.run(firstValueFrom(this.http.get(this.baseUrl + path, { headers: this.headers(), responseType: 'blob' })));
    return URL.createObjectURL(blob);
  }
}
