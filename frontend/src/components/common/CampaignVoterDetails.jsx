import React, { useState } from 'react';
import './CampaignVoterDetails.css';

export function CampaignVoterDetails({ details, onRefresh, loading }) {
  const [filter, setFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const rows = details.rows.filter(row => filter === 'ALL' || (filter === 'PENDING' ? row.eligible && !row.choice : !!row.choice));
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const current = Math.min(page, pages);
  return <section className="campaign-voter-details" aria-label="Campaign voters and results">
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <h3>Donor voting details</h3>
      <button className="btn-secondary" onClick={onRefresh} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh votes'}</button>
    </div>
    <div className="voter-summary-grid">
      <div><span>Eligible donors</span><strong>{details.eligibleDonors}</strong></div>
      <div><span>Votes received</span><strong>{details.totalVotes}</strong></div>
      <div className="voter-summary-genuine"><span>Genuine</span><strong>{details.genuinePercentage}%</strong></div>
      <div className="voter-summary-fraud"><span>Fraud</span><strong>{details.fraudPercentage}%</strong></div>
    </div>
    <div className="voter-result-bar" aria-label={`Genuine ${details.genuinePercentage}%, Fraud ${details.fraudPercentage}%`}>
      <span style={{ width: `${details.genuinePercentage}%`, background: '#059669' }} /><span style={{ width: `${details.fraudPercentage}%`, background: '#dc5663' }} />
    </div>
    <p style={{ color: '#64748b', fontSize: '.82rem' }}>Percentages use submitted votes. Each donor’s latest review counts once.</p>
    <label>Show donors <select value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }} style={{ margin: '8px' }}>
      <option value="ALL">All donors</option><option value="VOTED">Voted</option><option value="PENDING">Not yet voted</option>
    </select></label>
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
        <thead><tr>{['Donor', 'Eligibility', 'Latest review', 'Last voted'].map(label => <th key={label} style={{ padding: 12, borderBottom: '1px solid #dce5e2' }}>{label}</th>)}</tr></thead>
        <tbody>{rows.slice((current - 1) * 10, current * 10).map(row => <tr key={row.donorId}>
          <td style={{ padding: 12 }}>{row.name}</td><td style={{ padding: 12 }}>{row.eligible ? 'Eligible' : 'Inactive'}</td>
          <td style={{ padding: 12 }}><span className={`voter-status ${(row.choice || 'pending').toLowerCase()}`}>{row.choice || 'Not yet voted'}</span></td><td style={{ padding: 12 }}>{row.votedAt ? new Date(row.votedAt).toLocaleString() : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p>No donors match this filter.</p>}
    {pages > 1 && <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
      <button disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button><span>Page {current} of {pages}</span><button disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button>
    </div>}
  </section>;
}
