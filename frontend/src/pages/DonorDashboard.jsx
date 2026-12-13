import React, { useState, useEffect } from 'react';
import { DashboardLayout } from '../components/layouts/DashboardLayout';
import { DonationModal } from '../components/common/DonationModal';
import { DonationTrackingModal } from '../components/common/DonationTrackingModal';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import donationService from '../services/donation.service';
import * as govService from '../services/governance.service';
import { useAuth } from '../context/AuthContext';
import { ReportCampaignModal } from '../components/common/ReportCampaignModal';
import { DonorActivity } from '../components/donor/DonorActivity';

export function DonorDashboard() {
  const { currentUser, user, updateProfile } = useAuth();
  const activeUser = currentUser || user;
  const location = useLocation();
  const navigate = useNavigate();

  const requestedTab = location.hash.slice(1);
  const currentTab = ['browse', 'donations', 'transactions', 'profile'].includes(requestedTab) ? requestedTab : 'dashboard';

  const [selectedCampaign, setSelectedCampaign] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [trackingDonation, setTrackingDonation] = useState(null);
  const [isTrackingOpen, setIsTrackingOpen] = useState(false);
  const [myDonations, setMyDonations] = useState([]);
  const [loadingDonations, setLoadingDonations] = useState(true);
  const [donationsError, setDonationsError] = useState('');

  // Governance Dispute & Reporting State
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportingCampaign, setReportingCampaign] = useState(null);

  // Profile Edit State
  const [profileForm, setProfileForm] = useState({
    name: activeUser?.name || '',
    email: activeUser?.email || '',
    phone: activeUser?.phone || '',
    walletAddress: activeUser?.walletAddress || '',
    bio: activeUser?.bio || '',
    publicName: true,
    emailReceipts: true,
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState('');
  const [profileErrorMsg, setProfileErrorMsg] = useState('');

  // Sync profile form when user changes
  useEffect(() => {
    if (activeUser) {
      setProfileForm((prev) => ({
        ...prev,
        name: activeUser.name || '',
        email: activeUser.email || '',
        phone: activeUser.phone || '',
        walletAddress: activeUser.walletAddress || '',
        bio: activeUser.bio || '',
      }));
    }
  }, [activeUser]);

  // Each sidebar destination is a separate view, starting at the top.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.querySelector('.dashboard-main')?.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentTab]);

  const [stats, setStats] = useState({
    totalDonatedInr: '₹ 0',
    campaignsSupported: 0,
    transactions: 0,
  });

  // Helper to resolve relevant campaign imagery
  const getCampaignImage = (title = '', desc = '') => {
    const text = `${title} ${desc}`.toLowerCase();
    if (text.includes('water') || text.includes('scarcity') || text.includes('well') || text.includes('flood') || text.includes('clean water')) {
      return '/images/campaign_clean_water.jpg';
    }
    if (text.includes('edu') || text.includes('school') || text.includes('child') || text.includes('learn') || text.includes('stem')) {
      return '/images/campaign_education.jpg';
    }
    if (text.includes('medic') || text.includes('health') || text.includes('doctor') || text.includes('surgery') || text.includes('care') || text.includes('icu')) {
      return '/images/campaign_healthcare.jpg';
    }
    return '/images/hero_heart_hands.jpg';
  };

  const formatCampaign = (req) => {
    const goalVal = Number(req.approvedAmount || req.requestedAmount || 500000);
    const raisedVal = Number(req.collectedAmount || (req.approvedAmount && req.status === 'COMPLETED' ? req.approvedAmount : 0));
    const percent = Math.min(100, Math.round((raisedVal / (goalVal || 1)) * 100));

    return {
      id: req._id || req.id,
      _id: req._id || req.id,
      title: req.title,
      desc: req.description || req.purpose || req.desc || 'Verified community relief initiative',
      beneficiary: req.beneficiaryName || req.beneficiaryId?.name || 'NGO Hope',
      image: req.image || getCampaignImage(req.title, req.description || req.purpose),
      raised: typeof req.raised === 'string' ? req.raised : `₹${raisedVal.toLocaleString('en-IN')}`,
      goal: typeof req.goal === 'string' ? req.goal : `₹${goalVal.toLocaleString('en-IN')}`,
      percent: typeof req.percent === 'number' ? req.percent : percent,
      beneficiaryAddress: req.beneficiaryAddress || req.beneficiaryId?.walletAddress || '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      status: req.status || 'APPROVED',
      isFrozen: Boolean(req.isFrozen || req.status === 'UNDER_REVIEW'),
      reportCount: req.reportCount || 0,
      freezeReason: req.freezeReason || '',
    };
  };

  const DEFAULT_CAMPAIGNS = [
    {
      id: '67abc1234567890123456801',
      _id: '67abc1234567890123456801',
      title: 'Education for Every Child',
      beneficiary: 'NGO Hope',
      desc: 'Provide quality education, books, and learning resources to underprivileged children in rural areas.',
      image: '/images/campaign_education.jpg',
      raised: '₹8,50,000',
      goal: '₹10,00,000',
      percent: 85,
      beneficiaryAddress: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    },
    {
      id: '67abc1234567890123456802',
      _id: '67abc1234567890123456802',
      title: 'Medical Support',
      beneficiary: 'Care Foundation',
      desc: 'Help critical patients get life-saving essential surgery assistance, oxygen supply, and medicines.',
      image: '/images/campaign_healthcare.jpg',
      raised: '₹5,20,000',
      goal: '₹8,00,000',
      percent: 65,
      beneficiaryAddress: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    },
    {
      id: '67abc1234567890123456803',
      _id: '67abc1234567890123456803',
      title: 'Clean Water Initiative',
      beneficiary: 'Water4All',
      desc: 'Bring clean, safe drinking water to remote villages and schools through solar water wells.',
      image: '/images/campaign_clean_water.jpg',
      raised: '₹3,75,000',
      goal: '₹6,00,000',
      percent: 62,
      beneficiaryAddress: '0x90F8bf6A479f320ead074411a4B0e7944Ea8c9C1',
    },
    {
      id: '67abc1234567890123456808',
      _id: '67abc1234567890123456808',
      title: 'Bengaluru water scarcity',
      beneficiary: 'NGO Hope',
      desc: 'Provide emergency clean water supply, water tankers, rainwater harvesting filters, and purification to drought-affected communities across Bengaluru.',
      image: '/images/campaign_clean_water.jpg',
      raised: '₹0',
      goal: '₹3,00,000',
      percent: 0,
      beneficiaryAddress: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
    },
  ];

  const [campaigns, setCampaigns] = useState([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [campaignPage, setCampaignPage] = useState(1);
  const [campaignSearch, setCampaignSearch] = useState('');
  const [campaignSort, setCampaignSort] = useState('featured');
  const filteredCampaigns = campaigns.filter(campaign =>
    `${campaign.title} ${campaign.desc} ${campaign.beneficiary}`.toLowerCase().includes(campaignSearch.trim().toLowerCase())
  ).sort((a, b) => campaignSort === 'progress' ? b.percent - a.percent : campaignSort === 'title' ? a.title.localeCompare(b.title) : 0);
  const campaignPageSize = 4;
  const campaignPageCount = Math.max(1, Math.ceil(filteredCampaigns.length / campaignPageSize));
  const currentCampaignPage = Math.min(campaignPage, campaignPageCount);
  const campaignStart = (currentCampaignPage - 1) * campaignPageSize;
  const visibleCampaigns = currentTab === 'browse'
    ? filteredCampaigns.slice(campaignStart, campaignStart + campaignPageSize)
    : campaigns.slice(0, 3);

  useEffect(() => setCampaignPage(1), [currentTab, campaignSearch, campaignSort]);
  useEffect(() => {
    setCampaignPage((page) => Math.min(page, campaignPageCount));
  }, [campaignPageCount]);

  const loadCampaigns = async () => {
    setLoadingCampaigns(true);
    try {
      const items = await govService.fetchRequests('APPROVED');
      setCampaigns((Array.isArray(items) ? items : []).map(formatCampaign));
    } catch (err) {
      console.warn('Could not load dynamic approved campaigns:', err);
    } finally {
      setLoadingCampaigns(false);
    }
  };

  const loadDonations = async () => {
    setLoadingDonations(true);
    setDonationsError('');
    try {
      const items = await donationService.getMyDonations();
      const list = Array.isArray(items) ? items : items?.donations || [];
      setMyDonations(list);

      const confirmed = list.filter(d => ['CONFIRMED', 'ALLOCATED', 'COMPLETED'].includes(d.status));
      const campaignIds = new Set(confirmed.map(d => String(d.requestId?._id || d.requestId?.id || d.requestId)).filter(id => id && id !== 'undefined'));
      setStats({
        totalDonatedInr: `₹ ${confirmed.reduce((sum, d) => sum + Number(d.amount || 0), 0).toLocaleString('en-IN')}`,
        campaignsSupported: campaignIds.size,
        transactions: list.length,
      });
    } catch (err) {
      setDonationsError('Your records could not be updated. Please try again.');
      console.warn('Could not load donor donations:', err);
    } finally {
      setLoadingDonations(false);
    }
  };

  useEffect(() => { loadDonations(); }, [activeUser?.id, activeUser?._id]);
  useEffect(() => {
    if (currentTab === 'dashboard' || currentTab === 'browse') loadCampaigns();
  }, [currentTab]);

  useEffect(() => {
    const refresh = () => { loadDonations(); loadCampaigns(); };
    window.addEventListener('bridge:donation-confirmed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('bridge:donation-confirmed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [activeUser?.id, activeUser?._id]);

  const handleOpenDonate = (campaign) => {
    setSelectedCampaign(campaign);
    setIsModalOpen(true);
  };

  const handleDonateSuccess = (tx) => {
    loadDonations();
    loadCampaigns();
  };

  const handleOpenTrack = (donation) => {
    setTrackingDonation(donation);
    setIsTrackingOpen(true);
  };

  const handleConnectWallet = async () => {
    if (window.ethereum) {
      try {
        const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
        if (accounts && accounts.length > 0) {
          setProfileForm((prev) => ({ ...prev, walletAddress: accounts[0] }));
          setProfileSuccessMsg(`Retrieved address from MetaMask: ${accounts[0]}`);
          setTimeout(() => setProfileSuccessMsg(''), 4000);
        }
      } catch (err) {
        setProfileErrorMsg(err.message || 'MetaMask connection rejected');
        setTimeout(() => setProfileErrorMsg(''), 4000);
      }
    } else {
      setProfileErrorMsg('MetaMask extension was not detected. You can paste your Ethereum 0x... address manually.');
      setTimeout(() => setProfileErrorMsg(''), 5000);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!profileForm.name || !profileForm.name.trim()) {
      setProfileErrorMsg('Full Name is required.');
      return;
    }
    if (!profileForm.email || !profileForm.email.trim()) {
      setProfileErrorMsg('Email Address is required.');
      return;
    }

    setProfileSaving(true);
    setProfileSuccessMsg('');
    setProfileErrorMsg('');

    try {
      await updateProfile({
        name: profileForm.name.trim(),
        email: profileForm.email.trim(),
        phone: profileForm.phone ? profileForm.phone.trim() : '',
        walletAddress: profileForm.walletAddress ? profileForm.walletAddress.trim() : null,
        bio: profileForm.bio ? profileForm.bio.trim() : '',
      });

      setProfileSuccessMsg('Profile updated successfully! All changes are now active.');
      setTimeout(() => setProfileSuccessMsg(''), 5000);
    } catch (err) {
      setProfileErrorMsg(err.message || 'Failed to update profile. Please try again.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleResetProfile = () => {
    if (activeUser) {
      setProfileForm({
        name: activeUser.name || '',
        email: activeUser.email || '',
        phone: activeUser.phone || '',
        walletAddress: activeUser.walletAddress || '',
        bio: activeUser.bio || '',
        publicName: true,
        emailReceipts: true,
      });
      setProfileSuccessMsg('Profile form reset to saved values.');
      setTimeout(() => setProfileSuccessMsg(''), 3000);
    }
  };

  // Derive initials for avatar
  const donorInitials = (profileForm.name || activeUser?.name || 'Donor')
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <DashboardLayout activeTab={currentTab} showWelcome={false}>
      
      {currentTab === 'profile' ? (
        /* ============================================================== */
        /* FULL INTERACTIVE PROFILE & SETTINGS VIEW (Sprint 5 / Edit Profile) */
        /* ============================================================== */
        <div>
          {/* Breadcrumb & Section Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '4px' }}>
                <Link to="/donor" style={{ color: 'var(--primary-green)', fontWeight: 600 }}>Dashboard</Link>
                <span>/</span>
                <span style={{ color: 'var(--text-dark)', fontWeight: 600 }}>Donor Profile & Settings</span>
              </div>
              <h1 style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--text-dark)', margin: 0 }}>
                Donor Profile & Account Settings
              </h1>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem', margin: '4px 0 0 0' }}>
                View and edit your personal information, Web3 wallet address, and philanthropic preferences.
              </p>
            </div>

            <Link
              to="/donor"
              className="btn-secondary"
              style={{ padding: '8px 16px', fontSize: '0.84rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              ← Back to Dashboard Overview
            </Link>
          </div>

          {/* Feedback Banners */}
          {profileSuccessMsg && (
            <div
              style={{
                padding: '14px 18px',
                backgroundColor: 'var(--primary-green-light)',
                border: '1px solid var(--primary-green-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--primary-green-hover)',
                fontSize: '0.9rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '24px',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '1.25rem' }}>✓</span>
                <span>{profileSuccessMsg}</span>
              </div>
              <button
                onClick={() => setProfileSuccessMsg('')}
                style={{ fontSize: '1rem', color: 'var(--primary-green-hover)', cursor: 'pointer', padding: '2px 6px' }}
              >
                ✕
              </button>
            </div>
          )}

          {profileErrorMsg && (
            <div
              style={{
                padding: '14px 18px',
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 'var(--radius-md)',
                color: '#b91c1c',
                fontSize: '0.9rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '24px',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '1.25rem' }}>⚠️</span>
                <span>{profileErrorMsg}</span>
              </div>
              <button
                onClick={() => setProfileErrorMsg('')}
                style={{ fontSize: '1rem', color: '#b91c1c', cursor: 'pointer', padding: '2px 6px' }}
              >
                ✕
              </button>
            </div>
          )}

          {/* Two-Column Profile Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
              gap: '24px',
              alignItems: 'start',
            }}
          >
            {/* Column 1: Identity & Blockchain Verification Card */}
            <div id="profile-section" className="bridge-card" style={{ padding: '28px' }}>
              {/* Avatar with Initials */}
              <div
                style={{
                  width: '88px',
                  height: '88px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '2.1rem',
                  fontWeight: 800,
                  color: '#ffffff',
                  boxShadow: '0 8px 16px rgba(5, 150, 105, 0.25)',
                  margin: '0 auto 16px auto',
                }}
              >
                {donorInitials}
              </div>

              <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-dark)', textAlign: 'center', margin: '0 0 4px 0' }}>
                {profileForm.name || activeUser?.name || 'Hemanth Donor'}
              </h2>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', textAlign: 'center', marginBottom: '16px' }}>
                {profileForm.email || activeUser?.email}
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginBottom: '24px', flexWrap: 'wrap' }}>
                <span className="badge-approved" style={{ fontSize: '0.74rem' }}>
                  ✓ Verified Donor
                </span>
                <span
                  style={{
                    fontSize: '0.74rem',
                    padding: '3px 10px',
                    borderRadius: '20px',
                    backgroundColor: 'var(--accent-blue-light)',
                    color: 'var(--accent-blue)',
                    fontWeight: 700,
                    border: '1px solid var(--accent-blue-border)',
                  }}
                >
                  On-Chain Account
                </span>
              </div>

              {/* Philanthropic Summary Stats */}
              <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Total Impact:</span>
                  <span style={{ fontWeight: 700, color: 'var(--primary-green)' }}>
                    {stats.totalDonatedInr}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Campaigns supported:</span>
                  <span style={{ fontWeight: 700, color: 'var(--text-dark)' }}>
                    {stats.campaignsSupported} initiatives
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Smart Contract Receipts:</span>
                  <span style={{ fontWeight: 700, color: 'var(--text-dark)' }}>
                    {stats.transactions} verified blocks
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Network Status:</span>
                  <span style={{ fontWeight: 700, color: 'var(--primary-green)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--primary-green)', display: 'inline-block' }} />
                    Connected Node
                  </span>
                </div>
              </div>

              {/* Web3 Wallet Quick Card */}
              <div
                style={{
                  marginTop: '20px',
                  padding: '14px',
                  backgroundColor: 'var(--bg-subtle)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-light)',
                }}
              >
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', marginBottom: '4px' }}>
                  Linked Wallet Address
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--text-dark)', wordBreak: 'break-all' }}>
                  {profileForm.walletAddress || activeUser?.walletAddress || 'No wallet address linked'}
                </div>
              </div>
            </div>

            {/* Column 2: Edit Profile Form */}
            <div className="bridge-card" style={{ padding: '28px' }}>
              <div style={{ borderBottom: '1px solid var(--border-light)', paddingBottom: '16px', marginBottom: '22px' }}>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-dark)', margin: '0 0 6px 0' }}>
                  Edit Profile Information
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>
                  Modify your name, communication channels, and Ethereum wallet address below. Click "Save Profile Changes" to persist.
                </p>
              </div>

              <form onSubmit={handleSaveProfile}>
                {/* Name & Email Row */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '18px',
                    marginBottom: '18px',
                  }}
                >
                  <div>
                    <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '6px' }}>
                      Full Name <span style={{ color: 'var(--danger-red)' }}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={profileForm.name}
                      onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                      placeholder="e.g. Hemanth Donor"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-light)',
                        fontSize: '0.9rem',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '6px' }}>
                      Email Address <span style={{ color: 'var(--danger-red)' }}>*</span>
                    </label>
                    <input
                      type="email"
                      required
                      value={profileForm.email}
                      onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                      placeholder="e.g. donor@bridge.org"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-light)',
                        fontSize: '0.9rem',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                {/* Phone & Wallet Row */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '18px',
                    marginBottom: '18px',
                  }}
                >
                  <div>
                    <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '6px' }}>
                      Contact Phone
                    </label>
                    <input
                      type="tel"
                      value={profileForm.phone}
                      onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                      placeholder="e.g. +91 98765 43210"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-light)',
                        fontSize: '0.9rem',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <label style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)' }}>
                        Ethereum Wallet Address
                      </label>
                      <button
                        type="button"
                        onClick={handleConnectWallet}
                        style={{
                          fontSize: '0.74rem',
                          color: 'var(--accent-blue)',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '2px 8px',
                          backgroundColor: 'var(--accent-blue-light)',
                          borderRadius: '4px',
                          border: '1px solid var(--accent-blue-border)',
                          cursor: 'pointer',
                        }}
                      >
                        🦊 Autofill MetaMask
                      </button>
                    </div>
                    <input
                      type="text"
                      value={profileForm.walletAddress}
                      onChange={(e) => setProfileForm({ ...profileForm, walletAddress: e.target.value })}
                      placeholder="0x71C9...348a"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-light)',
                        fontSize: '0.84rem',
                        fontFamily: 'var(--font-mono)',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                {/* Bio / Philanthropic Goal */}
                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '6px' }}>
                    Philanthropic Mission / About Me
                  </label>
                  <textarea
                    rows="3"
                    value={profileForm.bio}
                    onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                    placeholder="Tell initiatives and fellow donors what causes you support..."
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-light)',
                      fontSize: '0.9rem',
                      fontFamily: 'inherit',
                      outline: 'none',
                      resize: 'vertical',
                    }}
                  />
                </div>

                {/* Governance & Privacy Preferences */}
                <div
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    padding: '16px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    marginBottom: '26px',
                  }}
                >
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)', marginBottom: '10px' }}>
                    Transparency & Notification Preferences
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={profileForm.publicName}
                        onChange={(e) => setProfileForm({ ...profileForm, publicName: e.target.checked })}
                        style={{ accentColor: 'var(--primary-green)', cursor: 'pointer' }}
                      />
                      <span>Show my name publicly on initiative donor rolls (uncheck to donate anonymously)</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={profileForm.emailReceipts}
                        onChange={(e) => setProfileForm({ ...profileForm, emailReceipts: e.target.checked })}
                        style={{ accentColor: 'var(--primary-green)', cursor: 'pointer' }}
                      />
                      <span>Send on-chain cryptographic audit notifications when donations are disbursed</span>
                    </label>
                  </div>
                </div>

                {/* Form Buttons */}
                <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={handleResetProfile}
                    className="btn-secondary"
                    style={{ padding: '9px 18px', fontSize: '0.86rem', fontWeight: 600 }}
                  >
                    ↺ Reset
                  </button>

                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="btn-primary"
                    style={{
                      padding: '9px 24px',
                      fontSize: '0.88rem',
                      fontWeight: 700,
                      opacity: profileSaving ? 0.75 : 1,
                      cursor: profileSaving ? 'wait' : 'pointer',
                    }}
                  >
                    {profileSaving ? 'Saving Profile...' : '💾 Save Profile Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : currentTab === 'donations' || currentTab === 'transactions' ? (
        <DonorActivity mode={currentTab} donations={myDonations} loading={loadingDonations} error={donationsError} onRefresh={loadDonations} onTrack={handleOpenTrack} />
      ) : (
        /* ============================================================== */
        /* STANDARD DONOR OVERVIEW DASHBOARD (Cards, Initiatives, Donations) */
        /* ============================================================== */
        <>
          {currentTab === 'dashboard' && <>
          <header className="donor-overview-heading donor-overview-hero">
            <div><span className="donor-eyebrow">YOUR GIVING, AT A GLANCE</span><h1>A little generosity. A lasting impact.</h1><p>Welcome back{activeUser?.name ? `, ${activeUser.name.split(' ')[0]}` : ''}. Follow your contributions and discover your next cause.</p></div>
            <Link to="/donor#browse" className="btn-primary">Explore campaigns <span aria-hidden="true">↗</span></Link>
          </header>
          {/* Giving summary */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
              gap: '20px',
              marginBottom: '36px',
            }}
          >
            {/* Total Donated (Green Tint) */}
            <div className="stat-card-green donor-summary-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                <span style={{ fontSize: '1.5rem' }}>💵</span>
                <div>
                  <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-dark)' }}>
                    {stats.totalDonatedInr}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                Total paid donations
              </div>
            </div>

            {/* Campaigns Supported (Rose Tint) */}
            <div className="stat-card-rose donor-summary-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                <span style={{ fontSize: '1.5rem' }}>💖</span>
                <span style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-dark)' }}>
                  {stats.campaignsSupported}
                </span>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                Campaigns Supported
              </div>
            </div>

            {/* Transactions (Cyan/Blue Tint) */}
            <div className="stat-card-cyan donor-summary-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                <span style={{ fontSize: '1.5rem' }}>⛓️</span>
                <span style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-dark)' }}>
                  {stats.transactions}
                </span>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                Donations recorded
              </div>
            </div>
          </div>

          </>}
          {currentTab === 'browse' && <header className="donor-overview-heading"><Link className="btn-secondary" to="/donor" style={{ display: 'inline-flex', marginBottom: '16px' }}>← Back to Dashboard</Link><h1>Browse Campaigns</h1><p>Explore approved initiatives and choose a campaign to support.</p></header>}

          {/* Featured Campaigns Section */}
      <div className="donor-campaign-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-dark)' }}>
          {currentTab === 'browse' ? 'Find your next cause' : 'Causes worth caring about'}
        </h2>
        {currentTab === 'dashboard' && <Link to="/donor#browse" style={{ color: 'var(--accent-blue)', fontSize: '0.85rem', fontWeight: 600 }}>
          View All Campaigns →
        </Link>}
      </div>

      {currentTab === 'browse' && <div className="donor-campaign-toolbar">
        <label><span>Search campaigns</span><input type="search" value={campaignSearch} onChange={event => setCampaignSearch(event.target.value)} placeholder="Search a cause, community, or keyword…" /></label>
        <label><span>Sort by</span><select value={campaignSort} onChange={event => setCampaignSort(event.target.value)}><option value="featured">Featured</option><option value="progress">Most funded (%)</option><option value="title">Campaign name</option></select></label>
        <span className="donor-campaign-count" aria-live="polite">{filteredCampaigns.length} campaigns</span>
      </div>}
      {currentTab === 'browse' && campaigns.length > 0 && !filteredCampaigns.length && <div className="donor-empty"><h3>No matching campaigns</h3><p>Try another cause, community, or keyword.</p><button className="btn-secondary" onClick={() => setCampaignSearch('')}>Clear search</button></div>}
      {loadingCampaigns && !campaigns.length && <p role="status">Loading campaigns…</p>}
      {!loadingCampaigns && !campaigns.length && <p role="status">No approved campaigns are available yet.</p>}
      <div className="donor-featured-grid">
        {visibleCampaigns.map((camp) => (
          <div
            key={camp.id || camp._id}
            className="bridge-card donor-campaign-card"
            style={{
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              borderRadius: 'var(--radius-md)',
              border: camp.isFrozen ? '2px solid #fca5a5' : '1px solid var(--border-light)',
            }}
          >
            <div className="donor-campaign-image" style={{ height: '160px', overflow: 'hidden', position: 'relative' }}>
              <img
                src={camp.image}
                alt={camp.title}
                onError={(e) => {
                  e.currentTarget.src = '/images/campaign_clean_water.jpg';
                }}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <div
                style={{
                  position: 'absolute',
                  top: '10px',
                  right: '10px',
                  backgroundColor: camp.isFrozen ? 'rgba(239, 68, 68, 0.95)' : 'rgba(255, 255, 255, 0.92)',
                  color: camp.isFrozen ? '#ffffff' : 'var(--primary-green)',
                  backdropFilter: 'blur(4px)',
                  padding: '3px 8px',
                  borderRadius: 'var(--radius-full)',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.08)',
                }}
              >
                {camp.isFrozen ? '🔒 Under Review (Frozen)' : '✓ Verified'}
              </div>
            </div>

            <div className="donor-campaign-body" style={{ padding: '18px', flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '4px' }}>
                by {camp.beneficiary || 'NGO Hope'}
              </div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '6px' }}>
                <Link to={`/donor/campaigns/${camp.id || camp._id}`}>{camp.title}</Link>
              </h3>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '14px', flex: 1, lineHeight: 1.5 }}>
                {camp.desc}
              </p>

              {camp.isFrozen && (
                <div
                  style={{
                    backgroundColor: '#fff1f2',
                    border: '1px solid #fecdd3',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    fontSize: '0.78rem',
                    color: '#be123c',
                    marginBottom: '12px',
                    lineHeight: 1.4,
                  }}
                >
                  ⚠️ <strong>Under Governance Review:</strong> Flagged suspicious by donors ({camp.reportCount} reports). Donations & fund releases are temporarily frozen.
                </div>
              )}

              <div style={{ marginBottom: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 700, marginBottom: '6px' }}>
                  <span style={{ color: 'var(--primary-green)' }}>{camp.raised}</span>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>/ {camp.goal}</span>
                </div>
                <div className="donor-progress-caption"><span>Funding progress</span><span>{camp.percent}%</span></div>
                <div className="progress-bar-bg" role="progressbar" aria-label={`${camp.title} funding progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={camp.percent}>
                  <div className="progress-bar-fill" style={{ width: `${camp.percent}%` }} />
                </div>
              </div>

              {camp.isFrozen ? (
                <button
                  disabled
                  className="btn-secondary"
                  style={{ width: '100%', padding: '9px', fontSize: '0.85rem', opacity: 0.65, cursor: 'not-allowed', backgroundColor: '#f1f5f9', color: '#64748b' }}
                >
                  🔒 Donations Frozen
                </button>
              ) : (
                <button
                  onClick={() => handleOpenDonate(camp)}
                  className="btn-primary"
                  style={{ width: '100%', padding: '9px', fontSize: '0.9rem' }}
                >
                  Donate Now
                </button>
              )}

              <button
                className="donor-report-button"
                onClick={() => {
                  setReportingCampaign(camp);
                  setIsReportOpen(true);
                }}
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '7px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: '#b91c1c',
                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                  border: '1px dashed #fca5a5',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                Report a concern
              </button>
              <Link to={`/donor/campaigns/${camp.id || camp._id}`} style={{ textAlign: 'center', marginTop: '12px', color: 'var(--primary-green)', fontWeight: 600 }}>View campaign details →</Link>
            </div>
          </div>
        ))}
      </div>

      {currentTab === 'browse' && filteredCampaigns.length > 0 && (
        <nav aria-label="Campaign pagination" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '24px', marginBottom: '24px' }}>
          <span aria-live="polite" style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Showing {campaignStart + 1}–{Math.min(campaignStart + campaignPageSize, filteredCampaigns.length)} of {filteredCampaigns.length} campaigns
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button type="button" className="btn-secondary" disabled={currentCampaignPage === 1} onClick={() => setCampaignPage(currentCampaignPage - 1)}>Previous</button>
            <span style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>Page {currentCampaignPage} of {campaignPageCount}</span>
            <button type="button" className="btn-secondary" disabled={currentCampaignPage === campaignPageCount} onClick={() => setCampaignPage(currentCampaignPage + 1)}>Next</button>
          </div>
        </nav>
      )}

      {currentTab === 'dashboard' && <DonorActivity donations={myDonations} loading={loadingDonations} error={donationsError} onRefresh={loadDonations} onTrack={handleOpenTrack} compact />}
    </>
  )}

      {/* Donation Creation Modal Flow */}
      <DonationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        campaign={selectedCampaign}
        onDonateSuccess={handleDonateSuccess}
      />

      {/* Donation Lifecycle Tracking Modal */}
      <DonationTrackingModal
        isOpen={isTrackingOpen}
        onClose={() => setIsTrackingOpen(false)}
        donation={trackingDonation}
      />

      {/* Campaign Reporting Modal */}
      <ReportCampaignModal
        isOpen={isReportOpen}
        onClose={() => {
          setIsReportOpen(false);
          setReportingCampaign(null);
        }}
        campaign={reportingCampaign}
        onReportSuccess={() => {
          loadCampaigns();
        }}
      />

    </DashboardLayout>
  );
}
