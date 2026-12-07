import { useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const PROMPTS = [
  'What are today sales?',
  'Show best selling items this week',
  'Which items are weakest this month?',
  'Compare order sources this week',
  'Which ingredients are low stock?',
  'How is dine-in customer feedback this month?',
];

export default function AiPanel() {
  const { token } = useAuth();
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ask = async (q) => {
    const text = (q ?? question).trim();
    if (!text) return;
    setQuestion(text);
    setError('');
    setBusy(true);
    try {
      setReply(await api('/ai/ask', { method: 'POST', token, body: { question: text } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="panel" style={{ borderLeft: '4px solid #e68a00' }}>
        <strong>AI Assistant — STUB mode</strong>
        <p className="muted" style={{ margin: '4px 0 0' }}>
          No external LLM is connected. Answers are computed from live MongoDB records using controlled read-only functions. Consequential actions are never executed automatically.
        </p>
      </div>
      <div className="chips">
        {PROMPTS.map((p) => (
          <button key={p} className="chip" onClick={() => ask(p)} disabled={busy}>{p}</button>
        ))}
      </div>
      <form className="panel row" onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <input
          placeholder="Ask about sales, best sellers, weak items, order sources, low stock, or customer feedback..."
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          style={{ flex: 1 }}
        />
        <button disabled={busy}>{busy ? 'Checking...' : 'Ask'}</button>
      </form>
      {error && <p className="error">{error}</p>}
      {reply && (
        <div className="panel">
          <div className="row">
            <strong>Answer</strong>
            <span className="badge">{reply.provider}</span>
          </div>
          <p>{reply.text}</p>
          {reply.proposedActions && reply.proposedActions.length > 0 && (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #eee' }}>
              <strong>Proposed actions (human approval required — not executed):</strong>
              <ul>
                {reply.proposedActions.map((a, idx) => (
                  <li key={idx}>Reorder <strong>{a.ingredient}</strong> — <span className="muted">{a.note}</span></li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
