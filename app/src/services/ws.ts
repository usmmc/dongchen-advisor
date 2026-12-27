import type {
  AssistantState,
  CloudPushEvent,
  CloudUpdateEvent,
  MemoryUpdatedEvent,
  ReminderEvent,
  SystemHealthResponse,
  TaskProgressEvent,
  VoiceDispatchWsEvent,
  WsConnectionStatus,
  WsEventEnvelope
} from '../types/dongchen';
import { WS_EVENTS_URL } from './api';

export interface DongchenSocketHandlers {
  onStatusChange?: (status: WsConnectionStatus) => void;
  onTelemetry?: (health: SystemHealthResponse, ts: string) => void;
  onReminder?: (reminder: ReminderEvent, ts: string) => void;
  onAssistantState?: (state: AssistantState, ts: string) => void;
  onSubtitle?: (text: string, ts: string) => void;
  onTaskProgress?: (event: TaskProgressEvent, ts: string) => void;
  onVoiceDispatch?: (event: VoiceDispatchWsEvent, ts: string) => void;
  onCloudUpdate?: (event: CloudUpdateEvent, ts: string) => void;
  onCloudPush?: (event: CloudPushEvent, ts: string) => void;
  onMemoryUpdated?: (event: MemoryUpdatedEvent, ts: string) => void;
  onMemoryTrainingUpdated?: (event: Record<string, unknown>, ts: string) => void;
}

const INITIAL_RETRY_MS = 1000;
const MAX_RETRY_MS = 15000;

export class DongchenEventSocket {
  private ws: WebSocket | null = null;
  private retryDelayMs = INITIAL_RETRY_MS;
  private retryTimer: number | null = null;
  private closedByClient = false;
  private readonly handlers: DongchenSocketHandlers;
  private readonly url: string;

  constructor(handlers: DongchenSocketHandlers, url = WS_EVENTS_URL) {
    this.handlers = handlers;
    this.url = url;
  }

  connect(): void {
    this.closedByClient = false;
    this.clearRetryTimer();
    this.openSocket('connecting');
  }

  disconnect(): void {
    this.closedByClient = true;
    this.clearRetryTimer();
    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      target.onopen = null;
      target.onmessage = null;
      target.onerror = null;
      target.onclose = null;
      if (
        target.readyState === WebSocket.OPEN ||
        target.readyState === WebSocket.CONNECTING
      ) {
        target.close();
      }
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private openSocket(initialStatus: WsConnectionStatus): void {
    if (this.closedByClient) return;
    this.handlers.onStatusChange?.(initialStatus);

    try {
      const socket = new WebSocket(this.url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.closedByClient || this.ws !== socket) return;
        this.retryDelayMs = INITIAL_RETRY_MS;
        this.handlers.onStatusChange?.('connected');
      };

      socket.onmessage = (event) => {
        if (this.closedByClient || this.ws !== socket) return;
        this.handleRawMessage(event.data);
      };

      socket.onerror = () => {
        // onclose always follows and schedules reconnect
      };

      socket.onclose = () => {
        if (this.closedByClient || this.ws !== socket) return;
        this.ws = null;
        this.scheduleReconnect();
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.closedByClient) return;
    this.handlers.onStatusChange?.('reconnecting');
    this.clearRetryTimer();
    const wait = this.retryDelayMs;
    this.retryDelayMs = Math.min(MAX_RETRY_MS, Math.round(this.retryDelayMs * 1.8));
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.openSocket('reconnecting');
    }, wait);
  }

  private handleRawMessage(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let envelope: WsEventEnvelope;
    try {
      envelope = JSON.parse(raw) as WsEventEnvelope;
    } catch {
      return;
    }

    switch (envelope.type) {
      case 'telemetry':
        if (envelope.payload && typeof envelope.payload === 'object') {
          this.handlers.onTelemetry?.(
            envelope.payload as SystemHealthResponse,
            envelope.ts
          );
        }
        break;
      case 'reminder':
        if (envelope.payload && typeof envelope.payload === 'object') {
          this.handlers.onReminder?.(envelope.payload as ReminderEvent, envelope.ts);
        }
        break;
      case 'assistant_state': {
        const payload = envelope.payload as { state?: AssistantState } | AssistantState;
        const state = typeof payload === 'string' ? payload : payload?.state;
        if (
          state === 'idle' ||
          state === 'listening' ||
          state === 'thinking' ||
          state === 'speaking'
        ) {
          this.handlers.onAssistantState?.(state, envelope.ts);
        }
        break;
      }
      case 'subtitle': {
        const payload = envelope.payload as { text?: string } | string;
        const text = typeof payload === 'string' ? payload : payload?.text;
        if (typeof text === 'string' && text.trim()) {
          this.handlers.onSubtitle?.(text, envelope.ts);
        }
        break;
      }
      case 'task_progress': {
        if (envelope.payload && typeof envelope.payload === 'object') {
          const payload = envelope.payload as Partial<TaskProgressEvent>;
          if (payload.task_id && payload.status) {
            this.handlers.onTaskProgress?.(
              {
                task_id: payload.task_id,
                status: payload.status,
                message: payload.message ?? payload.status
              },
              envelope.ts
            );
          }
        }
        break;
      }
      case 'voice_dispatch': {
        if (envelope.payload && typeof envelope.payload === 'object') {
          const payload = envelope.payload as VoiceDispatchWsEvent;
          if (payload.event) {
            this.handlers.onVoiceDispatch?.(payload, envelope.ts);
          }
        }
        break;
      }
      case 'cloud_update': {
        if (envelope.payload && typeof envelope.payload === 'object') {
          const payload = envelope.payload as CloudUpdateEvent;
          if (payload.version) {
            this.handlers.onCloudUpdate?.(payload, envelope.ts);
          }
        }
        break;
      }
      case 'cloud_push': {
        if (envelope.payload && typeof envelope.payload === 'object') {
          const payload = envelope.payload as CloudPushEvent;
          if (payload.message) {
            this.handlers.onCloudPush?.(payload, envelope.ts);
          }
        }
        break;
      }
      case 'memory_updated': {
        const payload =
          envelope.payload && typeof envelope.payload === 'object'
            ? (envelope.payload as MemoryUpdatedEvent)
            : {};
        this.handlers.onMemoryUpdated?.(payload, envelope.ts);
        break;
      }
      case 'memory_training_updated': {
        const payload =
          envelope.payload && typeof envelope.payload === 'object'
            ? (envelope.payload as Record<string, unknown>)
            : {};
        this.handlers.onMemoryTrainingUpdated?.(payload, envelope.ts);
        break;
      }
      default:
        break;
    }
  }
}
