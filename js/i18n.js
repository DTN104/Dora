'use strict';
// Language choice (remake addition): English (the remake's original text) or Vietnamese.
// LANG comes from ?lang=vi|en, else the choice saved by the title screen's language button, else English.
// L(en, vi) picks the text for the current language — the Vietnamese sits next to the English at every call site, so a
// sentence and its variables are always edited together. The big tables (dialogue, gadget texts, Sage events) are whole
// files: data/strings_en.json / data/strings_vi.json.
const LANG = (() => {
  let l = null;
  try { l = new URLSearchParams(location.search).get('lang'); if (l !== 'vi' && l !== 'en') l = localStorage.getItem('dora.lang'); } catch (e) {}
  return l === 'vi' ? 'vi' : 'en';
})();
const L = (en, vi) => (LANG === 'vi' && vi !== undefined) ? vi : en;
function setLang(l) {   // saved, then the page reloads (every text table is read once at start-up)
  try { localStorage.setItem('dora.lang', l); } catch (e) {}
  const u = new URL(location.href); u.searchParams.delete('lang'); location.href = u.pathname + u.search;
}
// dates: "Wed Dec 30 2026" / "T4, 30/12/2026"
const fmtDate = d => LANG === 'vi' ? d.toLocaleDateString('vi-VN', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' }) : d.toDateString();
const fmtDay = d => LANG === 'vi' ? d.toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric' }) : d.toLocaleDateString('en', { month: 'short', day: 'numeric' });
const fmtMonth = d => LANG === 'vi' ? 'tháng ' + (d.getMonth() + 1) : d.toLocaleString('en', { month: 'long' });
document.documentElement.lang = LANG;
// static page text: an element with data-vi="…" shows that text in Vietnamese (index.html)
document.addEventListener('DOMContentLoaded', () => { if (LANG !== 'vi') return; for (const e of document.querySelectorAll('[data-vi]')) e.textContent = e.dataset.vi; for (const e of document.querySelectorAll('[data-vi-title]')) e.title = e.dataset.viTitle; });
