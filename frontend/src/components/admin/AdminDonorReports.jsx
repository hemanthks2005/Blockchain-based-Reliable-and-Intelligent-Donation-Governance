import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAllDisputes } from '../../services/governance.service';
import './AdminDonorReports.css';

const reasons = { MISUSE_OF_FUNDS: 'Misuse of funds', SUSPICIOUS_ACTIVITY: 'Suspicious activity', FAKE_DOCUMENTATION: 'False documentation', INACTION_NO_PROGRESS: 'No project progress', OTHER: 'Other concern' };
export function AdminDonorReports() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [reason, setReason] = useState('ALL');
  const [page, setPage] = useState(1);
  const load = async () => {
    setLoading(true); setError('');
    try {
      const disputes = await fetchAllDisputes();
      setReports(disputes.flatMap(dispute => (dispute.reports || []).map(report => ({ ...report, campaign: dispute.campaignTitle, beneficiary: dispute.beneficiaryName, status: dispute.status })))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
    } catch (e) { setError(e.message || 'Reports could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); const refresh = () => load(); window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh); }, []);
  const filtered = reports.filter(r => (reason === 'ALL' || r.reason === reason) && `${r.campaign} ${r.beneficiary} ${r.donorName} ${r.details}`.toLowerCase().includes(query.toLowerCase().trim()));
  const pages = Math.max(1, Math.ceil(filtered.length / 8));
  const current = Math.min(page, pages);
  return <section className="admin-donor-reports" aria-labelledby="donor-reports-heading">
    <header><div><p className="report-eyebrow">CAMPAIGN OVERSIGHT</p><h1 id="donor-reports-heading">Donor reports</h1><p>Review concerns submitted by donors, including their descriptions and observations.</p></div><button className="btn-secondary" onClick={load} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh reports'}</button></header>
    <div className="report-overview"><strong>{reports.length}</strong><span>reports received</span><Link to="/admin#release">View campaign governance →</Link></div>
    {error && <p role="alert">{error} <button onClick={load}>Retry</button></p>}
    <div className="report-filters"><label>Search reports<input type="search" placeholder="Campaign, donor or report description" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} /></label><label>Reason<select value={reason} onChange={e => { setReason(e.target.value); setPage(1); }}><option value="ALL">All reasons</option>{Object.entries(reasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
    {loading && !reports.length ? <p role="status">Loading donor reports…</p> : !filtered.length ? <p className="report-empty">{reports.length ? 'No reports match your filters.' : error ? 'Reports are unavailable. Please retry.' : 'No donor reports have been submitted yet.'}</p> : <div className="report-list">{filtered.slice((current - 1) * 8, current * 8).map((report, index) => <article key={report._id || `${report.campaign}-${report.donorId}-${index}`}>
      <div className="report-card-heading"><h2>{report.campaign}</h2><span>{report.status?.startsWith('RESOLVED_') ? 'Campaign review finalized' : 'Campaign review active'}</span></div>
      <p className="report-meta">{report.beneficiary} · Submitted {report.createdAt ? new Date(report.createdAt).toLocaleString('en-IN') : 'date unavailable'}</p>
      <dl><div><dt>Reported by</dt><dd>{report.donorName || 'Donor'}{report.donorEmail && <small>{report.donorEmail}</small>}</dd></div><div><dt>Reason</dt><dd>{reasons[report.reason] || report.reason}</dd></div></dl>
      <h3>Report description</h3><p className="report-description">{report.details || 'No description provided.'}</p>
    </article>)}</div>}
    {filtered.length > 0 && <footer><span>{filtered.length} reports · Page {current} of {pages}</span><div><button className="btn-secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button><button className="btn-secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button></div></footer>}
  </section>;
}
