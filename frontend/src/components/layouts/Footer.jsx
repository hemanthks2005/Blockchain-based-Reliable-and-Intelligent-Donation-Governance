import React from 'react';
import { Link } from 'react-router-dom';
import { BridgeLogo } from '../common/BridgeLogo';

export function Footer() {
  return <footer className="bridge-footer"><div className="container"><div className="bridge-footer-grid"><div className="bridge-footer-brand"><BridgeLogo size="md" to="/"/><p>Connecting generosity with accountability.<br/>A clearer way to support the causes you care about.</p><span>Built on blockchain. Centered on people.</span><address className="bridge-footer-contact"><a href="tel:+919964774094">+91 99647 74094</a><a href="mailto:hemanthknskns2005@gmail.com">hemanthknskns2005@gmail.com</a></address></div><nav aria-label="Explore BRIDGE"><h2>Explore</h2><Link to="/campaigns">Find a campaign</Link><a href="/#how-it-works">How it works</a><a href="/#about">About BRIDGE</a></nav><nav aria-label="Join BRIDGE"><h2>Get involved</h2><Link to="/register">Become a donor</Link><Link to="/register">Register an initiative</Link><Link to="/login">Sign in to your account</Link></nav></div><div className="bridge-footer-bottom"><span>© {new Date().getFullYear()} BRIDGE. Giving with purpose.</span><span>Review. Contribute. Follow the impact.</span><a href="#page-start">Back to top ↑</a></div></div></footer>;
}

