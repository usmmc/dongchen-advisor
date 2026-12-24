import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  clearAllMemories,
  createMemory,
  deleteMemory,
  exportMemories,
  fetchMemories,
  fetchProfile,
  updateMemory,
  updateProfile
} from '../../services/api';
import type {
  MemoryCategory,
  MemoryItem,
  UserProfile
} from '../../types/dongchen';
import {
  DownloadIcon,
  EditIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon
} from '../Icons';
import styles from './Panels.module.css';

interface MemoryPanelProps {
  refreshKey: number;
}

const CATEGORY_OPTIONS: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'preference', label: '偏好' },
  { value: 'taboo', label: '忌口' },
  { value: 'date', label: '日期' },
  { value: 'event', label: '事件' },
  { value: 'fact', label: '事实' }
];

const CATEGORY_LABEL_MAP: Record<MemoryCategory, string> = {
  preference: '偏好',
  taboo: '忌口',
  date: '日期',
  event: '事件',
  fact: '事实'
};

function parseTags(raw: string): string[] {
  return raw
    .split(/[,，、\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function MemoryPanel({ refreshKey }: MemoryPanelProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [nickname, setNickname] = useState('');
  const [city, setCity] = useState('');
  const [dietaryText, setDietaryText] = useState('');
  const [taboosText, setTaboosText] = useState('');
  const [routinesText, setRoutinesText] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | ''>('');

  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [newContent, setNewContent] = useState('');
  const [newImportance, setNewImportance] = useState(3);
  const [newTags, setNewTags] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [editContent, setEditContent] = useState('');
  const [editImportance, setEditImportance] = useState(3);

  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const [notice, setNotice] = useState<{
    level: 'ok' | 'error';
    text: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prof, mems] = await Promise.all([
        fetchProfile(),
        fetchMemories({ category: categoryFilter, q: searchQuery })
      ]);
      setProfile(prof);
      setNickname(prof.nickname ?? '');
      setCity(prof.city ?? '');
      setDietaryText((prof.dietary_preferences ?? []).join('、'));
      setTaboosText((prof.taboos ?? []).join('、'));
      setRoutinesText((prof.routines ?? []).join('、'));
      setMemories(mems);
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '加载记忆档案失败'
      });
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, searchQuery]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setNotice(null);
    try {
      const updated = await updateProfile({
        nickname: nickname.trim() || null,
        city: city.trim() || null,
        dietary_preferences: parseTags(dietaryText),
        taboos: parseTags(taboosText),
        routines: parseTags(routinesText)
      });
      setProfile(updated);
      setNotice({ level: 'ok', text: '已保存用户画像与偏好设置。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `保存失败：${err.message}` : '保存画像失败'
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleAddMemory = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newContent.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    setNotice(null);
    try {
      const created = await createMemory({
        category: newCategory,
        content: trimmed,
        importance: newImportance,
        tags: parseTags(newTags),
        source: 'manual'
      });
      setMemories((prev) => [created, ...prev]);
      setNewContent('');
      setNewTags('');
      setNotice({ level: 'ok', text: `已添加记忆：「${created.content}」` });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `添加失败：${err.message}` : '添加记忆失败'
      });
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (item: MemoryItem) => {
    setEditingId(item.id);
    setEditCategory(item.category);
    setEditContent(item.content);
    setEditImportance(item.importance);
  };

  const handleSaveEdit = async (id: number) => {
    const trimmed = editContent.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      const updated = await updateMemory(id, {
        category: editCategory,
        content: trimmed,
        importance: editImportance
      });
      setMemories((prev) => prev.map((m) => (m.id === id ? updated : m)));
      setEditingId(null);
      setNotice({ level: 'ok', text: '已更新该条记忆。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `更新失败：${err.message}` : '更新记忆失败'
      });
    }
  };

  const handleDeleteMemory = async (id: number) => {
    setNotice(null);
    try {
      await deleteMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      setNotice({ level: 'ok', text: '已删除该条记忆，后续对话不再引用。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `删除失败：${err.message}` : '删除记忆失败'
      });
    }
  };

  const handleClearAll = async () => {
    setClearing(true);
    setNotice(null);
    try {
      await clearAllMemories();
      setMemories([]);
      setConfirmClear(false);
      setNotice({ level: 'ok', text: '已清空全部长期记忆条目。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `清空失败：${err.message}` : '清空记忆失败'
      });
    } finally {
      setClearing(false);
    }
  };

  const handleExportJson = async () => {
    setNotice(null);
    try {
      const data = await exportMemories();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dongchen-memories-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice({
        level: 'ok',
        text: `已导出画像与 ${data.memories.length} 条记忆 JSON。`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `导出失败：${err.message}` : '导出 JSON 失败'
      });
    }
  };

  return (
    <div className={styles.panelStack} data-panel="memory">
      {notice && (
        <div
          className={`${styles.statusBar} ${
            notice.level === 'ok' ? styles.statusOk : styles.statusError
          }`}
          role={notice.level === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      {/* 1. 用户画像编辑 */}
      <form className={styles.section} onSubmit={handleSaveProfile}>
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>用户画像与偏好</h3>
          <span className={styles.sectionMeta}>
            {profile?.city ? `常驻 ${profile.city}` : '本地 SQLite 持久化'}
          </span>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>称呼</span>
            <input
              type="text"
              className={styles.input}
              placeholder="默认：先生"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>常驻城市</span>
            <input
              type="text"
              className={styles.input}
              placeholder="默认：昆明"
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </label>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>忌口（顿号或逗号分隔）</span>
          <input
            type="text"
            className={styles.input}
            placeholder="例如：香菜、不吃辣、戒糖"
            value={taboosText}
            onChange={(e) => setTaboosText(e.target.value)}
          />
        </label>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>饮食偏好</span>
            <input
              type="text"
              className={styles.input}
              placeholder="例如：清淡、米线、咖啡"
              value={dietaryText}
              onChange={(e) => setDietaryText(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>作息习惯</span>
            <input
              type="text"
              className={styles.input}
              placeholder="例如：23:30 休息、午休 20 分钟"
              value={routinesText}
              onChange={(e) => setRoutinesText(e.target.value)}
            />
          </label>
        </div>

        <div className={styles.rowBetween}>
          <span className={styles.sectionMeta}>偏好和忌口将自动带入陪聊与推荐</span>
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={profileSaving}
          >
            {profileSaving ? '保存中…' : '保存偏好'}
          </button>
        </div>
      </form>

      {/* 2. 手动添加一条记忆 */}
      <form className={styles.section} onSubmit={handleAddMemory}>
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>新增长期记忆</h3>
          <span className={styles.sectionMeta}>随时可编辑或删除</span>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>分类</span>
            <select
              className={styles.select}
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>重要度（1–5）</span>
            <select
              className={styles.select}
              value={newImportance}
              onChange={(e) => setNewImportance(Number(e.target.value))}
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} 级{n === 5 ? '（核心）' : n === 3 ? '（常规）' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>记忆内容</span>
          <input
            type="text"
            className={styles.input}
            placeholder="例如：不吃香菜、下周五朋友生日"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
          />
        </label>

        <div className={styles.row}>
          <input
            type="text"
            className={styles.input}
            placeholder="可选标签（逗号分隔）"
            value={newTags}
            onChange={(e) => setNewTags(e.target.value)}
            aria-label="记忆标签"
          />
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={!newContent.trim() || adding}
          >
            <PlusIcon size={13} />
            <span>{adding ? '添加中…' : '添加记忆'}</span>
          </button>
        </div>
      </form>

      {/* 3. 检索与管理记忆列表 */}
      <section className={styles.section} aria-label="记忆条目列表">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>
            已存记忆（{memories.length} 条）
          </h3>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void handleExportJson()}
            >
              <DownloadIcon size={12} />
              <span>导出 JSON</span>
            </button>
            {memories.length > 0 && !confirmClear && (
              <button
                type="button"
                className={styles.btnDanger}
                onClick={() => setConfirmClear(true)}
              >
                <TrashIcon size={12} />
                <span>清空记忆</span>
              </button>
            )}
          </div>
        </div>

        {confirmClear && (
          <div className={styles.confirmBox} role="alert">
            <span>确认清空全部长期记忆？此操作不可撤销（用户画像会保留）。</span>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={clearing}
                onClick={() => void handleClearAll()}
              >
                {clearing ? '清空中…' : '确认清空全部记忆'}
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setConfirmClear(false)}
              >
                取消
              </button>
            </div>
          </div>
        )}

        <div className={styles.row}>
          <div className={styles.field}>
            <label className="sr-only" htmlFor="memory-search-input">
              搜索记忆关键词
            </label>
            <input
              id="memory-search-input"
              type="search"
              className={styles.input}
              placeholder="搜索记忆关键词…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => void loadData()}
            aria-label="刷新记忆列表"
          >
            <SearchIcon size={13} />
            <span>筛选</span>
          </button>
        </div>

        <div className={styles.chipRow} role="group" aria-label="按分类筛选记忆">
          <button
            type="button"
            className={styles.chip}
            data-active={categoryFilter === ''}
            onClick={() => setCategoryFilter('')}
          >
            全部
          </button>
          {CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={styles.chip}
              data-active={categoryFilter === opt.value}
              onClick={() => setCategoryFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className={styles.emptyState}>正在读取本地记忆库…</div>
        ) : memories.length === 0 ? (
          <div className={styles.emptyState}>
            暂无匹配的记忆条目。你可以和东辰自然聊天（例如“我不吃香菜”），或在上方手动新增。
          </div>
        ) : (
          <div className={styles.list}>
            {memories.map((item) => {
              const isEditing = editingId === item.id;
              return (
                <article
                  key={item.id}
                  className={styles.itemCard}
                  data-memory-id={item.id}
                >
                  {isEditing ? (
                    <>
                      <div className={styles.grid2}>
                        <select
                          className={styles.select}
                          value={editCategory}
                          onChange={(e) =>
                            setEditCategory(e.target.value as MemoryCategory)
                          }
                          aria-label="编辑记忆分类"
                        >
                          {CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <select
                          className={styles.select}
                          value={editImportance}
                          onChange={(e) =>
                            setEditImportance(Number(e.target.value))
                          }
                          aria-label="编辑记忆重要度"
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              重要度 {n}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        className={styles.input}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        aria-label="编辑记忆内容"
                      />
                      <div className={styles.row}>
                        <button
                          type="button"
                          className={styles.btnPrimary}
                          onClick={() => void handleSaveEdit(item.id)}
                        >
                          保存修改
                        </button>
                        <button
                          type="button"
                          className={styles.btnSecondary}
                          onClick={() => setEditingId(null)}
                        >
                          取消
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={styles.rowBetween}>
                        <div className={styles.row}>
                          <span
                            className={`${styles.badge} ${
                              item.category === 'taboo'
                                ? styles.badgeDanger
                                : styles.badgeAccent
                            }`}
                          >
                            {CATEGORY_LABEL_MAP[item.category] ?? item.category}
                          </span>
                          <span className={styles.itemMeta}>
                            重要度 {item.importance} ·{' '}
                            {item.source === 'auto' ? '对话自动记下' : '手动添加'}
                          </span>
                        </div>
                        <div className={styles.row}>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() => startEdit(item)}
                            aria-label={`编辑记忆：${item.content}`}
                          >
                            <EditIcon size={12} />
                            <span>编辑</span>
                          </button>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() => void handleDeleteMemory(item.id)}
                            aria-label={`删除记忆：${item.content}`}
                          >
                            <TrashIcon size={12} />
                            <span>删除</span>
                          </button>
                        </div>
                      </div>
                      <p className={styles.itemText}>{item.content}</p>
                      {item.tags.length > 0 && (
                        <div className={styles.chipRow}>
                          {item.tags.map((tag) => (
                            <span key={tag} className={styles.badge}>
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
