import type {
  CloudPushEvent,
  CloudUpdateEvent,
  DesktopUpdateProgress
} from '../types/dongchen';
import { isDesktopApp } from '../services/desktopBridge';
import { CloseIcon, RefreshIcon } from './Icons';
import styles from './UpdateBanner.module.css';

interface UpdateBannerProps {
  cloudUpdate: CloudUpdateEvent | null;
  cloudPush: CloudPushEvent | null;
  installing: boolean;
  progress: DesktopUpdateProgress | null;
  updateError: string | null;
  onInstallUpdate: () => void;
  onDismissUpdate: () => void;
  onDismissPush: () => void;
}

const STAGE_LABEL: Record<DesktopUpdateProgress['stage'], string> = {
  downloading: '正在下载签名更新包…',
  installing: '正在校验 Ed25519 签名并替换程序…',
  restarting: '更新就绪，正在平滑重启东辰…'
};

export function UpdateBanner({
  cloudUpdate,
  cloudPush,
  installing,
  progress,
  updateError,
  onInstallUpdate,
  onDismissUpdate,
  onDismissPush
}: UpdateBannerProps) {
  if (!cloudUpdate && !cloudPush) return null;

  const inDesktop = isDesktopApp();

  return (
    <aside className={styles.stack} aria-label="云端推送与版本更新通知">
      {cloudUpdate && (
        <section className={styles.card} role="status" aria-live="polite">
          <div className={styles.header}>
            <div className={styles.titleGroup}>
              <span className={styles.dot} aria-hidden="true" />
              <h3 className={styles.title}>东辰云端新版推送</h3>
              <span className={styles.versionPill}>v{cloudUpdate.version}</span>
            </div>
            {!installing && (
              <button
                type="button"
                className={styles.closeBtn}
                onClick={onDismissUpdate}
                aria-label="稍后提醒更新"
              >
                <CloseIcon size={13} />
              </button>
            )}
          </div>

          <p className={styles.body}>
            {cloudUpdate.notes?.trim() ||
              `检测到新版本 v${cloudUpdate.version}，无需手动拖放 DMG，支持一键签名校验并自动重启升级。`}
          </p>

          {installing && progress && (
            <div className={styles.progressWrap}>
              <div className={styles.progressRow}>
                <span>{STAGE_LABEL[progress.stage]}</span>
                <span>{Math.min(100, Math.max(0, Math.round(progress.percent)))}%</span>
              </div>
              <div className={styles.progressTrack} aria-hidden="true">
                <div
                  className={styles.progressFill}
                  style={{
                    width: `${Math.min(100, Math.max(4, Math.round(progress.percent)))}%`
                  }}
                />
              </div>
            </div>
          )}

          {updateError && (
            <p className={styles.errorText} role="alert">
              {updateError}
            </p>
          )}

          <div className={styles.actions}>
            {!installing && (
              <button
                type="button"
                className={styles.btnGhost}
                onClick={onDismissUpdate}
              >
                稍后
              </button>
            )}
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={installing || !inDesktop}
              onClick={onInstallUpdate}
              title={
                inDesktop
                  ? '下载签名包、校验并自动替换重启'
                  : '请在 macOS 桌面程序内执行一键 OTA 升级'
              }
            >
              <RefreshIcon size={13} />
              <span>
                {installing
                  ? '更新进行中…'
                  : inDesktop
                    ? '一键更新并重启'
                    : '仅桌面版支持热替换'}
              </span>
            </button>
          </div>
        </section>
      )}

      {cloudPush && (
        <section className={styles.card} role="status" aria-live="polite">
          <div className={styles.header}>
            <div className={styles.titleGroup}>
              <span
                className={`${styles.dot} ${styles.dotPush}`}
                aria-hidden="true"
              />
              <h3 className={styles.title}>{cloudPush.title || '云端消息推送'}</h3>
            </div>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={onDismissPush}
              aria-label="关闭云端消息"
            >
              <CloseIcon size={13} />
            </button>
          </div>
          <p className={styles.body}>{cloudPush.message}</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={onDismissPush}
            >
              知道了
            </button>
          </div>
        </section>
      )}
    </aside>
  );
}
