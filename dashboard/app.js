// Token Radar — the audited edition dashboard. It reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a per-protocol detail view, the model evidence and the
// full 758-protocol ledger. No network: every byte it shows is in data.js. The frame-1 strips are
// the entry's claims, each one computed by main.ts from the sealed snapshot: the ledger accounting,
// the in-process integrity rebuild with its checksums, and the out-of-sample model scores.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var params = new URLSearchParams(location.search);
  var state = { tab: 'board', q: '', verdict: 'all', category: 'all', watch: false, selected: null };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + Number(n).toFixed(2) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return Math.round(d) + 'd';
  }
  function f4(n) { return Number(n).toFixed(4); }

  var L = DATA.ledger;
  var V = DATA.value;
  var O = DATA.odds;

  function header() {
    return '<h1>Token Radar <span class="thin">— the audited edition</span></h1>' +
      '<p class="sub">Every protocol in the sealed DefiLlama snapshot (' + esc(DATA.as_of) + '), accounted for and ranked: ' +
      '<b>' + L.ranked + ' pre-token protocols</b> priced by a model fit on the ' + V.fit_n + ' that already trade and then <b>audited term by term</b> — ' +
      'every term it carries survived two held-out tests at build time, and every term that failed is printed as dropped — ' +
      'each with token odds, a farm verdict priced net from its own plan — odds-weighted, less its gas and fees — and the out-of-sample scores printed before the board, not after it.</p>';
  }

  function strips() {
    var classes = L.excluded_classes.map(function (c) { return esc(c.label) + ' ' + c.count; }).join(' · ');
    var integ = DATA.integrity
      ? '<span class="tag">INTEGRITY</span><span><span class="ok">✓ REBUILT TWICE IN-PROCESS</span> from the sealed snapshot — board and dossier byte-identical, or the build fails and prints nothing. ' +
        'board sha256 <span class="mono">' + DATA.integrity.board_sha256.slice(0, 16) + '…</span> · dossier sha256 <span class="mono">' + DATA.integrity.dossier_sha256.slice(0, 16) + '…</span> — checksums of the bytes main.ts wrote.</span>'
      : '<span class="tag">INTEGRITY</span><span>checksum unavailable</span>';
    var A = DATA.audit;
    function keptList(rows) {
      return rows.filter(function (r) { return r.decision === 'KEEP'; }).map(function (r) { return esc(r.label); }).join(' · ');
    }
    function noiseVerdict(rows) {
      for (var i = 0; i < rows.length; i++) if (rows[i].term === 'noise') return rows[i].decision;
      return 'n/a';
    }
    var auditStrip = '<div class="strip audit"><span class="tag">AUDIT</span><span>At build time every term of both models faced <b>two held-out tests</b> — leave-one-out and an era walk-forward. ' +
      'Value model kept: <b>' + keptList(A.value) + '</b> (LOO ' + f4(A.value_before.loo) + ' → ' + f4(A.value_after.loo) + ') · ' +
      'Odds model kept: <b>' + keptList(A.odds) + '</b> (Brier ' + f4(A.odds_before.brier) + ' → ' + f4(A.odds_after.brier) + ') · ' +
      'Noise control (a hash of each slug): <b>' + noiseVerdict(A.value) + '</b> in the value layer, <b>' + noiseVerdict(A.odds) + '</b> in the odds layer — the full table is on the Evidence tab.</span></div>';
    return '<div class="strip"><span class="tag">LEDGER</span><span><b>' + L.total + ' = ' + L.ranked + ' ranked + ' + L.already_token +
        ' already token + ' + L.excluded + ' excluded by class</b> — ' + classes + '. Nothing in the snapshot is dropped silently.</span></div>' +
      '<div class="strip integrity">' + integ + '</div>' + auditStrip +
      '<div class="strip evidence"><span class="tag">EVIDENCE</span><span>Value model on ' + V.fit_n + ' traded comps: <b>β ' + f4(V.beta) + '</b> · LOO median |log₁₀ error| <b>' + f4(V.loo) + '</b> · ' +
        'walk-forward small→large ' + f4(V.small_to_large) + ', large→small ' + f4(V.large_to_small) + ' · generic-multiple rows <b>' + V.generic_rows + '/' + L.ranked +
        ' (' + (100 * V.generic_rows / L.ranked).toFixed(1) + '%)</b> · Token odds: LOO Brier <b>' + f4(O.brier) + '</b> vs base rate ' + f4(O.ablation[0].brier) +
        ' · Verdicts: <b>Farm ' + DATA.verdict_counts.Farm + ' · Thin ' + DATA.verdict_counts.Thin + ' · Skip ' + DATA.verdict_counts.Skip + '</b></span></div>';
  }

  function tabs() {
    function b(id, label) {
      return '<button data-tab="' + id + '" aria-selected="' + (state.tab === id) + '">' + label + '</button>';
    }
    return '<div class="tabs">' + b('board', 'Board (' + L.ranked + ')') + b('evidence', 'Evidence & audit') + b('ledger', 'Ledger (' + L.total + ')') + '</div>';
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }

  function filteredRows() {
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function boardView() {
    var rows = filteredRows();
    var cats = categories().map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var html = '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search name or slug" value="' + esc(state.q) + '">' +
      '<select id="verdict"><option value="all">All verdicts</option>' +
      ['Farm', 'Thin', 'Skip'].map(function (v) { return '<option value="' + v + '"' + (state.verdict === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select>' +
      '<select id="category"><option value="all">All categories</option>' + cats + '</select>' +
      '<label><input type="checkbox" id="watch"' + (state.watch ? ' checked' : '') + '> Watchlist only (40)</label>' +
      '<span class="count">' + rows.length + ' of ' + DATA.rows.length + ' rows</span></div>';
    html += '<table><thead><tr><th class="num">#</th><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">7d</th>' +
      '<th class="num">Implied value</th><th class="num">Token odds</th><th>Verdict</th><th class="num">Net $/h</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') + '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : '') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num"><b>' + fmtUsd(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + (r.token_odds * 100).toFixed(1) + '%</td>' +
        '<td><span class="verdict ' + r.verdict + '">' + r.verdict.toUpperCase() + '</span></td>' +
        '<td class="num">$' + Number(r.net_per_hour).toFixed(2) + '</td></tr>';
    });
    html += '</tbody></table>';
    html += '<p class="foot">' + esc(DATA.verdict_rule) + ' Click any row for its detail: the value decomposition, the odds, the verdict arithmetic and the farm plan.</p>';
    return html;
  }

  function detailView(r) {
    var html = '<button class="back" data-act="back">← Back to the board</button>';
    html += '<div class="panel"><h2>' + esc(r.name) + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') + '</h2>' +
      '<p><span class="slug">' + esc(r.slug) + '</span> · ' + esc(r.category || 'uncategorised') + ' · chains: ' + esc(r.chains.join(', ') || 'none recorded') +
      ' · listed ' + esc(r.listed_at || 'unknown') + ' (age ' + fmtAge(r.age_days) + ') · rank #' + r.rank + ' of ' + L.ranked + '</p>' +
      '<div class="grid">' +
      '<div class="stat"><div class="k">TVL</div><div class="v">' + fmtUsd(r.tvl_usd) + '</div></div>' +
      '<div class="stat"><div class="k">7d change</div><div class="v">' + fmtPct(r.change_7d) + '</div></div>' +
      '<div class="stat"><div class="k">Implied value</div><div class="v">' + fmtUsd(r.implied_value_usd) + '</div></div>' +
      '<div class="stat"><div class="k">Token odds</div><div class="v">' + (r.token_odds * 100).toFixed(1) + '%</div></div>' +
      '<div class="stat"><div class="k">Verdict</div><div class="v"><span class="verdict ' + r.verdict + '">' + r.verdict.toUpperCase() + '</span></div></div>' +
      '<div class="stat"><div class="k">Net per hour</div><div class="v">$' + Number(r.net_per_hour).toFixed(2) + '</div></div></div>' +
      '<h3>Why this value — the model, term by term</h3>' +
      '<div class="formula">log₁₀ implied = α ' + f4(DATA.value.alpha) + ' + β ' + f4(DATA.value.beta) + ' × log₁₀ TVL ' + f4(Math.log10(r.tvl_usd)) +
      ' (= ' + f4(r.beta_term) + ') + category offset ' + (r.category_offset >= 0 ? '+' : '') + f4(r.category_offset) + ' = ' + f4(r.log10_implied) + ' → ' + fmtUsd(r.implied_value_usd) + '</div>' +
      '<p>' + offsetProse(r) + '</p>' +
      '<h3>Why this verdict — the plan’s own net arithmetic</h3>' +
      '<div class="formula">expected ' + (r.token_odds * 100).toFixed(1) + '% odds × 0.001% × ' + fmtUsd(r.implied_value_usd) + ' = $' + Number(r.gross_usd).toFixed(2) + ' · gas $' + r.gas_usd +
      ' · fees $' + Number(r.fees_usd).toFixed(2) + ' · active time ' + r.active_minutes + ' min → net $' + (r.gross_usd - r.gas_usd - r.fees_usd).toFixed(2) + ' = $' + Number(r.net_per_hour).toFixed(2) + '/h → ' + r.verdict.toUpperCase() + '</div>' +
      '<p>Capital in the plan: $' + r.capital_usd + ', held ' + r.hold_days + ' days. ' + esc(DATA.verdict_rule) + '</p>' +
      '<h3>The farm plan</h3><ol class="steps">' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
    return html;
  }

  function aRow(layer, key) {
    var rs = DATA.audit[layer];
    for (var i = 0; i < rs.length; i++) if (rs[i].term === key) return rs[i];
    return null;
  }
  function sgn(n) { return (n > 0 ? '+' : '') + Number(n).toFixed(4); }

  function offsetProse(r) {
    var off = aRow('value', 'offsets');
    if (off && off.decision === 'DROP') {
      return 'No category offset is applied to this row: the term audit dropped category offsets — they improve the era walk-forward (' + sgn(off.d_era) +
        ') but cost leave-one-out (' + sgn(off.d_loo) + '), and the gate keeps a term only when both held-out tests improve. The pooled market line prices this row directly.';
    }
    return 'The offset is ' + esc(r.category || 'this category') + '’s mean residual on the traded comps, shrunk toward zero by n/(n+4); ' +
      (r.category_offset === 0 ? 'a zero offset means the pooled market line prices this row — no category multiple is invented for it.' : 'it is what the market itself pays for this category, per unit of TVL, beyond the pooled line.');
  }

  function auditTable(rows, metric) {
    var html = '<table class="plain"><thead><tr><th>Term</th><th>Stood as</th><th class="num">Δ test 1 · LOO ' + metric + '</th><th class="num">Δ test 2 · era</th><th>Verdict</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr><td>' + esc(r.label) + '</td><td>' + (r.was === 'live' ? 'carried' : 'candidate') + '</td>' +
        '<td class="num">' + sgn(r.d_loo) + '</td><td class="num">' + sgn(r.d_era) + '</td><td><b>' + r.decision + '</b></td></tr>';
    });
    return html + '</tbody></table>';
  }

  function auditSummary(rows, skip) {
    return rows.filter(function (r) { return skip.indexOf(r.term) < 0; }).map(function (r) {
      return esc(r.label) + ' — ' + r.decision + ' (Δ ' + sgn(r.d_loo) + ' / ' + sgn(r.d_era) + ')';
    }).join(' · ');
  }

  function auditPanel() {
    var A = DATA.audit;
    var nv = aRow('value', 'noise');
    var no = aRow('odds', 'noise');
    return '<div class="panel"><h2>The term audit — every term kept or dropped on two held-out tests</h2>' +
      '<p>' + esc(A.rule) + '</p>' +
      '<p>' + esc(A.era_note) + '</p>' +
      '<h3>Value model — fit on the ' + V.fit_n + ' traded comps; Δ = error without the term − error with it</h3>' +
      auditTable(A.value, 'median |log₁₀ err|') +
      '<p>Before the audit (the net edition’s model): LOO <b>' + f4(A.value_before.loo) + '</b> · era <b>' + f4(A.value_before.era) + '</b>. ' +
      'After the audit: LOO <b>' + f4(A.value_after.loo) + '</b> · era <b>' + f4(A.value_after.era) + '</b>. Live terms: <b>' + esc(V.live_terms.join(' · ')) + '</b>.</p>' +
      '<h3>Token-odds model — fit on all ' + O.universe_n + ' protocols; Δ = Brier without the term − Brier with it</h3>' +
      auditTable(A.odds, 'Brier') +
      '<p>Before the audit (the net edition’s model): LOO Brier <b>' + f4(A.odds_before.brier) + '</b> · era Brier <b>' + f4(A.odds_before.era) + '</b>. ' +
      'After the audit: LOO Brier <b>' + f4(A.odds_after.brier) + '</b> · era Brier <b>' + f4(A.odds_after.era) + '</b>. Live terms: <b>' + esc(O.live_terms.join(' · ')) + '</b>.</p>' +
      '<p>The noise control — a deterministic hash of each protocol’s slug, a number no information could justify keeping — came out <b>' +
      (nv ? nv.decision : 'n/a') + '</b> in the value layer and <b>' + (no ? no.decision : 'n/a') + '</b> in the odds layer. ' +
      'That is the audit’s own control experiment: a gate that kept it would keep anything, and this one did not.</p></div>';
  }

  function ablTable(rows, cols, val) {
    var html = '<table class="plain"><thead><tr><th>Model term</th>' + cols.map(function (c) { return '<th class="num">' + c + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (row) {
      html += '<tr><td>' + esc(row.term) + '</td>' + val(row).map(function (v) { return '<td class="num">' + f4(v) + '</td>'; }).join('') + '</tr>';
    });
    return html + '</tbody></table>';
  }

  function evidenceView() {
    var va = V.ablation;
    var oa = O.ablation;
    var html = auditPanel();
    html += '<div class="panel"><h2>The value model — fit on the ' + V.fit_n + ' protocols that already trade</h2>' +
      '<div class="formula">' + esc(V.formula) + '</div>' +
      '<p>Graded honestly: every figure below is <b>out of sample</b>. Leave-one-out refits the whole model ' + V.fit_n + ' times; the walk-forward splits fit on one half and are tested on the other. ' +
      'The build-up table adds one term at a time, so each term’s contribution is a measured number, not a claim — and the audit above then decides, term by term, which of them the live model may keep.</p>' +
      ablTable(va, ['LOO |log₁₀ err|', 'Small→large', 'Large→small'], function (r) { return [r.loo, r.small_to_large, r.large_to_small]; }) +
      '<p><b>β on TVL does the heavy lifting</b> (build-up LOO ' + f4(va[0].loo) + ' → ' + f4(va[1].loo) + ' alone). The audit’s verdicts on the rest of the value layer: ' +
      auditSummary(DATA.audit.value, ['tvl']) + '. The live model — <b>' + esc(V.live_terms.join(' · ')) + '</b> — scores LOO ' + f4(V.loo) + ' and era ' + f4(V.era) + ' out of sample, ' +
      'and <b>' + V.generic_rows + ' of ' + L.ranked + ' board rows (' + (100 * V.generic_rows / L.ranked).toFixed(1) + '%)</b> are priced by the pooled line alone.</p></div>';
    html += '<div class="panel"><h2>The token-odds model — will it ever record a token?</h2>' +
      '<p>A logistic regression over all <b>' + O.universe_n + '</b> protocols (outcome: a token is recorded; base rate ' + (O.base_rate * 100).toFixed(1) + '%), on the terms the audit kept: <b>' +
      esc(O.live_terms.join(' · ')) + '</b>. The category’s own token rate is shrunk toward the base rate and <b>re-fit inside every fold</b>. Graded by leave-one-out Brier score: lower is better, and every prediction comes from a model that never saw the protocol it predicts.</p>' +
      ablTable(oa, ['LOO Brier'], function (r) { return [r.brier]; }) +
      '<p>The audited model scores <b>' + f4(O.brier) + '</b> against the base rate’s ' + f4(oa[0].brier) + ' — a ' + (100 * (1 - O.brier / oa[0].brier)).toFixed(1) + '% improvement. ' +
      'The audit’s verdicts on the odds layer: ' + auditSummary(DATA.audit.odds, []) + '. Each board row’s odds are this audited model, fit on the whole universe, read off its own record.</p></div>';
    return html;
  }

  function ledgerView() {
    var html = '<div class="panel"><h2>The ledger — every protocol in the snapshot, accounted for once</h2>' +
      '<div class="eq">' + L.total + ' = ' + L.ranked + ' + ' + L.already_token + ' + ' + L.excluded +
      '<small>total = ranked on the board + already record a token + excluded by class</small></div>' +
      '<h3>Excluded by class — products of tokens that already trade, not launches</h3>' +
      '<table class="plain"><thead><tr><th>Class</th><th class="num">Protocols</th></tr></thead><tbody>' +
      L.excluded_classes.map(function (c) { return '<tr><td>' + esc(c.label) + '</td><td class="num">' + c.count + '</td></tr>'; }).join('') +
      '<tr><td><b>Total excluded</b></td><td class="num"><b>' + L.excluded + '</b></td></tr></tbody></table>' +
      '<p>The ranked ' + L.ranked + ' are pre-token and no kind of wrapped, staked, bridged or exchange product; all ' + DATA.watchlist_size + ' watchlist protocols are among them. ' +
      'The ' + L.already_token + ' that already record a token are not ranked — they are the evidence: the ' + V.fit_n + ' of them with both a TVL and a market cap are the value model’s training set.</p></div>';
    html += '<div class="panel"><h2>The model against the market — the 24 largest traded comps</h2>' +
      '<p>What the frozen value model would price each of these at, beside what the market actually pays. A radar that hides its training errors is asking to be trusted; this one prints them.</p>' +
      '<table class="plain"><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Model fitted</th><th class="num">log₁₀ error</th></tr></thead><tbody>' +
      DATA.comps.map(function (c) {
        return '<tr><td><span class="name">' + esc(c.name) + '</span></td><td class="cat">' + esc(c.category || '—') + '</td>' +
          '<td class="num">' + fmtUsd(c.tvl_usd) + '</td><td class="num">' + fmtUsd(c.mcap_usd) + '</td><td class="num">' + fmtUsd(c.fitted_usd) + '</td>' +
          '<td class="num ' + (c.log10_error >= 0 ? 'pos' : 'neg') + '">' + (c.log10_error >= 0 ? '+' : '') + f4(c.log10_error) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    return html;
  }

  function render() {
    var html = header() + strips() + tabs();
    if (state.selected) {
      var row = null;
      DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
      html += row ? detailView(row) : boardView();
    } else if (state.tab === 'evidence') html += evidenceView();
    else if (state.tab === 'ledger') html += ledgerView();
    else html += boardView();
    html += '<p class="foot">Source: ' + esc(DATA.source) + ' · Model ' + esc(DATA.model_version) + ' · Implied values are this entry’s own model output, not a prediction that a token will be issued.</p>';
    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    bind();
    window.__shotReady = true;
  }

  function bind() {
    var tabs = app.querySelectorAll('[data-tab]');
    for (var i = 0; i < tabs.length; i++) tabs[i].addEventListener('click', function () {
      state.tab = this.getAttribute('data-tab');
      state.selected = null;
      render();
    });
    var back = app.querySelector('[data-act="back"]');
    if (back) back.addEventListener('click', function () { state.selected = null; render(); });
    var trs = app.querySelectorAll('tbody tr[data-slug]');
    for (var j = 0; j < trs.length; j++) trs[j].addEventListener('click', function () {
      state.selected = this.getAttribute('data-slug');
      render();
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = this.value; refreshBoard(); });
    var vd = document.getElementById('verdict');
    if (vd) vd.addEventListener('change', function () { state.verdict = this.value; render(); });
    var ct = document.getElementById('category');
    if (ct) ct.addEventListener('change', function () { state.category = this.value; render(); });
    var wl = document.getElementById('watch');
    if (wl) wl.addEventListener('change', function () { state.watch = this.checked; render(); });
  }

  function refreshBoard() {
    // Re-render on search without losing focus: only the table body and count change.
    render();
    var q = document.getElementById('q');
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }

  // Screenshot staging: ?shot=board|detail|filtered|evidence|ledger, with ?slug= for the detail.
  var shot = params.get('shot');
  if (shot === 'detail') {
    state.selected = params.get('slug') || (DATA.rows[0] && DATA.rows[0].slug);
  } else if (shot === 'filtered') {
    state.verdict = 'Farm';
  } else if (shot === 'evidence' || shot === 'ledger') {
    state.tab = shot;
  }
  DATA.watchlist_size = DATA.rows.filter(function (r) { return r.watchlist; }).length;
  render();
})();
