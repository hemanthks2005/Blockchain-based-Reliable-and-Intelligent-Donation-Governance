import React, { useEffect, useState } from 'react';
import './CampaignVotePrompt.css';
import { votingApi } from '../../services/voting.service';

export function CampaignVotePrompt({ campaignId, donationId, title, onDone, onCompleteChange }) {
  const [eligibility, setEligibility] = useState(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => {
    setError('');
    votingApi(`/campaigns/${campaignId}/eligibility${donationId ? `?donationId=${encodeURIComponent(donationId)}` : ''}`).then(setEligibility).catch(e => setError(e.message));
  };
  useEffect(load, [campaignId, donationId]);
  const complete = !!((eligibility?.hasVoted && !eligibility.canVote) || eligibility?.resolved);
  useEffect(() => { onCompleteChange?.(complete); }, [complete, onCompleteChange]);
  const submit = async () => {
    if (!choice || busy || !eligibility?.canVote) return;
    setBusy(true); setError('');
    try {
      const result = await votingApi(`/campaigns/${campaignId}/votes`, 'POST', { choice, donationId });
      setEligibility({ ...result, canVote: false });
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return <section className="campaign-vote-prompt" aria-labelledby="campaign-vote-title">
    <p className="campaign-vote-thanks">Thank you for your support</p>
    <h2 id="campaign-vote-title">{eligibility?.hasVoted && !eligibility.canVote ? 'Thank you for your review' : 'Share your campaign review'}</h2>
    <p className="campaign-vote-name">{title}</p>
    {!(eligibility?.hasVoted && !eligibility.canVote) && <p className="campaign-vote-intro">Based on the campaign details, do you believe this campaign is genuine?</p>}
    {error && <div role="alert"><p>{error}</p><button onClick={load} disabled={busy}>Retry</button></div>}
    {!eligibility && !error && <p role="status">Checking your voting eligibility…</p>}
    {eligibility?.hasVoted && !eligibility.canVote ? <div role="status"><p>Your review has been saved as <strong>{eligibility.choice === 'FRAUD' ? 'Fraud' : 'Genuine'}</strong>.</p><p className="campaign-vote-intro">This is your current review for this campaign. Thank you for sharing your feedback.</p></div>
      : eligibility?.canVote ? <>
        <fieldset disabled={busy}><legend>Choose your review</legend>
          {['GENUINE', 'FRAUD'].map(value => <label key={value} className={`campaign-vote-option${choice === value ? ' is-selected' : ''}`}>
            <input type="radio" name="campaign-verdict" value={value} checked={choice === value} onChange={() => setChoice(value)} />
            <span><strong>{value === 'GENUINE' ? 'Genuine' : 'Fraud'}</strong>
              <span>{value === 'GENUINE' ? 'The campaign information appears credible and trustworthy.' : 'The campaign information appears false or misleading.'}</span>
            </span>
          </label>)}
        </fieldset>
        <p className="campaign-vote-note">Your latest review replaces your previous vote for this campaign.</p>
        <button className="btn btn-primary campaign-vote-submit" disabled={!choice || busy} onClick={submit}>{busy ? 'Submitting…' : 'Submit review'}</button>
      </> : eligibility && <p>{eligibility.resolved ? 'This campaign review has already been resolved.' : 'Voting becomes available when your donation is confirmed.'}</p>}
    {((eligibility?.hasVoted && !eligibility.canVote) || eligibility?.resolved) && <button className="campaign-vote-later" disabled={busy} onClick={onDone}>View your receipt</button>}
  </section>;
}
