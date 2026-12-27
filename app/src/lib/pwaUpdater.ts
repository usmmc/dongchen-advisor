import type { CloudPushEvent, CloudUpdateEvent } from '../types/dongchen';

export const APP_FRONTEND_VERSION = '0.5.2';
export function mobileCloudBase() {
  return localStorage.getItem('dongchen_cloud_url') || (/^\/mobile(?:\/|$)/.test(location.pathname) ? location.origin : '');
}
export async function registerPwaServiceWorker(onUpdateReady?: () => void) {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http') || '__TAURI__' in window || '__TAURI_INTERNALS__' in window) return;
  const reg = await navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'});
  if (reg.waiting) onUpdateReady?.();
  const watch = () => {
    const worker = reg.installing;
    if (!worker || !reg.active) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') onUpdateReady?.();
    });
  };
  watch();
  reg.addEventListener('updatefound', watch);
  return () => reg.removeEventListener('updatefound', watch);
}
function headers(token?: string | null): HeadersInit {
  return token ? {Authorization:`Bearer ${token}`} : {};
}
export function newerMobileVersion(version: string) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(version);
  if (!match) return false;
  const current = APP_FRONTEND_VERSION.split('.').map(Number);
  const delta = current.map((v,i) => Number(match[i+1])-v).find(d => d !== 0);
  return (delta ?? 0) > 0;
}
export async function checkMobileRemoteUpdate(baseUrl = mobileCloudBase(), token?: string) {
  const current_version = APP_FRONTEND_VERSION;
  try {
    if (!baseUrl) throw new Error('请先配置云端推送地址');
    const res = await fetch(baseUrl.replace(/\/+$/, '') + '/updates/mobile/latest.json', {cache:'no-store', headers:headers(token)});
    if (!res.ok) throw new Error(`更新服务暂不可用 (${res.status})`);
    const data: {version:string; notes:string; pub_date:string|null; web_url:string; available:boolean; platform:string} = await res.json();
    if (data.platform !== 'mobile-web' || !data.version) throw new Error('移动端更新清单无效');
    return {ok:true, has_update:data.available && newerMobileVersion(data.version), current_version,
      latest_version:data.version, notes:data.notes, pub_date:data.pub_date, web_url:data.web_url, error:null};
  } catch (err) {
    return {ok:false, has_update:false, current_version, latest_version:null, notes:'', pub_date:null, web_url:'',
      error:err instanceof Error ? err.message : '无法连接更新服务'};
  }
}
export function subscribeMobilePushStream(cloudUrl:string, token:string|null, handlers:{
  onRelease?:(ev:CloudUpdateEvent)=>void; onPush?:(ev:CloudPushEvent)=>void
}) {
  const controller = new AbortController();
  let timer: number | undefined;
  let delay = 1000;
  function dispatch(frame:string) {
    const lines = frame.split(/\r?\n/);
    const type = lines.find(l => l.startsWith('event:'))?.slice(6).trim() || 'message';
    const raw = lines.filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('\n');
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const ev = parsed.payload ?? parsed;
      if (type === 'release_available' && ev.version) handlers.onRelease?.(ev);
      if (type === 'message' && ev.message) handlers.onPush?.(ev);
      delay = 1000;
    } catch { /* Ignore malformed frames without losing the stream. */ }
  }
  async function connect() {
    try {
      const res = await fetch(cloudUrl.replace(/\/+$/, '') + '/api/push/stream', {
        headers:{...headers(token), Accept:'text/event-stream'}, signal:controller.signal, cache:'no-store'
      });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      while (!controller.signal.aborted) {
        const {value,done} = await reader.read();
        if (done || controller.signal.aborted) break;
        const frames = (pending + decoder.decode(value,{stream:true})).split(/\r?\n\r?\n/);
        pending = frames.pop() ?? '';
        frames.forEach(dispatch);
      }
    } catch { /* Reconnect after network interruptions. */ }
    finally {
      if (!controller.signal.aborted) {
        timer = window.setTimeout(connect, delay);
        delay = Math.min(30000, delay * 2);
      }
    }
  }
  void connect();
  return () => { controller.abort(); window.clearTimeout(timer); };
}
export async function applyMobileHotUpdate(onRestart?:()=>void) {
  const reg = await navigator.serviceWorker?.getRegistration();
  for (const worker of [reg?.active, reg?.waiting]) {
    worker?.postMessage({type:'CLEAR_CACHE'});
    worker?.postMessage({type:'SKIP_WAITING'});
  }
  if ('caches' in window) await Promise.all((await caches.keys()).map(k => caches.delete(k)));
  await reg?.update();
  onRestart?.();
  await new Promise(resolve => setTimeout(resolve, 300));
  const url = new URL(location.href);
  url.searchParams.set('_update', String(Date.now()));
  location.replace(url.href);
}
