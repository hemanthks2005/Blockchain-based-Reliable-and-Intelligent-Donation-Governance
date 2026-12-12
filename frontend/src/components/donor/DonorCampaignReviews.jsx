import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { GovernanceDisputeCard } from '../common/GovernanceDisputeCard';
import './DonorExperience.css';

const campaignId = value => typeof value === 'object' ? value?._id || value?.id : value;
const reviewStates = new Set(['FROZEN_PENDING_EVIDENCE', 'EVIDENCE_SUBMITTED', 'VOTING_OPEN']);

export function DonorCampaignReviews({ disputes, donations, loading, error, onRefresh }) {
  const [selectedId, setSelectedId] = useState(null);
  const supported = new Set(donations.filter(d => ['CONFIRMED', 'ALLOCATED', 'COMPLETED'].includes(d.status) && Number(d.amount) > 0).map(d => String(campaignId(d.requestId))));
  const seen = new Set();
  const reviews = disputes.filter(d => {
    const id = String(campaignId(d.campaignId));
    if (!reviewStates.has(d.status) || !supported.has(id) || seen.has(id)) return false;
    seen.add(id); return true;
  });
  const selected = reviews.find(d => String(campaignId(d.campaignId)) === selectedId);
  return <section className="donor-review-section" aria-label="Campaign reviews">
    <header className="donor-section-heading"><div><p className="donor-eyebrow">CAMPAIGNS YOU SUPPORT</p><h2>Campaign reviews <span className="donor-count">{reviews.length}</span></h2><p>Review evidence for campaigns you donated to. One final vote: Genuine or Fraud.</p></div><Link to="/donor/voting" className="donor-text-link">Voting sessions →</Link></header>
    {error && <div className="donor-error" role="alert"><span>{error}</span><button className="donor-button donor-button-light" onClick={onRefresh} disabled={loading}>Try again</button></div>}
    {loading && (!disputes.length || !donations.length) ? <p className="donor-review-empty" role="status">Checking for campaign reviews…</p> : !reviews.length ? <div className="donor-review-empty"><span aria-hidden="true">✓</span><div><strong>No campaign reviews need your attention</strong><p>Reviews for campaigns you have donated to will appear here.</p></div></div> : <ul className="donor-review-list">{reviews.map(review => {
      const id = String(campaignId(review.campaignId));
      const awaitingEvidence = review.status === 'FROZEN_PENDING_EVIDENCE';
      const expired = review.voting?.endDate && new Date(review.voting.endDate) <= new Date();
      const status = awaitingEvidence ? 'Awaiting evidence' : expired ? 'Voting ended' : 'Voting open';
      return <li key={id}><div className="donor-review-icon" aria-hidden="true">{awaitingEvidence ? '◷' : expired ? '✓' : '⚖'}</div><div className="donor-review-description"><strong>{review.campaignTitle || review.campaignId?.title || 'Campaign review'}</strong><span>{awaitingEvidence ? 'The beneficiary is preparing supporting documents.' : expired ? 'The voting period has ended. Awaiting a decision.' : 'Evidence is ready for you to review.'}</span></div><span className={`donor-status ${awaitingEvidence ? 'donor-status-pending' : expired ? 'donor-status-neutral' : 'donor-status-paid'}`}>{status}</span><button className="donor-button donor-button-light" aria-expanded={selectedId === id} aria-controls="donor-review-detail" onClick={() => setSelectedId(selectedId === id ? null : id)}>{selectedId === id ? 'Close review' : 'Review campaign'}</button></li>;
    })}</ul>}
    {selected && <div id="donor-review-detail" className="donor-review-detail"><GovernanceDisputeCard key={selectedId} campaignId={selectedId} onStatusChange={onRefresh} /></div>}
  </section>;
}
