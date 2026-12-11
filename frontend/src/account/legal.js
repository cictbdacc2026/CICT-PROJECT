// The privacy notice and terms of use: plain pages in public/ (privacy.html,
// terms.html), so they open on their own, print well and can be linked to.
const BASE = import.meta.env.BASE_URL
export const LEGAL = { privacy: `${BASE}privacy.html`, terms: `${BASE}terms.html` }
