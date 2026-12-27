import { isAndroidApk } from '../lib/pwaUpdater';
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

  const android = isAndroidApk();
  const inDesktop = isDesktopApp();
  const touchTarget = inDesktop ? undefined : { minHeight: 44, minWidth: 44 };

  return (
    <aside style={inDesktop ? undefined : {top:'calc(12px + env(safe-area-inset-top))',right:16,maxHeight:'85dvh',overflowY:'auto'}} className={styles.stack} aria-label="云端推送与版本更新通知">
      {cloudUpdate && (
        <section className={styles.card} role="status" aria-live="polite">
          <div className={styles.header}>
            <div className={styles.titleGroup}>
              <span className={styles.dot} aria-hidden="true" />
              <h3 className={styles.title}>东辰云端新版推送</h3>
              <span className={styles.versionPill}>{cloudUpdate.version === '新版本' ? '' : 'v'}{cloudUpdate.version}</span>
            </div>
            {!installing && (
              <button style={touchTarget}
                type="button"
                className={styles.closeBtn}
                onClick={onDismissUpdate}
                aria-label="稍后提醒更新"
              >
                <CloseIcon size={13} />
              </button>
            )}
          </div>

          <span className={styles.versionPill}>{android ? 'Android APK 远程热更新' : inDesktop ? '桌面端签名更新' : '移动端远程热更新'}</span>
          <p className={styles.body}>
            {cloudUpdate.notes?.trim() || android && !cloudUpdate.artifact_url && '请下载新版 APK 安装。' || !inDesktop && '刷新以加载云端最新界面。' ||
              `检测到新版本 v${cloudUpdate.version}，无需手动覆盖安装包，支持一键签名校验并自动重启升级。`}
          </p>

          {installing && progress && (
            <div className={styles.progressWrap}>
              <div className={styles.progressRow}>
                <span>{inDesktop ? STAGE_LABEL[progress.stage] : ({downloading:android ? '正在下载更新包…' : '正在准备更新…', installing:android ? '正在解压更新包…' : '正在更新缓存…', restarting:'正在刷新界面…'})[progress.stage]}</span>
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
              <button style={touchTarget}
                type="button"
                className={styles.btnGhost}
                onClick={onDismissUpdate}
              >
                稍后
              </button>
            )}
            {android && cloudUpdate.apk_url && !installing && (
              <button type="button" style={touchTarget} className={styles.btnGhost}
                onClick={() => window.__DONGCHEN_ANDROID__?.openExternalUrl(cloudUpdate.apk_url!)}>
                下载 APK
              </button>
            )}
            {(!android || cloudUpdate.artifact_url) && <button style={touchTarget}
              type="button"
              className={styles.btnPrimary}
              disabled={installing}
              onClick={onInstallUpdate}
              title={
                inDesktop
                  ? '下载签名包、校验并自动替换重启'
                  : '拉取最新云端版本并热刷新界面'
              }
            >
              <RefreshIcon size={13} />
              <span>
                {installing
                  ? '更新进行中…'
                  : inDesktop
                    ? '一键更新并重启'
                    : '一键热更新并刷新'}
              </span>
            </button>}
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
            <button style={touchTarget}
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
            <button style={touchTarget}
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
