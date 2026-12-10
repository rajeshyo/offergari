import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../environments/environment';
import { ApiError } from './api.service';

type Handler = (data: unknown) => void;

/** Single authenticated Socket.IO connection shared by the whole app. */
@Injectable({ providedIn: 'root' })
export class SocketService {
  private zone = inject(NgZone);
  private socket: Socket | null = null;
  /** Listeners survive socket re-creation (logout -> login). */
  private listeners = new Map<string, Set<Handler>>();
  readonly connected = signal(false);
  /** Fires after every (re)connect so pages can re-sync state over REST. */
  readonly reconnected$ = new Subject<void>();
  /** This account logged in on another phone: the server closed this connection. */
  readonly sessionReplaced$ = new Subject<void>();

  connect(token: string): void {
    if (this.socket) {
      this.socket.auth = { token };
      if (!this.socket.connected) this.socket.connect();
      return;
    }
    const s = io(environment.apiUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });
    s.on('connect', () =>
      this.zone.run(() => {
        this.connected.set(true);
        this.reconnected$.next();
      })
    );
    s.on('disconnect', () => this.zone.run(() => this.connected.set(false)));
    s.on('connect_error', (err: Error & { data?: { code?: string } }) => {
      console.warn('[socket]', err.message);
      if (err.data?.code === 'SESSION_REPLACED') this.zone.run(() => this.sessionReplaced$.next());
    });
    s.on('session_replaced', () => this.zone.run(() => this.sessionReplaced$.next()));
    for (const [event, set] of this.listeners) for (const h of set) s.on(event, h);
    this.socket = s;
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.connected.set(false);
  }

  /** Emit with acknowledgement; rejects with ApiError when the server replies ok:false. */
  emit<T = Record<string, unknown>>(event: string, payload: unknown, timeoutMs = 12000): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.socket?.connected) return reject(new ApiError('Connecting… please try again in a moment'));
      this.socket
        .timeout(timeoutMs)
        .emit(event, payload, (err: Error | null, res: { ok: boolean; error?: string; code?: string } & T) => {
          this.zone.run(() => {
            if (err) return reject(new ApiError('Network is slow, please try again'));
            if (!res?.ok) return reject(new ApiError(res?.error || 'Something went wrong', 400, res?.code));
            resolve(res);
          });
        });
    });
  }

  /** Listen to a server event as an Observable (unsubscribe removes the listener). */
  on<T>(event: string): Observable<T> {
    return new Observable<T>((sub) => {
      const handler: Handler = (data) => this.zone.run(() => sub.next(data as T));
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event)!.add(handler);
      this.socket?.on(event, handler);
      return () => {
        this.listeners.get(event)?.delete(handler);
        this.socket?.off(event, handler);
      };
    });
  }
}
