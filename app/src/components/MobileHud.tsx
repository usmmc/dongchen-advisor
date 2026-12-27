import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type RefObject, type ComponentProps } from 'react';
import type { AssistantState, ChatMessage, DrawerModuleTab, SystemHealthResponse, TaskProgressEvent } from '../types/dongchen';
import { prefersReducedMotion } from '../assets/motion/curves';
import { requestVisualSceneImage } from '../services/api';
import { GlobeCore } from './GlobeCore';
import { CircuitSubtitle } from './CircuitSubtitle';
import { HoloVisualCard } from './cards/HoloVisualCard';
import s from './MobileHud.module.css';

const Memory = lazy(()=>import('./panels/MemoryPanel').then(m=>({default:m.MemoryPanel})));
const News = lazy(()=>import('./panels/NewsPanel').then(m=>({default:m.NewsPanel})));
const Health = lazy(()=>import('./panels/HealthPanel').then(m=>({default:m.HealthPanel})));
const Admin = lazy(()=>import('./panels/SysAdminPanel').then(m=>({default:m.SysAdminPanel})));
const Settings = lazy(()=>import('./panels/SettingsPanel').then(m=>({default:m.SettingsPanel})));
const tabs = [['memory','记忆森林'],['news','资讯'],['health','健康'],['sysadmin','管家'],['settings','设置']] as const;
type Tab = DrawerModuleTab | 'settings';
interface Props {
  viewport:{width:number;height:number}; state:AssistantState; subtitle:string; clock:string; weather:string;
  connected:boolean; muted:boolean; toggleMute:()=>void; globeTap:()=>void; replay:()=>void;
  messages:ChatMessage[]; demo:boolean; notice?:string; chat:boolean; setChat:(open:boolean)=>void;
  tab:Tab|null; open:(tab:Tab)=>void; back:()=>void; memoryKey:number; healthKey:number;
  health:SystemHealthResponse|null; task:TaskProgressEvent|null; settings:ComponentProps<typeof Settings>;
  inputRef:RefObject<HTMLInputElement>; draft:string; edit:(value:string)=>void; typing:boolean;
  type:()=>void; closeInput:()=>void; send:(value:string)=>void; start:()=>void; finish:()=>void; holding:boolean;
}

export function MobileHud(p:Props) {
  const mode = p.tab ? 'dock' : p.chat ? 'chat' : 'center';
  const center = mode==='center';
  const diameter = Math.min(p.viewport.width*.62,244);
  const globe = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [anchor,setAnchor] = useState({cx:p.viewport.width/2,cy:160,radius:diameter/2});
  useLayoutEffect(()=>{
    if (!center || !globe.current) return;
    const rect = globe.current.getBoundingClientRect();
    setAnchor({cx:rect.left+rect.width/2,cy:rect.top+rect.height/2,radius:rect.width/2});
  },[center, p.viewport, p.typing]);
  useLayoutEffect(()=>{
    if (flow.current) flow.current.scrollTop = flow.current.scrollHeight;
  },[mode,p.messages,p.state]);
  const timer = useRef<number>();
  const pressed = useRef(false);
  const finishRef = useRef(p.finish);
  finishRef.current = p.finish;
  useEffect(()=>()=>{
    if (pressed.current && timer.current === undefined) finishRef.current();
    clearTimeout(timer.current);
    pressed.current = false;
  },[mode]);
  const release = (tap:boolean) => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
      if (tap) p.type();
    } else if (pressed.current) p.finish();
    timer.current = undefined;
    pressed.current = false;
  };
  const orb = <button type="button" className={s.orb} aria-label="按住说话，轻触输入" aria-pressed={p.holding}
    onContextMenu={e=>e.preventDefault()} onPointerDown={e=>{
      if (!e.isPrimary || e.button!==0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pressed.current = true;
      timer.current = window.setTimeout(()=>{timer.current=undefined;p.start();},320);
    }} onPointerUp={e=>{if(e.isPrimary) release(true);}} onPointerCancel={()=>release(false)}
    onClick={e=>{if(e.detail===0) p.type();}}>{p.holding?'松开':'✦'}</button>;
  const mute = <button aria-pressed={p.muted} onClick={p.toggleMute}>{p.muted?'开声':'静音'}</button>;
  const input = <form className={s.input} onSubmit={e=>{e.preventDefault();p.send(p.draft);}}>
    {!center && orb}<input ref={p.inputRef} value={p.draft} placeholder="和东辰说点什么…" onChange={e=>p.edit(e.target.value)} />
    <button disabled={!p.draft.trim() || p.state==='thinking'}>发送</button>
    {center && <button type="button" onClick={p.closeInput}>收起</button>}
  </form>;
  function core(size:number) {
    return <GlobeCore state={p.state} cx={size/2} cy={size/2} stageSize={size/.78} globeRadius={size/2}/>;
  }
  const latestVisualScene = [...p.messages].reverse().find(m=>m.role==='assistant' && m.visualScene)?.visualScene;
  const rim = Math.max(p.viewport.width*1.32, p.viewport.height*.6);
  // Balance Chinese rows within the shared glyph engine's 24px side rails.
  const capacity = Math.max(1,Math.floor((Math.min(410,p.viewport.width-28)-48)/15));
  const chars = Array.from(p.subtitle.replace(/\s+/g,' '));
  const limit = capacity * 3;
  const text = chars.length > limit ? chars.slice(0,limit-1).join('')+'…' : chars.join('');
  const columns = Math.ceil(Math.min(chars.length, limit) / Math.max(1, Math.ceil(Math.min(chars.length,limit)/capacity)));
  const lineWidth = Math.max(160,48+columns*15);
  return <main className={s.hud} data-mode={mode} data-state={p.state}>
    {center ? <>
      <header className={s.telemetry}><time>{p.clock}</time><span>{p.weather}</span><i data-online={p.connected} aria-label={p.connected?'已连接':'离线'}/>{mute}</header>
      <div className={s.sky}>
        <div ref={globe} className={s.core} style={{width:diameter,height:diameter}}>{core(diameter)}
          <button aria-label="停止播报或重播简报" onClick={p.globeTap}/>
        </div>
        <button className={s.subtitle} onClick={()=>p.setChat(true)} aria-label="展开对话">
          <CircuitSubtitle compact text={text}
            geometry={{left:(Math.min(410,p.viewport.width-28)-lineWidth)/2,top:0,width:lineWidth,maxHeight:144,opacity:1}} globeAnchor={anchor} viewport={p.viewport} state={p.state}/>
        </button>
      </div>
      <div className={s.preview}>
        {latestVisualScene && <div aria-hidden="true" ref={el=>{if(el) el.inert=true;}}><HoloVisualCard scene={latestVisualScene} hideExpand reducedMotion /></div>}
        <button onClick={()=>p.setChat(true)}>{latestVisualScene?'展开对话 ↗':'东辰对话 ↗'}</button>
      </div>
      <footer>{p.typing && input}<nav className={s.buttons}>
        <button onClick={p.replay}>简报</button><button onClick={()=>p.open('memory')}>记忆</button>
        {orb}<button onClick={()=>p.send('今日日程')}>日程</button><button onClick={()=>p.open('news')}>资讯</button><button onClick={()=>p.open('settings')}>设置</button>
      </nav></footer>
    </> : p.tab ? <>
      <div className={s.horizon}>
        <div className={s.planet} style={{width:rim,height:rim}}>{core(rim)}</div>
        <nav>{tabs.map(([key,label])=><button key={key} aria-pressed={p.tab===key} onClick={()=>p.open(key)}>{label}</button>)}</nav>
        <button onClick={p.back}>⌃ 返回球心</button>
      </div>
      <div className={s.workspace} key={p.tab}><Suspense fallback="正在同步…">
        {p.tab==='memory' && <Memory refreshKey={p.memoryKey}/>}
        {p.tab==='news' && <News onReplayBriefing={p.replay}/>}
        {p.tab==='health' && <Health refreshKey={p.healthKey}/>}
        {p.tab==='sysadmin' && <Admin health={p.health} latestTaskProgress={p.task}/>}
        {p.tab==='settings' && <Settings {...p.settings}/>}
      </Suspense></div>
    </> : <>
      <header className={s.chatHeader}>东辰对话<div className={s.mini}>{core(46)}</div>{mute}<button onClick={p.back}>返回</button></header>
      <div ref={flow} className={s.flow}>{p.messages.map(m=><article key={m.id} data-role={m.role}>
        <small>{m.role==='assistant'?'✦ 东辰':'我'} · {m.timestamp}</small><p>{m.text}</p>
        {m.role==='assistant' && m.visualScene && <HoloVisualCard scene={m.visualScene} requestScenicImage={p.demo?undefined:requestVisualSceneImage} autoGenerateScenic={!p.demo} reducedMotion={prefersReducedMotion()}/>}
      </article>)}{p.state==='thinking' && <p>✦ 正在思考…</p>}</div>
      <footer><nav className={s.prompts}>{['今日简报','明日日程','今晚吃什么','喝水打卡'].map(q=><button key={q} onClick={()=>p.send(q)}>{q}</button>)}</nav>{input}</footer>
    </>}
    {p.notice && <div role="status" className={s.notice}>{p.notice}</div>}
  </main>;
}
