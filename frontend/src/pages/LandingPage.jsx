import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import * as govService from '../services/governance.service';
import './LandingPage.css';
import { getCampaignImage } from '../utils/campaignImage';

const steps = [
  ['01', 'Find a cause you believe in', 'Explore approved campaigns in education, healthcare, clean water, and community support. Review the purpose and funding goal before you give.'],
  ['02', 'Give with a clear record', 'Sign in to contribute to a campaign. Your donation history and transaction details help you follow your contribution.'],
  ['03', 'Follow what happens next', 'Check campaign progress and fund release updates. If something looks wrong, submit a report for governance review.'],
];
const questions = [
  ['Do I need an account to donate?', 'Yes. You can browse campaigns without an account. Sign in or register to donate, view campaign details, or report a concern.'],
  ['How are campaigns approved?', 'Beneficiaries submit a request describing their initiative and funding needs. Administrators review requests before approved campaigns appear in the campaign directory.'],
  ['How can I track my contribution?', 'Your donor dashboard brings together your donation history and available transaction records. Open a campaign to review its funding progress and updates.'],
  ['What if I have a concern about a campaign?', 'Use the report icon on a campaign and describe your concern with specific observations. Reports enter the governance review process and can lead to a campaign being placed under review.'],
];

export function LandingPage() {
  const [campaigns, setCampaigns] = useState([]);
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    let active = true;
    govService.fetchRequests('APPROVED').then(items => {
      if (active) { setCampaigns(Array.isArray(items) ? items : []); setStatus('ready'); }
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, []);
  const money = value => `₹${Number(value || 0).toLocaleString('en-IN')}`;

  return (
    <div className="landing">
      <section className="landing-hero">
        <div className="container">
          <div className="landing-hero-grid">
            <div className="landing-hero-copy">
              <span className="landing-eyebrow"><span className="landing-dot" /> A little generosity. A lasting difference.</span>
              <h1>Give with heart.<br /><span>Follow the impact.</span></h1>
              <p className="landing-lead">Bring hope to a cause you care about, with approved campaigns, clear donation records, and a community that holds giving accountable.</p>
              <div className="landing-actions">
                <Link to="/campaigns" className="btn-primary">Explore campaigns <span aria-hidden="true">↗</span></Link>
                <a href="#how-it-works" className="btn-secondary">How it works <span aria-hidden="true">↓</span></a>
              </div>
              <p className="landing-hero-note">Built on blockchain. Centered on people.</p>
            </div>
            <div className="landing-hero-visual">
              <img src="/images/hero_heart_hands.jpg" alt="Hands gently holding a red heart" fetchpriority="high" width="800" height="680" />
              <div className="landing-image-caption"><span className="landing-caption-icon" aria-hidden="true">♡</span><div><strong>Good intentions deserve clear outcomes.</strong><span>Make your next act of kindness count.</span></div></div>
              <span className="landing-photo-label">Together, we build a BRIDGE.</span>
            </div>
          </div>
          <div className="landing-trust-strip">
            {[
              ['01', 'Approved campaigns', 'Reviewed before they reach you'],
              ['02', 'Traceable contributions', 'A record of your generosity'],
              ['03', 'Community oversight', 'A voice in accountable giving'],
            ].map(([number, title, desc]) => <div key={number}><span>{number}</span><div><strong>{title}</strong><p>{desc}</p></div></div>)}
          </div>
        </div>
      </section>

      <section className="landing-section" aria-labelledby="campaign-heading">
        <div className="container">
          <div className="landing-section-heading"><div><span className="landing-eyebrow">Find your reason to give</span><h2 id="campaign-heading">Small acts. Meaningful change.</h2><p>Discover initiatives working toward a better everyday life.</p></div><Link to="/campaigns" className="landing-text-link">View all campaigns <span aria-hidden="true">→</span></Link></div>
          <div className="landing-campaign-grid">
            {campaigns.slice(0, 3).map(campaign => {
              const id = campaign._id || campaign.id;
              const goal = Number(campaign.approvedAmount || campaign.requestedAmount || 0);
              const raised = Number(campaign.collectedAmount || 0);
              const progress = goal > 0 ? Math.max(0, Math.min(100, raised / goal * 100)) : 0;
              return <article className="landing-campaign" key={id}>
                <div className="landing-campaign-image"><img src={campaign.image || getCampaignImage(campaign.title, campaign.description || campaign.purpose)} alt={campaign.title} loading="lazy" onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/hero_heart_hands.jpg'; }} /><span>{campaign.isDemo ? 'Demo campaign' : '✓ Approved campaign'}</span></div>
                <div className="landing-campaign-body"><p className="landing-campaign-by">By {campaign.beneficiaryName || campaign.beneficiaryId?.name || 'Community beneficiary'}</p><h3>{campaign.title}</h3><p className="landing-campaign-desc">{campaign.description || campaign.purpose || 'Support a community initiative and follow its progress.'}</p><div className="landing-campaign-amount"><strong>{money(raised)} <small>raised</small></strong><span>of {money(goal)}</span></div><div className="landing-progress" role="progressbar" aria-label={`${campaign.title} funding progress`} aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div><Link to={`/campaigns/${id}`} className="btn-secondary">View campaign <span aria-hidden="true">↗</span></Link></div>
              </article>;
            })}
          </div>
          {status === 'loading' && <p className="landing-empty" role="status">Loading approved campaigns…</p>}
          {status === 'error' && <div className="landing-empty" role="status">Campaigns couldn’t be loaded right now. <Link to="/campaigns">Visit the campaign directory →</Link></div>}
          {status === 'ready' && !campaigns.length && <div className="landing-empty">New causes are on the way. Approved campaigns will appear here when available.</div>}
        </div>
      </section>

      <section id="how-it-works" className="landing-section landing-how">
        <div className="container"><div className="landing-section-heading"><div><span className="landing-eyebrow">From intention to action</span><h2>A clearer way to make a difference.</h2><p>Three simple steps to giving with confidence.</p></div></div><div className="landing-steps">{steps.map(([number, title, desc]) => <article key={number}><span className="landing-step-number">{number}</span><h3>{title}</h3><p>{desc}</p></article>)}</div></div>
      </section>

      <section id="about" className="landing-section">
        <div className="container landing-about"><div className="landing-about-photo"><img src="/images/campaign_education.jpg" alt="Children learning together in a classroom" loading="lazy" width="700" height="560" /><span>More opportunity. More possibility.</span></div><div><span className="landing-eyebrow">The purpose behind BRIDGE</span><h2>Kindness connects us.<br />Accountability keeps us together.</h2><p>BRIDGE stands for Blockchain-based Reliable and Intelligent Donation Governance. We bring donors, beneficiaries, and administrators together around one shared purpose: making support easier to follow.</p><div className="landing-principles"><div><span aria-hidden="true">✓</span><div><h3>Clarity before you contribute</h3><p>Understand a campaign’s purpose, beneficiary, and funding needs.</p></div></div><div><span aria-hidden="true">✓</span><div><h3>Oversight beyond the donation</h3><p>Campaign review, fund release approvals, and community reports support accountable giving.</p></div></div></div><Link to="/register" className="landing-text-link">Become part of the community →</Link></div></div>
      </section>

      <section className="landing-section landing-faq"><div className="container landing-faq-grid"><div><span className="landing-eyebrow">A little more clarity</span><h2>Good questions.<br />Clear answers.</h2><p>Start here before making your first contribution.</p><a href="#contact" className="landing-text-link">Find your next step ↓</a></div><div>{questions.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></div></section>

      <section id="contact" className="landing-section landing-contact" aria-labelledby="contact-title">
        <div className="container landing-contact-grid">
          <div><span className="landing-eyebrow">We’re here to help</span><h2 id="contact-title">Let’s stay connected.</h2><p>Have a question about BRIDGE, a campaign, or getting started? Reach out by phone or email.</p></div>
          <div className="landing-contact-links">
            <a href="tel:+919964774094"><span>Call us</span><strong>+91 99647 74094</strong><span aria-hidden="true">↗</span></a>
            <a href="mailto:hemanthknskns2005@gmail.com"><span>Email us</span><strong>hemanthknskns2005@gmail.com</strong><span aria-hidden="true">↗</span></a>
          </div>
        </div>
      </section>
      <section className="landing-section landing-join"><div className="container"><div className="landing-join-panel"><div><span className="landing-eyebrow">Your next step starts here</span><h2>Be someone’s reason<br />to believe in better.</h2><p>Find a cause to support, or register as a beneficiary to submit an initiative for review.</p></div><div className="landing-join-actions"><Link to="/campaigns" className="btn-primary">Find a campaign ↗</Link><Link to="/register" className="btn-secondary">Register your initiative</Link><span>Already part of BRIDGE? <Link to="/login">Sign in →</Link></span></div></div></div></section>
    </div>
  );
}

