// Regenerates examples/requirements/fixture-shop-prd.pdf with Chromium (real PDF writer: Flate streams, CID fonts, ToUnicode).
// Written against tests/fixtures/app: FR-3 and the order-history story are deliberately NOT implemented there; NFR-1 is vague.
import { chromium } from 'playwright';
const html = `<!doctype html><meta charset="utf-8"><style>body{font-family:Helvetica,Arial,sans-serif;margin:40px;line-height:1.5}h1{font-size:22px}h2{font-size:16px;margin-top:24px}</style>
<h1>Fixture Shop: Product Requirements</h1><p>Version 1.0. Owner: Product team. Synthetic sample for QA Nexus.</p>
<h2>1. Accounts</h2>
<p>FR-1 Visitors must be able to create an account on the Sign up page with their email address.</p>
<p>FR-2 The sign up form must reject an invalid email address and show an error.</p>
<p>Given a visitor on the Sign up page<br>When they submit "not-an-email"<br>Then the form shows an email error and no account is created</p>
<p>FR-3 Users must be able to reset a forgotten password from a Reset password page using a 6-digit one-time code sent by email. The code must expire after at most 10 minutes.</p>
<h2>2. Content</h2>
<p>FR-4 The About page shall explain who we are and link back to Home.</p>
<p>As a shopper, I want to see my order history so that I can reorder past purchases.</p>
<h2>3. Quality</h2>
<p>NFR-1 The site should be fast and user friendly.</p>`;
const b = await chromium.launch(); const p = await b.newPage();
await p.setContent(html); await p.pdf({ path: new URL('../examples/requirements/fixture-shop-prd.pdf', import.meta.url).pathname, format: 'A4' });
await b.close();
