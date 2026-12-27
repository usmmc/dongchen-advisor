import { type FormEvent, type RefObject } from 'react';
import { TASSEL_SILVER_ART } from '../assets/art';
import type { CommandDockGeometry } from '../lib/arcGeometry';
import { soundEngine } from '../lib/soundEngine';
import { CloseIcon, MicIcon, SendIcon } from './Icons';
import styles from './CommandDock.module.css';

interface CommandDockProps {
  dockRef: RefObject<HTMLDivElement>;
  inputRef: RefObject<HTMLInputElement>;
  geometry: CommandDockGeometry;
  expanded: boolean;
  compact: boolean;
  inputText: string;
  isHoldingVoice: boolean;
  isUploadingVoice: boolean;
  isThinking: boolean;
  onInputChange: (value: string) => void;
  onExpand: () => void;
  onCollapse: () => void;
  onSubmit: (e: FormEvent) => void;
  onStartVoiceHold: () => void;
  onFinishVoiceHold: () => void;
}

export function CommandDock({
  dockRef,
  inputRef,
  geometry,
  expanded,
  compact,
  inputText,
  isHoldingVoice,
  isUploadingVoice,
  isThinking,
  onInputChange,
  onExpand,
  onCollapse,
  onSubmit,
  onStartVoiceHold,
  onFinishVoiceHold
}: CommandDockProps) {
  return (
    <div
      ref={dockRef}
      className={styles.commandDockAnchor}
      data-expanded={expanded}
      style={{
        left: `${geometry.nodeCx}px`,
        top: `${expanded ? geometry.barBottomY : geometry.nodeCy}px`
      }}
    >
      {!expanded ? (
        <div className={styles.dockCollapsedRow}>
          <button
            type="button"
            className={styles.voiceMicroTrigger}
            data-holding={isHoldingVoice}
            disabled={isUploadingVoice}
            onMouseEnter={() => soundEngine.play('hover')}
            onPointerDown={() => {
              soundEngine.play('voice_start');
              onStartVoiceHold();
            }}
            onPointerUp={() => {
              if (isHoldingVoice) soundEngine.play('voice_stop');
              onFinishVoiceHold();
            }}
            onPointerLeave={onFinishVoiceHold}
            onPointerCancel={onFinishVoiceHold}
            aria-label="按住说话，快捷键 Alt 加空格"
          >
            <MicIcon size={13} />
            <span>
              {isUploadingVoice
                ? '识别中…'
                : isHoldingVoice
                  ? '松手识别…'
                  : '按住说话'}
            </span>
          </button>

          <button
            type="button"
            className={styles.commandOrbBtn}
            data-holding={isHoldingVoice}
            onMouseEnter={() => soundEngine.play('hover')}
            onClick={() => {
              soundEngine.play('command_expand');
              onExpand();
            }}
            aria-label="展开文本指令输入框（快捷键 /）"
            title="点击展开直条形指令输入框（或按 / 键）"
            style={{
              width: `${geometry.nodeSize}px`,
              height: `${geometry.nodeSize}px`
            }}
          >
            <span className={styles.commandOrbAura} aria-hidden="true" />
            {isHoldingVoice && (
              <img
                src={TASSEL_SILVER_ART.voiceResonanceRing}
                alt=""
                aria-hidden="true"
                className={styles.voiceResonanceImg}
              />
            )}
            <img
              src={TASSEL_SILVER_ART.inputDockNode}
              alt=""
              aria-hidden="true"
              className={styles.commandOrbImg}
            />
          </button>

          <button
            type="button"
            className={styles.commandHintTrigger}
            onMouseEnter={() => soundEngine.play('hover')}
            onClick={() => {
              soundEngine.play('command_expand');
              onExpand();
            }}
            aria-label="展开文本指令栏"
          >
            <span>输入指令</span>
            {!compact && <kbd className={styles.kbd}>/</kbd>}
          </button>
        </div>
      ) : (
        <form
          className={styles.linearCommandBar}
          onSubmit={onSubmit}
          style={{
            width: `${geometry.barWidth}px`,
            height: `${geometry.barHeight}px`
          }}
        >
          <button
            type="button"
            className={styles.linearVoiceBtn}
            data-holding={isHoldingVoice}
            disabled={isUploadingVoice}
            onPointerDown={() => {
              soundEngine.play('voice_start');
              onStartVoiceHold();
            }}
            onPointerUp={() => {
              if (isHoldingVoice) soundEngine.play('voice_stop');
              onFinishVoiceHold();
            }}
            onPointerLeave={onFinishVoiceHold}
            onPointerCancel={onFinishVoiceHold}
            aria-label="按住说话，快捷键 Alt 加空格"
            title="按住说话 (Alt+Space)"
          >
            <MicIcon size={15} />
          </button>

          <label htmlFor="dongchen-chat-input" className="sr-only">
            向东辰输入任务或聊天内容
          </label>
          <input
            ref={inputRef}
            id="dongchen-chat-input"
            type="text"
            className={styles.linearTextInput}
            placeholder="向东辰输入指令、查询简报，或随便聊聊…"
            value={inputText}
            onChange={(e) => onInputChange(e.target.value)}
            autoComplete="off"
          />

          <button
            type="submit"
            className={styles.linearSendBtn}
            disabled={!inputText.trim() || isThinking || isUploadingVoice}
          >
            <SendIcon size={14} />
            <span>发送</span>
          </button>

          <button
            type="button"
            className={styles.linearCloseBtn}
            onClick={() => {
              soundEngine.play('command_collapse');
              onCollapse();
            }}
            aria-label="收起输入框回星核触点"
            title="收起 (Esc)"
          >
            <CloseIcon size={13} />
          </button>
        </form>
      )}
    </div>
  );
}
