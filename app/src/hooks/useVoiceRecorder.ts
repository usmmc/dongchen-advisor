import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadVoiceAsr } from '../services/api';

export interface VoiceRecorderNotice {
  level: 'info' | 'warn' | 'error';
  message: string;
  hint?: string | null;
}

export interface UseVoiceRecorderOptions {
  onTranscript: (text: string) => void;
  onStateChange?: (state: 'recording' | 'uploading' | 'idle') => void;
}

export interface VoiceRecorderState {
  isRecording: boolean;
  isUploading: boolean;
  notice: VoiceRecorderNotice | null;
  clearNotice: () => void;
  startRecording: () => Promise<boolean>;
  stopRecording: () => void;
}

const MIN_RECORDING_MS = 280;

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

export function useVoiceRecorder({
  onTranscript,
  onStateChange
}: UseVoiceRecorderOptions): VoiceRecorderState {
  const [isRecording, setIsRecording] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [notice, setNotice] = useState<VoiceRecorderNotice | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const stopRequestedBeforeReadyRef = useRef(false);

  const releaseStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // ignore cleanup errors
      }
      releaseStream();
    };
  }, [releaseStream]);

  const clearNotice = useCallback(() => setNotice(null), []);

  const startRecording = useCallback(async (): Promise<boolean> => {
    if (isRecording || isUploading) return false;
    setNotice(null);
    stopRequestedBeforeReadyRef.current = false;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setNotice({
        level: 'warn',
        message: '当前浏览器不支持录音接口，请直接输入文字告诉东辰。',
        hint: '建议使用最新 Edge / Chrome 通过 http://127.0.0.1:5173 访问。'
      });
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stopRequestedBeforeReadyRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = pickMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const duration = Date.now() - startedAtRef.current;
        const chunks = chunksRef.current;
        chunksRef.current = [];
        recorderRef.current = null;
        releaseStream();
        setIsRecording(false);

        if (duration < MIN_RECORDING_MS || chunks.length === 0) {
          setNotice({
            level: 'info',
            message: '按住说话时间太短，请按住麦克风或 Alt+Space 稍久一点再松手。'
          });
          onStateChange?.('idle');
          return;
        }

        const finalType = mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: finalType });
        const ext = finalType.includes('ogg') ? 'ogg' : 'webm';

        setIsUploading(true);
        onStateChange?.('uploading');
        try {
          const result = await uploadVoiceAsr(blob, `speech.${ext}`);
          if (result.ok) {
            const text = result.data.text.trim();
            if (text) {
              setNotice(null);
              onTranscript(text);
            } else {
              setNotice({
                level: 'info',
                message: '没有识别到清晰语音，请贴近麦克风再试一次，或直接打字。'
              });
            }
          } else {
            setNotice({
              level: result.error.code === 'empty_audio' ? 'info' : 'warn',
              message: result.error.message,
              hint: result.error.hint
            });
          }
        } catch {
          setNotice({
            level: 'error',
            message: '无法连接本地语音识别服务，请确认后端正在运行，或先直接打字。',
            hint: '后端地址：http://127.0.0.1:18765/api/voice/asr'
          });
        } finally {
          setIsUploading(false);
          onStateChange?.('idle');
        }
      };

      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      recorder.start();
      setIsRecording(true);
      onStateChange?.('recording');
      return true;
    } catch (err: unknown) {
      releaseStream();
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setNotice({
          level: 'warn',
          message: '麦克风权限被浏览器拒绝，暂时无法语音输入。',
          hint: '请点击地址栏左侧的站点权限图标允许麦克风，或直接打字告诉东辰。'
        });
      } else if (name === 'NotFoundError') {
        setNotice({
          level: 'warn',
          message: '未检测到可用的麦克风设备，可以直接打字告诉东辰。',
          hint: '请检查 Windows 声音输入设备是否已连接。'
        });
      } else {
        setNotice({
          level: 'error',
          message: '启动麦克风录音失败，可以先使用文字输入。',
          hint: err instanceof Error ? err.message : null
        });
      }
      onStateChange?.('idle');
      return false;
    }
  }, [isRecording, isUploading, onStateChange, onTranscript, releaseStream]);

  const stopRecording = useCallback(() => {
    stopRequestedBeforeReadyRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        releaseStream();
        setIsRecording(false);
        onStateChange?.('idle');
      }
    }
  }, [onStateChange, releaseStream]);

  return {
    isRecording,
    isUploading,
    notice,
    clearNotice,
    startRecording,
    stopRecording
  };
}
