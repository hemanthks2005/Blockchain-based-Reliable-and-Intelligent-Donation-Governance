import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { DonationModal } from '../components/common/DonationModal';
import { ReportCampaignModal } from '../components/common/ReportCampaignModal';
import { getCampaignImage } from '../utils/campaignImage';
import * as govService from '../services/governance.service';
import './CampaignsListPage.css';

function categoryFor(title, description) {
  const image = getCampaignImage(title, description);
  return { '/images/campaign_education.jpg': 'Education', '/images/campaign_healthcare.jpg': 'Healthcare', '/images/campaign_clean_water.jpg': 'Clean water', '/images/campaign_solar.jpg': 'Energy', '/images/campaign_food.jpg': 'Food & essentials' }[image] || 'Community';
}
function formatCampaign(req) {
  const goal = Math.max(0, Number(req.approvedAmount || req.requestedAmount || 0));
  const raised = Math.max(0, Number(req.collectedAmount || 0));
  const description = req.description || req.purpose || 'Support this community initiative and follow its progress.';
  return { ...req, id: req._id || req.id, beneficiary: req.beneficiaryName || req.beneficiaryId?.name || 'Community beneficiary', desc: description, image: req.image || getCampaignImage(req.title, description), category: categoryFor(req.title, description), raisedValue: raised, goalValue: goal, raised: `₹${raised.toLocaleString('en-IN')}`, goal: `₹${goal.toLocaleString('en-IN')}`, percent: goal > 0 ? Math.min(100, Math.round(raised / goal * 100)) : 0, beneficiaryAddress: req.beneficiaryAddress || req.beneficiaryId?.userId?.walletAddress || req.beneficiaryId?.walletAddress, isFrozen: Boolean(req.isFrozen || req.status === 'UNDER_REVIEW') };
}

export function CampaignsListPage() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const category = params.get('category') || 'All causes';
  const sort = params.get('sort') || 'newest';
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [selectedCampaign, setSelectedCampaign] = useState(null);
  const [reportingCampaign, setReportingCampaign] = useState(null);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    govService.fetchRequests('APPROVED').then(items => {
      if (active) setCampaigns((Array.isArray(items) ? items : []).map(formatCampaign));
    }).catch(() => { if (active) setError('We couldn’t load campaigns. Please check your connection and try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);
  function updateFilter(key, value) {
    const next = new URLSearchParams(params);
    if (!value || value === 'All causes' || (key === 'sort' && value === 'newest')) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  }
  function openAction(campaign, action) {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: { pathname: `/campaigns/${campaign.id}` } } });
      return;
    }
    if (action === 'donate') setSelectedCampaign(campaign);
    else setReportingCampaign(campaign);
  }
  const categories = ['All causes', ...new Set(campaigns.map(c => c.category))];
  const visible = campaigns.filter(c => (category === 'All causes' || c.category === category) && `${c.title} ${c.desc} ${c.beneficiary}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => {
    if (sort === 'progress') return b.percent - a.percent;
    if (sort === 'goal') return a.goalValue - b.goalValue;
    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });
  const filtered = Boolean(query || category !== 'All causes');

  return <div className="campaign-directory">
    <section className="directory-intro"><div className="container"><div className="directory-breadcrumb"><Link to="/">Home</Link><span aria-hidden="true">/</span><span>Campaigns</span></div><span className="directory-eyebrow">A cause for every act of kindness</span><h1>Find a cause.<br /><span>Be part of the change.</span></h1><p>Explore approved initiatives, understand their goals, and choose where your support can make a difference.</p><div className="directory-assurance"><span>✓ Reviewed initiatives</span><span>✓ Clear funding goals</span><span>✓ Community oversight</span></div></div></section>
    <section className="container directory-content" aria-label="Browse campaigns">
      <div className="directory-toolbar"><label className="directory-search"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><span className="ux-sr-only">Search campaigns</span><input type="search" placeholder="Search a cause, campaign, or organization" value={query} onChange={e => updateFilter('q', e.target.value)} /></label><label className="directory-sort">Sort by<select value={sort} onChange={e => updateFilter('sort', e.target.value)}><option value="newest">Newest first</option><option value="progress">Most funded (%)</option><option value="goal">Lowest funding goal</option></select></label></div>
      <div className="directory-filters" aria-label="Filter by cause">{categories.map(item => <button key={item} aria-pressed={category === item} onClick={() => updateFilter('category', item)}>{item}</button>)}</div>
      <div className="directory-results"><p role="status" aria-live="polite">{loading ? 'Finding campaigns for you…' : error ? 'Campaigns unavailable' : <><strong>{visible.length}</strong> {visible.length === 1 ? 'campaign' : 'campaigns'}{filtered ? ' matching your search' : ' to explore'}</>}</p>{filtered && <button onClick={() => setParams(sort === 'newest' ? {} : {sort}, {replace:true})}>Clear filters ×</button>}<span>Every contribution starts with a connection.</span></div>
      {loading ? <div className="directory-grid" aria-hidden="true">{[1,2,3].map(i => <div key={i} className="directory-skeleton"><div/><span/><span/><span/></div>)}</div> : error ? <div className="directory-empty" role="alert"><span aria-hidden="true">↻</span><h2>Let’s try that again.</h2><p>{error}</p><button className="btn-primary" onClick={() => setAttempt(n => n + 1)}>Retry loading campaigns</button></div> : !visible.length ? <div className="directory-empty"><span aria-hidden="true">⌕</span><h2>{filtered ? 'No matching campaigns yet.' : 'New causes are on the way.'}</h2><p>{filtered ? 'Try a different search or explore all causes to find your next connection.' : 'Approved campaigns will appear here when they are available.'}</p>{filtered && <button className="btn-secondary" onClick={() => setParams({})}>Explore all causes</button>}</div> : <div className="directory-grid">{visible.map(camp => <article className="directory-card" key={camp.id}>
        <Link className="directory-card-image" to={`/campaigns/${camp.id}`} aria-label={`View ${camp.title}`}><img src={camp.image} alt="" loading="lazy" onError={e=>{ e.currentTarget.onerror=null; e.currentTarget.src='/images/hero_heart_hands.jpg'; }}/><span className={camp.isFrozen ? 'is-frozen' : ''}>{camp.isFrozen ? 'Under review' : camp.isDemo ? 'Demo campaign' : '✓ Approved campaign'}</span></Link>
        <div className="directory-card-body"><span className="directory-category">{camp.category}</span><h2><Link to={`/campaigns/${camp.id}`}>{camp.title}</Link></h2><p className="directory-by">By {camp.beneficiary}</p><p className="directory-description">{camp.desc}</p><div className="directory-funding"><strong>{camp.raised}<small> raised</small></strong><span>{camp.percent}%</span></div><div className="directory-progress" role="progressbar" aria-label={`${camp.title} funding`} aria-valuenow={camp.percent} aria-valuemin={0} aria-valuemax={100}><span style={{width:`${camp.percent}%`}}/></div><p className="directory-goal">Goal <strong>{camp.goal}</strong></p><div className="directory-card-actions"><button className="btn-primary" disabled={camp.isFrozen} onClick={()=>openAction(camp,'donate')}>{camp.isFrozen ? 'Donations paused' : 'Donate now'} <span aria-hidden="true">↗</span></button><Link className="directory-details" to={`/campaigns/${camp.id}`}>Details</Link><button className="directory-report" aria-label={`Report ${camp.title}`} title="Report a concern" onClick={()=>openAction(camp,'report')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M5 21V4m0 0c5-4 9 4 14 0v10c-5 4-9-4-14 0"/></svg></button></div></div>
      </article>)}</div>}
      <aside className="directory-bottom-note"><div><strong>Your confidence matters.</strong><p>Review campaign details before donating. Have a concern? Use the flag icon to submit a report.</p></div><Link to="/#how-it-works">How BRIDGE works →</Link></aside>
    </section>
    <DonationModal isOpen={Boolean(selectedCampaign)} onClose={()=>setSelectedCampaign(null)} campaign={selectedCampaign}/>
    <ReportCampaignModal isOpen={Boolean(reportingCampaign)} onClose={()=>setReportingCampaign(null)} campaign={reportingCampaign} onReportSuccess={()=>setAttempt(n=>n+1)}/>
  </div>;
}
