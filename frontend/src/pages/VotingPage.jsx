import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { votingApi } from '../services/voting.service';
import { votingPath } from '../routes/votingPaths';
import './VotingPage.css';

const blank = () => ({ title: '', description: '', options: 'Approve\nReject', startDate: '', endDate: '', eligibility: 'ALL', eligibleUserIds: '', allowVoteChange: false, resultsVisibility: 'AFTER_CLOSE' });
const localDate = value => { const d = new Date(value); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const dateLabel = value => new Date(value).toLocaleString();

export function VotingPage() {
  const { id } = useParams();
  const { role, isAuthenticated } = useAuth();
  const admin = role === 'ADMIN';
  const listPath = votingPath(role);
  const dashboardPath = listPath.replace(/\/voting$/, '');
  const [sessions, setSessions] = useState([]);
  const [current, setCurrent] = useState(null);
  const [stats, setStats] = useState(null);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selection, setSelection] = useState('');
  const [editor, setEditor] = useState(null);
  const [form, setForm] = useState(blank);
  const [confirmClose, setConfirmClose] = useState(false);
  const load = useCallback(async () => {
    if (id) {
      const data = await votingApi(`/${id}`); setCurrent(data);
      if (admin) setStats(await votingApi(`/${id}/statistics`));
    } else setSessions(await votingApi(filter ? `?status=${filter}` : ''));
  }, [id, admin, filter]);
  useEffect(() => {
    let alive = true;
    setLoading(true); setError(''); setSelection(''); setCurrent(null); setEditor(null);
    load().catch(e => { if (alive) setError(e.message); }).finally(() => { if (alive) setLoading(false); });
    const timer = setInterval(() => { load().catch(e => { if (alive) setError(e.message); }); }, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [load]);
  async function run(work) {
    setBusy(true); setError(''); setMessage('');
    try { await work(); await load(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const change = event => setForm(prev => ({ ...prev, [event.target.name]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const edit = session => {
    setEditor(session || 'new');
    setForm(session ? { ...session, options: session.options.map(o => o.label).join('\n'), startDate: localDate(session.startDate), endDate: localDate(session.endDate), eligibleUserIds: session.eligibleUserIds.join(', ') } : blank());
  };
  const save = event => {
    event.preventDefault();
    run(async () => {
      const payload = { ...form, options: form.options.split('\n').map(s => s.trim()).filter(Boolean), startDate: new Date(form.startDate).toISOString(), endDate: new Date(form.endDate).toISOString(), eligibleUserIds: form.eligibility === 'ALLOWLIST' ? form.eligibleUserIds.split(/[\s,]+/).filter(Boolean) : [] };
      await votingApi(editor === 'new' ? '' : `/${editor.id}`, editor === 'new' ? 'POST' : 'PATCH', payload);
      setEditor(null); setMessage('Draft saved. Publish it when you are ready.');
    });
  };
  const action = name => run(async () => { await votingApi(`/${current.id}/actions`, 'POST', { action: name }); setConfirmClose(false); setMessage(`Session ${name === 'publish' ? 'published' : name === 'close' ? 'closed' : 'updated'}.`); });
  return <div className="voting-page">
    <nav className="voting-back-nav" aria-label="Voting navigation">
      <Link className="voting-back-link" to={id ? listPath : dashboardPath}>
        <span aria-hidden="true">←</span> {id ? 'Back to voting sessions' : 'Back to dashboard'}
      </Link>
    </nav>
    <header className="voting-heading"><div><p className="voting-eyebrow">BRIDGE COMMUNITY GOVERNANCE</p><h1>{id ? 'Voting session' : 'Community voting'}</h1><p>Make your voice count. One eligible member, one vote.</p></div><div className="voting-actions">{!id && admin && <button onClick={() => edit(null)} disabled={busy}>Create voting session</button>}<button className="secondary" disabled={busy || loading} onClick={() => run(load)}>Refresh</button></div></header>
    {error && <div className="voting-notice error" role="alert">{error}</div>}
    {message && <div className="voting-notice success" role="status">{message}</div>}
    {editor && <section className="voting-panel"><h2>{editor === 'new' ? 'Create a draft' : 'Edit draft'}</h2><form className="voting-form" onSubmit={save}>
      <label>Title<input name="title" value={form.title} onChange={change} required maxLength={160} /></label>
      <label>Description<textarea name="description" value={form.description} onChange={change} required maxLength={5000} rows={3} /></label>
      <label>Options — one per line (2–20)<textarea name="options" value={form.options} onChange={change} required rows={4} /></label>
      <div className="voting-columns"><label>Starts (your local time)<input name="startDate" type="datetime-local" value={form.startDate} onChange={change} required /></label><label>Ends (your local time)<input name="endDate" type="datetime-local" value={form.endDate} onChange={change} required /></label></div>
      <div className="voting-columns"><label>Eligible members<select name="eligibility" value={form.eligibility} onChange={change}><option value="ALL">All active accounts</option><option value="DONOR">Donors</option><option value="BENEFICIARY">Beneficiaries</option><option value="ALLOWLIST">Specific user IDs</option></select></label><label>Results visible<select name="resultsVisibility" value={form.resultsVisibility} onChange={change}><option value="LIVE">During voting</option><option value="AFTER_CLOSE">After voting closes</option><option value="ADMIN_ONLY">Administrators only</option></select></label></div>
      {form.eligibility === 'ALLOWLIST' && <label>Eligible user IDs (comma separated)<textarea name="eligibleUserIds" value={form.eligibleUserIds} onChange={change} required /></label>}
      <label className="voting-check"><input type="checkbox" name="allowVoteChange" checked={form.allowVoteChange} onChange={change} />Allow members to change their vote before closing</label>
      <div className="voting-actions"><button disabled={busy} type="submit">{busy ? 'Saving…' : 'Save draft'}</button><button type="button" className="secondary" onClick={() => setEditor(null)}>Cancel</button></div>
    </form></section>}
    {loading && <p role="status">Loading voting sessions…</p>}
    {!id && <><label className="voting-filter">Show sessions<select value={filter} onChange={e => setFilter(e.target.value)}><option value="">All</option>{['ACTIVE', 'UPCOMING', 'CLOSED', 'PAUSED', ...(admin ? ['DRAFT'] : [])].map(s => <option key={s}>{s}</option>)}</select></label><div className="voting-grid">{sessions.map(s => <article className="voting-panel" key={s.id}><span className={`voting-badge ${s.status.toLowerCase()}`}>{s.status}</span><h2><Link to={votingPath(role, s.id)}>{s.title}</Link></h2><p className="voting-description">{s.description}</p><p>Closes {dateLabel(s.endDate)}</p><p>{s.options.length} options · {s.hasVoted ? 'Your vote is recorded' : s.isEligible ? 'You are eligible' : 'Eligibility required'}</p><Link className="voting-link" to={votingPath(role, s.id)}>View session →</Link></article>)}</div>{!loading && !error && !sessions.length && <section className="voting-panel">No voting sessions match this view.</section>}</>}
    {id && current && <><section className="voting-panel"><span className={`voting-badge ${current.status.toLowerCase()}`}>{current.status}</span><h2>{current.title}</h2><p className="voting-description">{current.description}</p><p>Starts {dateLabel(current.startDate)} · Closes {dateLabel(current.endDate)}</p><p>Eligibility: {current.eligibility === 'ALL' ? 'All active accounts' : current.eligibility === 'ALLOWLIST' ? 'Invited members' : current.eligibility.toLowerCase()} · Vote changes {current.allowVoteChange ? 'allowed before closing' : 'disabled'}</p>
      {current.hasVoted && <p className="voting-notice success" role="status">✓ Your recorded choice: {current.options.find(o => o.id === current.userOptionId)?.label}</p>}
      {!isAuthenticated ? <p><Link to="/login">Sign in</Link> to check eligibility and vote.</p> : !current.isEligible ? <p>You do not meet this session’s eligibility rules.</p> : current.status === 'ACTIVE' && (!current.hasVoted || current.allowVoteChange) ? <form onSubmit={e => { e.preventDefault(); run(async () => { const result = await votingApi(`/${id}/votes`, 'POST', { optionId: selection }); setCurrent(result.session); setMessage(result.message); setSelection(''); }); }}><fieldset disabled={busy}><legend>{current.hasVoted ? 'Change your vote' : 'Choose one option'}</legend>{current.options.map(o => <label className="voting-option" key={o.id}><input type="radio" name="option" value={o.id} checked={selection === o.id} onChange={e => setSelection(e.target.value)} required />{o.label}</label>)}</fieldset><button disabled={busy || !selection}>{busy ? 'Recording…' : current.hasVoted ? 'Update vote' : 'Submit vote'}</button></form> : <p>{current.status === 'ACTIVE' ? 'Your vote is final for this session.' : 'Voting is currently unavailable.'}</p>}
    </section>
    <section className="voting-panel"><h2>Results</h2>{current.resultsVisible ? <><p><strong>{current.totalVotes}</strong> total votes</p>{current.options.map(o => <div className="voting-result" key={o.id}><div><span>{o.label}</span><strong>{o.count} ({o.percentage}%)</strong></div><progress max={100} value={o.percentage} aria-label={`${o.label}: ${o.percentage}%`} /></div>)}</> : <p>{current.resultsVisibility === 'AFTER_CLOSE' ? 'Results will be available when voting closes.' : 'Results are restricted to administrators.'}</p>}<small>Updates every 15 seconds.</small></section>
    {admin && <section className="voting-panel"><h2>Administration</h2><div className="voting-actions">{current.status === 'DRAFT' && <><button disabled={busy} onClick={() => edit(current)}>Edit draft</button><button disabled={busy} onClick={() => action('publish')}>Publish / schedule</button></>}{current.status === 'UPCOMING' && <button disabled={busy} onClick={() => action('start')}>Start now</button>}{current.status === 'ACTIVE' && <button disabled={busy} onClick={() => action('pause')}>Pause voting</button>}{current.status === 'PAUSED' && <button disabled={busy} onClick={() => action('resume')}>Resume voting</button>}{current.status !== 'DRAFT' && current.status !== 'CLOSED' && <button className="danger" disabled={busy} onClick={() => setConfirmClose(true)}>Close session</button>}</div>
      {confirmClose && <div className="voting-notice" role="alert"><p>Close this session permanently? Further votes and changes will be blocked.</p><button disabled={busy} onClick={() => action('close')}>Confirm close</button> <button className="secondary" onClick={() => setConfirmClose(false)}>Cancel</button></div>}
      {stats && <><h3>Participation</h3><p>{stats.totalVotes} ballots · {stats.eligibleUsers} currently eligible accounts · {stats.participationPercentage}% participation</p><h3>Recent audit events and denied attempts</h3><div className="voting-table"><table><thead><tr><th>Time</th><th>Action</th><th>Role</th><th>Details</th></tr></thead><tbody>{stats.auditLogs.map(log => <tr key={log._id}><td>{dateLabel(log.timestamp)}</td><td>{log.action}</td><td>{log.actorRole}</td><td>{log.metadata?.reason || '—'}</td></tr>)}</tbody></table>{!stats.auditLogs.length && <p>No audit events yet.</p>}</div></>}
    </section>}</>}
  </div>;
}
