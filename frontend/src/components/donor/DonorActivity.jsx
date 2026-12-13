import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import './DonorExperience.css';

const paid = new Set(['CONFIRMED', 'ALLOCATED', 'COMPLETED']);
const pending = new Set(['CREATED', 'SUBMITTED', 'PENDING_CONFIRMATION']);
const labels = { CONFIRMED: 'Paid', ALLOCATED: 'Allocated', COMPLETED: 'Completed', CREATED: 'Pending', SUBMITTED: 'Processing', PENDING_CONFIRMATION: 'Processing', REFUNDED: 'Refunded', FAILED: 'Failed', CANCELLED: 'Cancelled' };
const money = amount => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(amount) || 0);
const date = value => value && Number.isFinite(+new Date(value)) ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Date unavailable';
const reference = item => item.blockchainTxHash || item.txHash || item.razorpayPaymentId || item.paymentId || '';
const title = item => item.requestTitle || item.requestId?.title || 'Campaign donation';

function Refund({ item }) {
  if (!item.refund) return null;
  return <span className="donor-secondary" style={{ color: item.refund.status === 'COMPLETED' ? '#047857' : '#ad6500' }}>
    {item.refund.status === 'COMPLETED' ? 'Refunded' : 'Refund pending'}: {money(item.refund.amount)}
    {item.refund.reference && <span className="donor-secondary">Refund reference: {item.refund.reference}</span>}
  </span>;
}

function Status({ value }) {
  const tone = paid.has(value) ? 'paid' : pending.has(value) ? 'pending' : value === 'REFUNDED' ? 'refunded' : 'neutral';
  return <span className={`donor-status donor-status-${tone}`}>{labels[value] || 'Unknown status'}</span>;
}

export function DonorActivity({ donations, loading, error, onRefresh, onTrack, mode = 'donations', compact = false }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [search, filter, mode]);
  const items = useMemo(() => [...donations].sort((a, b) => (+new Date(b.createdAt) || 0) - (+new Date(a.createdAt) || 0)).filter(item => {
    const query = search.trim().toLowerCase();
    const matches = !query || `${title(item)} ${item.beneficiaryName || ''} ${reference(item)} ${item.amount || ''}`.toLowerCase().includes(query);
    return matches && (filter === 'ALL' || filter === 'PAID' && paid.has(item.status) || filter === 'PENDING' && pending.has(item.status) || filter === item.status || filter === 'REFUND_PENDING' && item.refund?.status === 'PENDING' || filter === 'REFUNDED' && item.refund?.status === 'COMPLETED');
  }), [donations, search, filter]);
  const pageSize = compact ? 4 : 8;
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = compact ? 1 : Math.min(page, pages);
  const shown = items.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const paidAmount = donations.reduce((sum, item) => sum + (paid.has(item.status) ? Number(item.amount) || 0 : 0), 0);
  const refundedAmount = donations.reduce((sum, item) => sum + (item.refund?.status === 'COMPLETED' ? item.refund.amount : 0), 0);
  const refundPendingAmount = donations.reduce((sum, item) => sum + (item.refund?.status === 'PENDING' ? item.refund.amount : 0), 0);
  const pendingCount = donations.filter(item => pending.has(item.status)).length;
  const isTransactions = mode === 'transactions';
  const heading = compact ? 'Recent donations' : isTransactions ? 'Transaction history' : 'My donations';
  const detailsButton = item => <button className="donor-button donor-button-light" onClick={() => onTrack(item)} aria-label={`View details for ${title(item)} on ${date(item.createdAt)}`}>View details <span aria-hidden="true">↗</span></button>;

  return <section className={`donor-activity ${compact ? 'donor-activity-compact' : ''}`} aria-label={heading}>
    {!compact && <Link to="/donor" className="donor-back">← Back to dashboard</Link>}
    <header className="donor-section-heading">
      <div>{!compact && <p className="donor-eyebrow">YOUR GIVING</p>}
        {compact ? <h2>{heading}</h2> : <h1>{heading}</h1>}
        <p>{isTransactions ? 'Your payment dates, amounts and references, in one place.' : compact ? 'Your latest contributions and their current status.' : 'Follow the campaigns you support and the status of each contribution.'}</p>
      </div>
      {compact ? <Link to="/donor#donations" className="donor-text-link">View all donations →</Link> : <button className="donor-button donor-button-light" onClick={onRefresh} disabled={loading}>{loading ? 'Updating…' : '↻ Refresh'}</button>}
    </header>
    {!compact && <div className="donor-activity-stats">
      <div><span>{isTransactions ? 'Transactions' : 'Contributions'}</span><strong>{donations.length}</strong></div>
      <div><span>Paid amount</span><strong>{money(paidAmount)}</strong></div>
      <div><span>Pending payments</span><strong>{pendingCount}</strong></div>
      <div><span>Refunded amount</span><strong>{money(refundedAmount)}</strong></div>
      <div><span>Refund pending</span><strong>{money(refundPendingAmount)}</strong></div>
    </div>}
    {error && <div className="donor-error" role="alert"><span>{error}</span><button className="donor-button donor-button-light" onClick={onRefresh} disabled={loading}>Try again</button></div>}
    {!compact && <div className="donor-activity-filters">
      <label><span>Search {isTransactions ? 'transactions' : 'donations'}</span><input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Campaign name or payment reference" /></label>
      <label><span>Payment status</span><select value={filter} onChange={e => setFilter(e.target.value)}><option value="ALL">All statuses</option><option value="PAID">Paid</option><option value="PENDING">Pending</option><option value="REFUND_PENDING">Refund pending</option><option value="REFUNDED">Refunded</option><option value="FAILED">Failed</option><option value="CANCELLED">Cancelled</option></select></label>
    </div>}
    <div className="donor-activity-content" aria-busy={loading}>
      {loading && !donations.length ? <div className="donor-loading" role="status"><span className="donor-skeleton" /><span className="donor-skeleton" /><span className="donor-skeleton" /><p>Loading your {isTransactions ? 'transactions' : 'donations'}…</p></div> : !shown.length ? <div className="donor-empty"><h3>{search || filter !== 'ALL' ? 'No matching records' : error ? 'Records are unavailable' : 'Your giving journey starts here'}</h3><p>{search || filter !== 'ALL' ? 'Try another campaign name, reference or payment status.' : error ? 'Use Try again to reload your records.' : 'Your contributions will appear here after you donate to a campaign.'}</p>{search || filter !== 'ALL' ? <button className="donor-button donor-button-light" onClick={() => { setSearch(''); setFilter('ALL'); }}>Clear filters</button> : !error && <Link className="donor-button" to="/campaigns">Explore campaigns</Link>}</div> : <>
        <div className="donor-activity-table-wrap"><table className="donor-activity-table"><caption className="donor-sr-only">{heading}</caption><thead><tr><th>Date</th><th>Campaign</th><th>Amount</th><th>Status</th>{!compact && <th>Payment reference</th>}<th><span className="donor-sr-only">Details</span></th></tr></thead><tbody>{shown.map(item => <tr key={item._id || item.donationId}>
          <td className="donor-date">{date(item.createdAt)}</td><td><strong>{title(item)}</strong><span className="donor-secondary">{item.beneficiaryName || 'Beneficiary'}</span></td><td className="donor-amount">{money(item.amount)}<span className="donor-secondary">{item.paymentMethod || 'Payment'}</span></td><td><Status value={item.status} /><Refund item={item} /></td>{!compact && <td className="donor-reference"><code title={reference(item)}>{reference(item) || (pending.has(item.status) ? 'Awaiting payment' : 'Not available')}</code></td>}<td>{detailsButton(item)}</td>
        </tr>)}</tbody></table></div>
        <div className="donor-activity-mobile">{shown.map(item => <article key={item._id || item.donationId}><div className="donor-mobile-row"><strong>{title(item)}</strong><strong>{money(item.amount)}</strong></div><div className="donor-mobile-row"><span className="donor-secondary">{date(item.createdAt)}</span><Status value={item.status} /></div>{!compact && <p className="donor-reference"><code>{reference(item) || (pending.has(item.status) ? 'Awaiting payment' : 'No payment reference')}</code></p>}<Refund item={item} />{detailsButton(item)}</article>)}</div>
      </>}
    </div>
    {!compact && items.length > 0 && <footer className="donor-pagination"><span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, items.length)} of {items.length}</span><div><button className="donor-button donor-button-light" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage} of {pages}</span><button className="donor-button donor-button-light" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</button></div></footer>}
  </section>;
}
