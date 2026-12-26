import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  applySysAdminFiles,
  createReminder,
  createTask,
  deleteReminder,
  fetchCostSummary,
  fetchReminders,
  fetchSysAdminApps,
  fetchSysAdminJobs,
  fetchTasks,
  formatLocalIsoWithOffset,
  importRemindersIcs,
  previewSysAdminFiles,
  rollbackSysAdminFiles,
  runSysAdminAppAction,
  updateReminder
} from '../../services/api';
import type {
  CostSummaryResponse,
  FilePreviewResponse,
  ReminderRule,
  SysAdminAppsResponse,
  SysAdminJob,
  SystemHealthResponse,
  TaskProgressEvent,
  TaskRecord,
  TaskTool
} from '../../types/dongchen';
import { TaskConfirmCard } from '../cards/TaskConfirmCard';
import {
  FolderIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
  UndoIcon
} from '../Icons';
import styles from './Panels.module.css';

interface SysAdminPanelProps {
  health: SystemHealthResponse | null;
  latestTaskProgress: TaskProgressEvent | null;
}

export function SysAdminPanel({
  health,
  latestTaskProgress
}: SysAdminPanelProps) {
  const [appsData, setAppsData] = useState<SysAdminAppsResponse | null>(null);
  const [jobs, setJobs] = useState<SysAdminJob[]>([]);
  const [reminders, setReminders] = useState<ReminderRule[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [cost, setCost] = useState<CostSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // 二次确认状态（停止应用 / 删除提醒）
  const [pendingStopApp, setPendingStopApp] = useState<string | null>(null);
  const [pendingDeleteReminderId, setPendingDeleteReminderId] = useState<
    string | null
  >(null);

  // 文件整理 Dry-Run 预览 / 执行 / 回滚
  const [directory, setDirectory] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [previewPlan, setPreviewPlan] = useState<FilePreviewResponse | null>(
    null
  );
  const [applying, setApplying] = useState(false);
  const [appliedPlan, setAppliedPlan] = useState<{
    planId: string;
    moved: number;
  } | null>(null);
  const [rollingBack, setRollingBack] = useState(false);

  // 办事任务发起
  const [taskInput, setTaskInput] = useState('');
  const [taskTool, setTaskTool] = useState<TaskTool>('codex');
  const [creatingTask, setCreatingTask] = useState(false);

  // 新增提醒与 ICS 导入
  const [reminderTitle, setReminderTitle] = useState('');
  const [reminderMinutes, setReminderMinutes] = useState(30);
  const [creatingReminder, setCreatingReminder] = useState(false);
  const [importingIcs, setImportingIcs] = useState(false);
  const icsInputRef = useRef<HTMLInputElement | null>(null);

  const [notice, setNotice] = useState<{
    level: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [appsRes, jobsRes, remRes, tasksRes, costRes] = await Promise.all([
        fetchSysAdminApps(),
        fetchSysAdminJobs(),
        fetchReminders(),
        fetchTasks(),
        fetchCostSummary()
      ]);
      setAppsData(appsRes);
      setJobs(jobsRes);
      setReminders(remRes);
      setTasks(tasksRes);
      setCost(costRes);
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '加载系统管家数据失败'
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!latestTaskProgress) return;
    setTasks((prev) =>
      prev.map((item) =>
        item.id === latestTaskProgress.task_id
          ? { ...item, status: latestTaskProgress.status }
          : item
      )
    );
  }, [latestTaskProgress]);

  /* ---- 1. 白名单软件启停 ---- */
  const handleStartApp = async (name: string) => {
    setNotice(null);
    try {
      await runSysAdminAppAction({ name, action: 'start', confirmed: true });
      setNotice({ level: 'ok', text: `已启动白名单应用：${name}` });
      setAppsData(await fetchSysAdminApps());
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : `启动 ${name} 失败`
      });
    }
  };

  const handleConfirmStopApp = async (name: string) => {
    setNotice(null);
    try {
      const res = await runSysAdminAppAction({
        name,
        action: 'stop',
        confirmed: true
      });
      setPendingStopApp(null);
      setNotice({
        level: 'ok',
        text: `已停止白名单应用：${name}（结束 ${res.count ?? 0} 个进程）`
      });
      setAppsData(await fetchSysAdminApps());
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : `停止 ${name} 失败`
      });
    }
  };

  /* ---- 2. 安全文件整理（强制 Dry-Run 预览 -> 确认执行 -> 一键回滚） ---- */
  const handlePreviewFiles = async (e: FormEvent) => {
    e.preventDefault();
    const dir = directory.trim();
    if (!dir || previewing) return;
    setPreviewing(true);
    setNotice(null);
    setAppliedPlan(null);
    try {
      const plan = await previewSysAdminFiles(dir);
      setPreviewPlan(plan);
      setNotice({
        level: plan.moves.length > 0 ? 'ok' : 'warn',
        text:
          plan.moves.length > 0
            ? `已生成整理预览（计划 #${plan.plan_id.slice(0, 8)}），共 ${plan.moves.length} 个文件待归档，请核对后再确认执行。`
            : '该目录下没有匹配归档规则（文档/图片/压缩包）的文件。'
      });
    } catch (err: unknown) {
      setPreviewPlan(null);
      setNotice({
        level: 'error',
        text:
          err instanceof Error
            ? `预览失败：${err.message}（系统目录及当前用户主目录受保护禁止整理）`
            : '生成文件整理预览失败'
      });
    } finally {
      setPreviewing(false);
    }
  };

  const handleApplyFiles = async () => {
    if (!previewPlan || applying) return;
    setApplying(true);
    setNotice(null);
    try {
      const res = await applySysAdminFiles(previewPlan.plan_id, true);
      setAppliedPlan({ planId: res.plan_id, moved: res.moved });
      setPreviewPlan(null);
      setNotice({
        level: 'ok',
        text: `已安全移动 ${res.moved} 个文件（仅移动不删除），可随时点击“撤销此次整理”恢复原位。`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `执行失败：${err.message}` : '应用整理方案失败'
      });
    } finally {
      setApplying(false);
    }
  };

  const handleRollbackFiles = async () => {
    if (!appliedPlan || rollingBack) return;
    setRollingBack(true);
    setNotice(null);
    try {
      const res = await rollbackSysAdminFiles(appliedPlan.planId);
      setAppliedPlan(null);
      setNotice({
        level: 'ok',
        text: `已撤销此次整理，成功将 ${res.restored} 个文件恢复到原始路径。`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `回滚失败：${err.message}` : '回滚整理失败'
      });
    } finally {
      setRollingBack(false);
    }
  };

  /* ---- 3. 办事任务发起 ---- */
  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    const content = taskInput.trim();
    if (!content || creatingTask) return;
    setCreatingTask(true);
    setNotice(null);
    try {
      const res = await createTask({ task: content, tool: taskTool });
      if (res.tier === 'tier2' && res.pending_task) {
        setTasks((prev) => [res.pending_task!, ...prev]);
        setTaskInput('');
        setNotice({
          level: 'ok',
          text: `已生成 ${res.pending_task.tool} 办事确认卡，请在下方点击“确认执行”或“取消任务”。`
        });
      } else {
        setNotice({
          level: 'warn',
          text:
            res.tier === 'tier0'
              ? '该任务属于本地轻量操作（Tier 0），无需消耗 CLI 额度，直接在主界面对话即可。'
              : '该任务属于轻量文案操作（Tier 1），建议直接通过主界面对话完成，节省 CLI 额度。'
        });
      }
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `创建任务失败：${err.message}` : '创建任务失败'
      });
    } finally {
      setCreatingTask(false);
    }
  };

  /* ---- 4. 提醒管理 ---- */
  const handleCreateReminder = async (e: FormEvent) => {
    e.preventDefault();
    const title = reminderTitle.trim();
    if (!title || creatingReminder) return;
    setCreatingReminder(true);
    setNotice(null);
    try {
      const at = formatLocalIsoWithOffset(
        new Date(Date.now() + Math.max(1, reminderMinutes) * 60 * 1000)
      );
      const created = await createReminder({
        title,
        at,
        repeat: 'once',
        category: title.includes('水') ? 'water' : 'schedule',
        enabled: true
      });
      setReminders((prev) => [created, ...prev]);
      setReminderTitle('');
      setNotice({ level: 'ok', text: `已新建提醒：「${created.title}」` });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `新建提醒失败：${err.message}` : '新建提醒失败'
      });
    } finally {
      setCreatingReminder(false);
    }
  };

  const handleToggleReminder = async (rule: ReminderRule) => {
    try {
      const updated = await updateReminder(rule.id, { enabled: !rule.enabled });
      setReminders((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '更新提醒状态失败'
      });
    }
  };

  const handleDeleteReminder = async (id: string) => {
    try {
      await deleteReminder(id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
      setPendingDeleteReminderId(null);
      setNotice({ level: 'ok', text: '已删除该条提醒规则。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '删除提醒失败'
      });
    }
  };

  return (
    <div className={styles.panelStack} data-panel="sysadmin">
      {notice && (
        <div
          className={`${styles.statusBar} ${
            notice.level === 'ok'
              ? styles.statusOk
              : notice.level === 'warn'
                ? styles.statusWarn
                : styles.statusError
          }`}
          role={notice.level === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      {/* 1. 硬件实时详情与额度 */}
      <section className={styles.section} aria-label="本机硬件遥测">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>硬件实时详情</h3>
          <button
            type="button"
            className={styles.btnGhost}
            onClick={() => void loadAll()}
          >
            <RefreshIcon size={12} />
            <span>刷新</span>
          </button>
        </div>

        <div className={styles.grid3}>
          <div className={styles.statTile}>
            <span className={styles.statLabel}>CPU 占用</span>
            <span className={styles.statValue}>
              {health ? `${health.cpuPercent}%` : '--'}
            </span>
          </div>
          <div className={styles.statTile}>
            <span className={styles.statLabel}>内存使用</span>
            <span className={styles.statValue}>
              {health
                ? `${health.memoryUsedGb}/${health.memoryTotalGb}G`
                : '--'}
            </span>
          </div>
          <div className={styles.statTile}>
            <span className={styles.statLabel}>系统盘剩余</span>
            <span className={styles.statValue}>
              {health ? `${health.diskFreeGb} GB` : '--'}
            </span>
          </div>
        </div>

        <div className={styles.rowBetween}>
          <span className={styles.itemMeta}>
            网络：
            {health
              ? health.networkOnline
                ? `在线 (${health.networkLatencyMs} ms)`
                : '离线'
              : '检测中'}
            {health?.gpu
              ? ` · GPU ${health.gpu.temperatureC}°C (${health.gpu.usedGb}/${health.gpu.totalGb}G)`
              : ''}
          </span>
          {cost && (
            <span className={styles.itemMeta}>
              TTS {cost.today.tts}/{cost.limits.ttsDaily} · CLI {cost.today.cli}
            </span>
          )}
        </div>
      </section>

      {/* 2. 安全文件整理（强制 Dry-Run 预览 → 二次确认 → 一键撤销回滚） */}
      <section className={styles.section} aria-label="安全文件整理">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>安全文件整理（先预览后移动）</h3>
          <span className={styles.sectionMeta}>严禁永久删除</span>
        </div>

        <form className={styles.row} onSubmit={handlePreviewFiles}>
          <label className="sr-only" htmlFor="sysadmin-dir-input">
            要整理的目录绝对路径
          </label>
          <input
            id="sysadmin-dir-input"
            type="text"
            className={styles.input}
            placeholder="输入测试目录绝对路径（如 C:\Temp\inbox）"
            value={directory}
            onChange={(e) => setDirectory(e.target.value)}
          />
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={!directory.trim() || previewing}
          >
            <FolderIcon size={12} />
            <span>{previewing ? '扫描中…' : '预览整理方案'}</span>
          </button>
        </form>

        {previewPlan && (
          <div className={styles.panelStack} data-file-plan={previewPlan.plan_id}>
            <div className={styles.rowBetween}>
              <span className={`${styles.badge} ${styles.badgeWarn}`}>
                Dry-Run 预览 · {previewPlan.moves.length} 项变更
              </span>
              <span className={styles.itemMeta}>
                #{previewPlan.plan_id.slice(0, 8)}
              </span>
            </div>

            {previewPlan.moves.length > 0 ? (
              <>
                <div className={styles.list}>
                  {previewPlan.moves.slice(0, 12).map((move, idx) => (
                    <div key={`${move.src}-${idx}`} className={styles.moveRow}>
                      <div>{move.src}</div>
                      <div className={styles.moveArrow}>→ {move.dst}</div>
                    </div>
                  ))}
                  {previewPlan.moves.length > 12 && (
                    <span className={styles.itemMeta}>
                      还有 {previewPlan.moves.length - 12} 条移动计划未展开…
                    </span>
                  )}
                </div>

                <div className={styles.row}>
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    disabled={applying}
                    onClick={() => void handleApplyFiles()}
                  >
                    {applying ? '正在移动…' : '确认执行整理'}
                  </button>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() => setPreviewPlan(null)}
                  >
                    放弃预览
                  </button>
                </div>
              </>
            ) : (
              <div className={styles.emptyState}>
                当前目录下没有可归档的文档/图片/压缩包文件。
              </div>
            )}
          </div>
        )}

        {appliedPlan && (
          <div className={styles.itemCard} data-applied-plan={appliedPlan.planId}>
            <div className={styles.rowBetween}>
              <span className={`${styles.badge} ${styles.badgeOk}`}>
                已移动 {appliedPlan.moved} 个文件
              </span>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={rollingBack}
                onClick={() => void handleRollbackFiles()}
              >
                <UndoIcon size={12} />
                <span>{rollingBack ? '正在回滚…' : '撤销此次整理'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3. 受控办事任务路由（CLI 确认与历史） */}
      <section className={styles.section} aria-label="受控办事任务">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>受控办事任务（Tier 2 CLI）</h3>
          <span className={styles.sectionMeta}>需二次确认</span>
        </div>

        <form className={styles.panelStack} onSubmit={handleCreateTask}>
          <div className={styles.row}>
            <select
              className={styles.select}
              style={{ width: '116px', flex: '0 0 auto' }}
              value={taskTool}
              onChange={(e) => setTaskTool(e.target.value as TaskTool)}
              aria-label="选择执行的智能体工具"
            >
              <option value="codex">Codex</option>
              <option value="mcode">MiniMax</option>
              <option value="agy">AGY</option>
            </select>
            <input
              type="text"
              className={styles.input}
              placeholder="输入复杂脚本/分析任务，先生成确认方案…"
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
            />
          </div>
          <div className={styles.rowBetween}>
            <span className={styles.sectionMeta}>
              超时 120 秒自动强杀，不自动重试
            </span>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!taskInput.trim() || creatingTask}
            >
              {creatingTask ? '生成中…' : '生成确认方案'}
            </button>
          </div>
        </form>

        {tasks.length === 0 ? (
          <div className={styles.emptyState}>
            暂无受控办事任务记录。可通过上方或主界面对话发起。
          </div>
        ) : (
          <div className={styles.list}>
            {tasks.slice(0, 5).map((task) => (
              <TaskConfirmCard
                key={task.id}
                task={task}
                liveProgress={latestTaskProgress}
                onTaskUpdated={(updated) =>
                  setTasks((prev) =>
                    prev.map((item) => (item.id === updated.id ? updated : item))
                  )
                }
              />
            ))}
          </div>
        )}
      </section>

      {/* 4. 白名单软件启停 */}
      <section className={styles.section} aria-label="白名单软件启停">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>白名单软件启停</h3>
          <span className={styles.sectionMeta}>
            允许 {appsData?.allowed.length ?? 0} 项
          </span>
        </div>

        {loading && !appsData ? (
          <div className={styles.emptyState}>正在读取白名单配置…</div>
        ) : !appsData || appsData.allowed.length === 0 ? (
          <div className={styles.emptyState}>
            当前白名单为空（安全默认）。仅允许启停在设置表 `sysadmin_allowed_apps` 中授权的软件。
          </div>
        ) : (
          <div className={styles.list}>
            {appsData.allowed.map((name) => {
              const runningCount = appsData.running.filter((p) =>
                p.name.toLowerCase().startsWith(name.toLowerCase())
              ).length;
              return (
                <div key={name} className={styles.itemCard}>
                  <div className={styles.rowBetween}>
                    <div className={styles.row}>
                      <strong className={styles.itemTitle}>{name}</strong>
                      <span
                        className={`${styles.badge} ${
                          runningCount > 0 ? styles.badgeOk : ''
                        }`}
                      >
                        {runningCount > 0 ? `运行中 (${runningCount})` : '未运行'}
                      </span>
                    </div>
                    <div className={styles.row}>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        onClick={() => void handleStartApp(name)}
                      >
                        启动软件
                      </button>
                      <button
                        type="button"
                        className={styles.btnDanger}
                        onClick={() => setPendingStopApp(name)}
                      >
                        停止软件
                      </button>
                    </div>
                  </div>
                  {pendingStopApp === name && (
                    <div className={styles.confirmBox} role="alert">
                      <span>确认停止「{name}」的所有运行进程？未保存内容可能丢失。</span>
                      <div className={styles.row}>
                        <button
                          type="button"
                          className={styles.btnDanger}
                          onClick={() => void handleConfirmStopApp(name)}
                        >
                          确认停止
                        </button>
                        <button
                          type="button"
                          className={styles.btnSecondary}
                          onClick={() => setPendingStopApp(null)}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. 提醒规则管理与定时作业 */}
      <section className={styles.section} aria-label="提醒规则与定时作业">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>
            提醒管理（{reminders.length} 条）
          </h3>
          <div className={styles.row}>
            <span className={styles.sectionMeta}>调度作业 {jobs.length} 项</span>
            <input
              ref={icsInputRef}
              type="file"
              accept=".ics,text/calendar"
              className="sr-only"
              aria-label="选择 ICS 日历或课表文件导入提醒"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file || importingIcs) return;
                setImportingIcs(true);
                setNotice(null);
                void file
                  .text()
                  .then((text) => importRemindersIcs(text))
                  .then((res) => {
                    if (res.reminders.length > 0) {
                      setReminders((prev) => [...res.reminders, ...prev]);
                    }
                    setNotice({
                      level: 'ok',
                      text: `ICS 日历导入完成：新增 ${res.imported} 条提醒${
                        res.skipped > 0 ? `（跳过 ${res.skipped} 条已过期日程）` : ''
                      }。`
                    });
                  })
                  .catch((err: unknown) => {
                    setNotice({
                      level: 'error',
                      text:
                        err instanceof Error
                          ? `导入 ICS 失败：${err.message}`
                          : '导入 ICS 失败'
                    });
                  })
                  .finally(() => setImportingIcs(false));
              }}
            />
            <button
              type="button"
              className={styles.btnGhost}
              disabled={importingIcs}
              onClick={() => icsInputRef.current?.click()}
            >
              {importingIcs ? '导入中…' : '导入 .ics 日历'}
            </button>
          </div>
        </div>

        <form className={styles.row} onSubmit={handleCreateReminder}>
          <input
            type="text"
            className={styles.input}
            placeholder="新增提醒标题（如 取快递）"
            value={reminderTitle}
            onChange={(e) => setReminderTitle(e.target.value)}
          />
          <input
            type="number"
            min={1}
            max={1440}
            className={styles.input}
            style={{ width: '74px', flex: '0 0 auto' }}
            value={reminderMinutes}
            onChange={(e) => setReminderMinutes(Number(e.target.value) || 1)}
            aria-label="多少分钟后提醒"
          />
          <button
            type="submit"
            className={styles.btnSecondary}
            disabled={!reminderTitle.trim() || creatingReminder}
          >
            <PlusIcon size={12} />
            <span>添加</span>
          </button>
        </form>

        {reminders.length === 0 ? (
          <div className={styles.emptyState}>
            暂无自定义提醒，上方输入标题和分钟数即可快速排期。
          </div>
        ) : (
          <div className={styles.list}>
            {reminders.map((rule) => (
              <div key={rule.id} className={styles.itemCard}>
                <div className={styles.rowBetween}>
                  <div>
                    <strong className={styles.itemTitle}>{rule.title}</strong>
                    <div className={styles.itemMeta}>
                      下次：{(rule.snoozeAt || rule.nextAt || rule.at).slice(0, 16)} ·{' '}
                      {rule.repeat}
                    </div>
                  </div>
                  <div className={styles.row}>
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={() => void handleToggleReminder(rule)}
                    >
                      {rule.enabled ? '暂停' : '启用'}
                    </button>
                    <button
                      type="button"
                      className={styles.btnGhost}
                      onClick={() => setPendingDeleteReminderId(rule.id)}
                      aria-label={`删除提醒：${rule.title}`}
                    >
                      <TrashIcon size={12} />
                    </button>
                  </div>
                </div>
                {pendingDeleteReminderId === rule.id && (
                  <div className={styles.confirmBox} role="alert">
                    <span>确认删除提醒「{rule.title}」？</span>
                    <div className={styles.row}>
                      <button
                        type="button"
                        className={styles.btnDanger}
                        onClick={() => void handleDeleteReminder(rule.id)}
                      >
                        确认删除
                      </button>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        onClick={() => setPendingDeleteReminderId(null)}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {jobs.length > 0 && (
          <div className={styles.chipRow}>
            {jobs.slice(0, 6).map((job) => (
              <span key={job.id} className={styles.badge}>
                作业 {job.id.slice(0, 14)}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
