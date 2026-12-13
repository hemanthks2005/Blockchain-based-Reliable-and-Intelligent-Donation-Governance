import React, { useEffect, useRef } from 'react';
import '../donor/DonorExperience.css';

const statusLabels = { CREATED: 'Pending payment', SUBMITTED: 'Processing', PENDING_CONFIRMATION: 'Awaiting confirmation', CONFIRMED: 'Paid', ALLOCATED: 'Allocated', COMPLETED: 'Completed', REFUNDED: 'Refunded', FAILED: 'Failed', CANCELLED: 'Cancelled' };
const formatDate = value => value && Number.isFinite(+new Date(value)) ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded';

export function DonationTrackingModal({ isOpen, onClose, donation }) {
  const panel = useRef(null);
  const closeButton = useRef(null);
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const onKey = event => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        const buttons = panel.current?.querySelectorAll('button:not([disabled]), a[href], input, select, textarea');
        if (!buttons?.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen, onClose]);
  if (!isOpen || !donation) return null;
  const reference = donation.blockchainTxHash || donation.txHash || donation.razorpayPaymentId || donation.paymentId;
  const onChain = !!(donation.blockchainTxHash || donation.blockNumber != null || donation.onChainDonationId != null);
  const amount = new Intl.NumberFormat('en-IN', { style: 'currency', currency: donation.currency || 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(donation.amount) || 0);
  return <div className="donor-detail-overlay" onClick={onClose}>
    <section ref={panel} className="donor-detail-panel" role="dialog" aria-modal="true" aria-labelledby="donation-detail-title" aria-describedby="donation-detail-description" onClick={event => event.stopPropagation()}>
      {donation.refund && <div className="donor-refund-detail" role="status" style={{ padding: 16, background: '#f6f8fb', borderRadius: 12, marginBottom: 16 }}>
        <strong>{donation.refund.status === 'COMPLETED' ? 'Refund completed' : 'Refund pending'}</strong>
        <p>Amount: {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(donation.refund.amount)}</p>
        <p>{donation.refund.status === 'COMPLETED' ? 'The refund is recorded as completed.' : 'Your refund has been queued. The payment provider has not confirmed a return yet.'}</p>
        {donation.refund.reference && <p>Refund reference: {donation.refund.reference}</p>}
      </div>}
      <header className="donor-section-heading"><div><p className="donor-eyebrow">YOUR CONTRIBUTION</p><h2 id="donation-detail-title">Donation details</h2><p id="donation-detail-description">{donation.requestTitle || donation.requestId?.title || 'Campaign donation'}</p></div><button ref={closeButton} type="button" className="donor-button donor-button-light" onClick={onClose} aria-label="Close donation details">✕</button></header>
      <div className="donor-detail-amount"><strong>{amount}</strong><span className="donor-status donor-status-neutral">{statusLabels[donation.status] || 'Status unavailable'}</span></div>
      <dl className="donor-detail-fields"><div><dt>Beneficiary</dt><dd>{donation.beneficiaryName || 'Not recorded'}</dd></div><div><dt>Date</dt><dd>{formatDate(donation.createdAt)}</dd></div><div><dt>Payment method</dt><dd>{donation.paymentMethod || 'Not recorded'}</dd></div><div><dt>{onChain ? 'Transaction reference' : 'Payment reference'}</dt><dd><code>{reference || (donation.status === 'CREATED' ? 'Awaiting payment' : 'Not recorded')}</code></dd></div>
        {donation.blockNumber != null && <div><dt>Block number</dt><dd>{donation.blockNumber}</dd></div>}
        {donation.contractAddress && <div><dt>Smart contract</dt><dd><code>{donation.contractAddress}</code></dd></div>}
        {donation.onChainDonationId != null && <div><dt>On-chain donation ID</dt><dd>{donation.onChainDonationId}</dd></div>}
        {donation.gasUsed != null && <div><dt>Gas used</dt><dd>{donation.gasUsed}</dd></div>}
      </dl>
      <div className="donor-detail-timeline"><h3>Donation updates</h3>{donation.timeline?.length ? <ol>{donation.timeline.map((entry, index) => <li key={index}><strong>{String(entry.event || 'Update').replaceAll('_', ' ')}</strong>{entry.details && <p>{entry.details}</p>}<time>{formatDate(entry.timestamp)}</time></li>)}</ol> : <p>No additional updates have been recorded for this donation.</p>}</div>
      <footer className="donor-detail-footer"><button type="button" className="donor-button" onClick={onClose}>Done</button></footer>
    </section>
  </div>;
}
