import { useEffect, useState, useCallback, useRef } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const TIMEFRAMES = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
];

const STARTER_PROMPTS = [
  'How are sales trending vs last week?',
  'Which dishes have the best and worst profit margins?',
  'What ingredients are low stock or expiring soon?',
  'Summarize customer feedback and complaints',
  'Which dishes should we promote or pause?',
  'Compare Website vs POS orders and peak hours',
];

function formatDiff(action) {
  if (!action || !action.previousState || !action.newState) return '';
  if (action.type === 'update_menu_price') {
    return `Rs. ${action.previousState.price} → Rs. ${action.newState.price}`;
  }
  if (action.type === 'toggle_menu_availability') {
    return `${action.previousState.isAvailable ? 'Available' : 'Unavailable'} → ${action.newState.isAvailable ? 'Available' : 'Unavailable'}`;
  }
  if (action.type === 'restock_ingredient') {
    return `Stock ${action.previousState.quantity} → ${action.newState.quantity}`;
  }
  if (action.type === 'update_reorder_threshold') {
    return `Threshold ${action.previousState.reorderThreshold} → ${action.newState.reorderThreshold}`;
  }
  return '';
}

function ActionCard({ action, busyId, onExecute, onUndo, onNavigateTab }) {
  const isBusy = busyId === action._id;
  const diff = formatDiff(action);

  return (
    <div className={`advisor-action-card status-${action.status}`}>
      <div className="advisor-action-info">
        <div className="advisor-action-label">{action.label}</div>
        {action.reason && <div className="muted" style={{ fontSize: '0.8rem' }}>{action.reason}</div>}
        {diff && (
          <div className="advisor-action-diff">
            {action.status === 'undone' ? `Reverted (${diff})` : diff}
          </div>
        )}
      </div>

      <div className="advisor-action-btns">
        {action.type === 'navigate' ? (
          <button
            type="button"
            className="sm btn-outline"
            onClick={() => onNavigateTab && onNavigateTab(action.payload?.tab || action.targetName)}
          >
            Open {action.payload?.tab || action.targetName}
          </button>
        ) : action.status === 'proposed' ? (
          <button
            type="button"
            className="sm"
            disabled={isBusy}
            onClick={() => onExecute(action._id)}
          >
            {isBusy ? 'Applying...' : 'Approve & Execute'}
          </button>
        ) : action.status === 'executed' ? (
          <>
            <span className="advisor-status-pill applied">Applied</span>
            <button
              type="button"
              className="sm btn-outline"
              disabled={isBusy}
              onClick={() => onUndo(action._id)}
            >
              {isBusy ? 'Undoing...' : 'Undo'}
            </button>
          </>
        ) : (
          <span className="advisor-status-pill undone">Undone</span>
        )}
      </div>
    </div>
  );
}

export default function AiPanel({ onNavigateTab, onDataChanged }) {
  const { token } = useAuth();
  const [briefing, setBriefing] = useState(null);
  const [briefLoading, setBriefLoading] = useState(true);
  const [briefOpen, setBriefOpen] = useState(true);

  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [timeframe, setTimeframe] = useState('7d');

  const [recentActions, setRecentActions] = useState([]);
  const [sideTab, setSideTab] = useState('chats');

  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState(null);
  const [error, setError] = useState('');

  const chatEndRef = useRef(null);

  const loadBriefing = useCallback(
    async (force = false) => {
      setBriefLoading(true);
      try {
        const res = await api(`/ai/briefing${force ? '?force=1' : ''}`, { token });
        setBriefing(res);
      } catch (e) {
        setError(e.message);
      } finally {
        setBriefLoading(false);
      }
    },
    [token]
  );

  const loadConversations = useCallback(async () => {
    try {
      const list = await api('/ai/conversations', { token });
      setConversations(list);
      return list;
    } catch {
      return [];
    }
  }, [token]);

  const loadRecentActions = useCallback(async () => {
    try {
      const list = await api('/ai/actions', { token });
      setRecentActions(list);
    } catch {
      /* ignore */
    }
  }, [token]);

  const openConversation = useCallback(
    async (id) => {
      if (!id) {
        setActiveId(null);
        setMessages([]);
        return;
      }
      try {
        const convo = await api(`/ai/conversations/${id}`, { token });
        setActiveId(convo._id);
        setTimeframe(convo.timeframe || '7d');
        setMessages(
          (convo.messages || []).map((m) => ({
            ...m,
            actions: Array.isArray(m.actionIds) ? m.actionIds : [],
          }))
        );
      } catch (e) {
        setError(e.message);
      }
    },
    [token]
  );

  useEffect(() => {
    loadBriefing(false);
    loadRecentActions();
    loadConversations().then((list) => {
      if (list.length > 0) openConversation(list[0]._id);
    });
  }, [loadBriefing, loadConversations, loadRecentActions, openConversation]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length, busy]);

  const syncActionUpdate = (updated) => {
    setBriefing((prev) =>
      prev
        ? {
            ...prev,
            actions: (prev.actions || []).map((a) => (a._id === updated._id ? updated : a)),
          }
        : prev
    );
    setMessages((prev) =>
      prev.map((m) => ({
        ...m,
        actions: (m.actions || []).map((a) => (a._id === updated._id ? updated : a)),
      }))
    );
    setRecentActions((prev) => {
      const exists = prev.some((a) => a._id === updated._id);
      return exists ? prev.map((a) => (a._id === updated._id ? updated : a)) : [updated, ...prev].slice(0, 20);
    });
  };

  const handleExecuteAction = async (id) => {
    setError('');
    setActionBusyId(id);
    try {
      const updated = await api(`/ai/actions/${id}/execute`, { method: 'POST', token });
      syncActionUpdate(updated);
      if (onDataChanged) onDataChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleUndoAction = async (id) => {
    setError('');
    setActionBusyId(id);
    try {
      const updated = await api(`/ai/actions/${id}/undo`, { method: 'POST', token });
      syncActionUpdate(updated);
      if (onDataChanged) onDataChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteConversation = async (id, e) => {
    e.stopPropagation();
    try {
      await api(`/ai/conversations/${id}`, { method: 'DELETE', token });
      setConversations((prev) => prev.filter((c) => c._id !== id));
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const ask = async (promptText) => {
    const text = (promptText ?? question).trim();
    if (!text || busy) return;
    setQuestion('');
    setError('');
    setBusy(true);

    const optimisticUser = { role: 'user', text, createdAt: new Date().toISOString() };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await api('/ai/ask', {
        method: 'POST',
        token,
        body: { question: text, conversationId: activeId || undefined, timeframe },
      });
      if (!activeId && res.conversationId) {
        setActiveId(res.conversationId);
      }
      const assistantMsg = {
        role: 'assistant',
        text: res.reply || res.text,
        mode: res.mode,
        model: res.model,
        provider: res.provider,
        highlights: res.highlights || [],
        followUps: res.followUps || [],
        actions: res.actions || [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      loadConversations();
    } catch (e) {
      setError(e.message);
      setMessages((prev) => prev.slice(0, -1));
      setQuestion(text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="advisor-wrap">
      {error && <p className="error">{error}</p>}

      {/* Auto-loaded Daily Executive Briefing */}
      <div className="panel advisor-brief-card">
        <div className="row" style={{ marginBottom: briefOpen ? 10 : 0 }}>
          <div className="row" style={{ gap: 10 }}>
            <strong style={{ fontSize: '1.02rem' }}>Daily Executive Briefing</strong>
            {briefing && (
              <span className={`advisor-mode-pill ${briefing.mode === 'ai' ? 'ai' : 'fb'}`}>
                {briefing.mode === 'ai' ? `${briefing.provider}` : 'Fallback Mode'}
              </span>
            )}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="sm btn-outline"
              disabled={briefLoading}
              onClick={() => loadBriefing(true)}
            >
              {briefLoading ? 'Refreshing...' : 'Refresh Brief'}
            </button>
            <button
              type="button"
              className="sm btn-outline"
              onClick={() => setBriefOpen((v) => !v)}
            >
              {briefOpen ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {briefOpen && (
          briefLoading && !briefing ? (
            <p className="muted" style={{ margin: 0 }}>Analyzing live sales, margins, inventory, and feedback...</p>
          ) : briefing ? (
            <>
              {briefing.highlights && briefing.highlights.length > 0 && (
                <div className="advisor-highlights">
                  {briefing.highlights.map((h, i) => (
                    <div key={i} className={`advisor-hl tone-${h.tone || 'neutral'}`}>
                      <span className="advisor-hl-label">{h.label}</span>
                      <strong className="advisor-hl-val">{h.value}</strong>
                    </div>
                  ))}
                </div>
              )}
              <p className="advisor-brief-text">{briefing.reply}</p>
              {briefing.actions && briefing.actions.length > 0 && (
                <div className="advisor-actions-list">
                  {briefing.actions.map((a) => (
                    <ActionCard
                      key={a._id}
                      action={a}
                      busyId={actionBusyId}
                      onExecute={handleExecuteAction}
                      onUndo={handleUndoAction}
                      onNavigateTab={onNavigateTab}
                    />
                  ))}
                </div>
              )}
            </>
          ) : null
        )}
      </div>

      {/* Main Split: Admin Chat History / Undo Log + Active Advisor Thread */}
      <div className="advisor-grid">
        <aside className="panel advisor-sidebar">
          <div className="row" style={{ marginBottom: 10 }}>
            <div className="advisor-side-tabs">
              <button
                type="button"
                className={sideTab === 'chats' ? 'advisor-side-tab on' : 'advisor-side-tab'}
                onClick={() => setSideTab('chats')}
              >
                Chats ({conversations.length})
              </button>
              <button
                type="button"
                className={sideTab === 'actions' ? 'advisor-side-tab on' : 'advisor-side-tab'}
                onClick={() => { setSideTab('actions'); loadRecentActions(); }}
              >
                Undo Log ({recentActions.filter((a) => a.status === 'executed').length})
              </button>
            </div>
          </div>

          {sideTab === 'chats' ? (
            <>
              <button
                type="button"
                className="sm"
                style={{ width: '100%', marginBottom: 10 }}
                onClick={() => openConversation(null)}
              >
                + New Chat
              </button>
              <div className="advisor-thread-list">
                {conversations.length === 0 ? (
                  <p className="muted" style={{ fontSize: '0.84rem', margin: '8px 0' }}>
                    Your saved advisor chats will appear here.
                  </p>
                ) : (
                  conversations.map((c) => (
                    <div
                      key={c._id}
                      className={activeId === c._id ? 'advisor-thread-item on' : 'advisor-thread-item'}
                      onClick={() => openConversation(c._id)}
                    >
                      <div className="advisor-thread-title">{c.title}</div>
                      <div className="row" style={{ marginTop: 4 }}>
                        <span className="muted" style={{ fontSize: '0.74rem' }}>
                          {new Date(c.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        </span>
                        <button
                          type="button"
                          className="advisor-thread-del"
                          title="Delete chat"
                          aria-label="Delete chat"
                          onClick={(e) => handleDeleteConversation(c._id, e)}
                        >
                          &times;
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="advisor-actions-list">
              {recentActions.length === 0 ? (
                <p className="muted" style={{ fontSize: '0.84rem', margin: '8px 0' }}>
                  No advisor actions executed yet.
                </p>
              ) : (
                recentActions.map((a) => (
                  <ActionCard
                    key={a._id}
                    action={a}
                    busyId={actionBusyId}
                    onExecute={handleExecuteAction}
                    onUndo={handleUndoAction}
                    onNavigateTab={onNavigateTab}
                  />
                ))
              )}
            </div>
          )}
        </aside>

        <section className="panel advisor-main">
          <div className="row" style={{ marginBottom: 12, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
            <strong>Advisor Conversation</strong>
            <div className="chips" style={{ margin: 0 }}>
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.key}
                  type="button"
                  className={timeframe === tf.key ? 'chip on' : 'chip'}
                  onClick={() => setTimeframe(tf.key)}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="advisor-messages">
            {messages.length === 0 ? (
              <div className="advisor-empty">
                <p style={{ marginTop: 0, fontWeight: 600 }}>Ask your AI Business Advisor anything about Bazm:</p>
                <div className="chips">
                  {STARTER_PROMPTS.map((p) => (
                    <button key={p} type="button" className="chip" onClick={() => ask(p)} disabled={busy}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, idx) => (
                <div key={m._id || idx} className={`advisor-msg role-${m.role}`}>
                  <div className="advisor-msg-meta">
                    <strong>{m.role === 'user' ? 'You (Admin)' : 'Business Advisor'}</strong>
                    {m.role === 'assistant' && m.model && (
                      <span className="muted" style={{ fontSize: '0.75rem' }}>{m.model}</span>
                    )}
                  </div>
                  <div className="advisor-msg-text">{m.text}</div>

                  {m.highlights && m.highlights.length > 0 && (
                    <div className="advisor-highlights" style={{ marginTop: 10 }}>
                      {m.highlights.map((h, i) => (
                        <div key={i} className={`advisor-hl tone-${h.tone || 'neutral'}`}>
                          <span className="advisor-hl-label">{h.label}</span>
                          <strong className="advisor-hl-val">{h.value}</strong>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.actions && m.actions.length > 0 && (
                    <div className="advisor-actions-list" style={{ marginTop: 10 }}>
                      {m.actions.map((a) => (
                        <ActionCard
                          key={a._id}
                          action={a}
                          busyId={actionBusyId}
                          onExecute={handleExecuteAction}
                          onUndo={handleUndoAction}
                          onNavigateTab={onNavigateTab}
                        />
                      ))}
                    </div>
                  )}

                  {m.role === 'assistant' && m.followUps && m.followUps.length > 0 && idx === messages.length - 1 && (
                    <div className="chips" style={{ marginTop: 10, marginBottom: 0 }}>
                      {m.followUps.map((f, i) => (
                        <button key={i} type="button" className="chip" disabled={busy} onClick={() => ask(f)}>
                          {f}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
            {busy && (
              <div className="advisor-msg role-assistant">
                <span className="muted">Analyzing live restaurant data...</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            className="row advisor-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              ask();
            }}
          >
            <input
              placeholder="Ask about revenue, dish margins, slow movers, expiring stock, or customer complaints..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={busy}
              style={{ flex: 1 }}
            />
            <button disabled={busy || !question.trim()}>{busy ? 'Thinking...' : 'Ask Advisor'}</button>
          </form>
        </section>
      </div>
    </div>
  );
}
