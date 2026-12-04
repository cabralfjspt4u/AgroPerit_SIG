/* AGROPERIT Sinistros – percentagens apuradas na peritagem, cadeia de remanescentes e direito a indemnização */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nf = (n, d) => n == null || isNaN(n) ? '' : Number(n).toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d });
  const norm = s => DB.norm(s);

  /* ---------- tema ---------- */
  const root = document.documentElement;
  function setTheme(t) { root.setAttribute('data-theme', t); try { localStorage.setItem('agroperit-tema', t); } catch (e) {} }
  let saved = null; try { saved = localStorage.getItem('agroperit-tema'); } catch (e) {}
  setTheme(saved || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('theme').onclick = () => setTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');

  let ALL = [], CALC = new Map(), FIL = [], ROWS = [], tab = 'res', nifSel = '';
  let CLOUD = false, ROLE = 'admin', PUBLISHING = false;
  const conn = () => Store.conn;
  const canWrite = () => !CLOUD || ROLE === 'admin';

  function fillOpts(id, pares, rotulo) {
    const el = $(id), cur = el.value;
    el.innerHTML = '<option value="">' + rotulo + '</option>' + pares.map(([v, l]) => '<option value="' + esc(v) + '">' + esc(l) + '</option>').join('');
    if (pares.some(p => p[0] === cur)) el.value = cur;
  }
  function reload() {
    ALL = DB.items(conn()).map(r => { r.cultura_grupo = CULT.grupo(r.cultura); return r; });
    CALC = new Map(DB.calcSinistros(conn()).map(r => [r.id, r]));
    const uniq = k => [...new Set(ALL.map(r => r[k]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt'));
    const cs = DB.causas(conn()), parCs = cs.map(c => [String(c.id), c.nome]);
    fillOpts('fRef', uniq('referencia').map(v => [v, v]), '(todas as referências)');
    fillOpts('fCult', uniq('cultura_grupo').map(v => [v, v]), '(todas as culturas)');
    fillOpts('fCausa', parCs, '(todas as causas)'); fillOpts('novaCausa', parCs, '(causa por definir)');
    fillOpts('bulkNum', conn().all('SELECT DISTINCT num FROM sinistro ORDER BY num').map(x => [String(x.num), 'n.º ' + x.num]), '(n.º)'); fillOpts('bulkCausa', parCs, '(causa)');
    fillOpts('causaRisco', DB.riscosLista(conn()).map(r => [r.chave, r.nome]), '(sem PMI associado)');
    $('listaCausas').textContent = cs.map(c => c.nome).join(' · ');
    const tms = new Map(); ALL.forEach(r => tms.set(r.nif, r.tomador));
    $('dlTom').innerHTML = [...tms.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'pt')).map(([nif, nome]) => '<option value="' + esc(nome + ' (' + nif + ')') + '"></option>').join('');
    applyFilters();
  }
  function applyFilters() {
    const tv = $('fTom').value, tn = tv.match(/\(([^()]+)\)\s*$/), q = tn ? '' : norm(tv);
    const rf = $('fRef').value, cu = $('fCult').value, ca = $('fCausa').value;
    FIL = ALL.filter(r => (!tn || String(r.nif) === tn[1]) && (!q || norm(r.tomador).includes(q) || String(r.nif).includes(q)) && (!rf || r.referencia === rf) && (!cu || r.cultura_grupo === cu));
    const nifs = new Set(FIL.map(r => String(r.nif))); nifSel = (tn || q) && nifs.size === 1 ? [...nifs][0] : '';
    ROWS = FIL.map(r => Object.assign({}, CALC.get(r.id), { cultura_grupo: r.cultura_grupo }));
    if (ca) ROWS = ROWS.filter(r => r.passos.some(p => String(p.causa_id) === ca));
    render();
  }
  ['fRef', 'fCult', 'fCausa'].forEach(id => { $(id).onchange = applyFilters; });
  $('fTom').oninput = applyFilters; $('chkSo').onchange = applyFilters;
  $('fClear').onclick = () => { $('fTom').value = ''; ['fRef', 'fCult', 'fCausa'].forEach(id => { $(id).value = ''; }); applyFilters(); };
  function setTab(t) { tab = t; $('tabRes').className = t === 'res' ? 'on' : ''; $('tabDet').className = t === 'det' ? 'on' : ''; render(); }
  $('tabRes').onclick = () => setTab('res'); $('tabDet').onclick = () => setTab('det');

  /* ---------- apresentação ---------- */
  const estadoHtml = r => r.estado === 'sim' ? '<span class="sim">Sim</span>' : r.estado === 'nao' ? '<span class="nao">Não</span>'
    : r.estado === 'incompleto' ? '<span class="inc" title="Falta a causa do sinistro ou o PMI dessa causa na tabela da subparcela">Por definir</span>' : '<span class="nao">—</span>';
  const cadeiaTxt = r => r.passos.length ? 'Segurado: ' + nf(r.seg_kg, 2) + ' kg\n' + r.passos.map(p => 'Sinistro ' + p.num + (p.causa ? ' (' + p.causa + ')' : '') + ': ' + nf(p.pct, 2) + '% de ' + nf(p.antes_kg, 2) + ' kg = perde ' + nf(p.perda_kg, 2) + ' kg → ficam ' + nf(p.rem_kg, 2) + ' kg (acumulado ' + nf(p.cum_pct, 2) + '%' + (p.pmi != null ? ', PMI ' + nf(p.pmi, 1) + '%' + (p.pmi_origem === 'geral' ? ' (igual em todas as causas)' : '') : ', PMI por definir') + ')').join('\n') : '';
  /* cabeçalho com o tomador escolhido (fica em cima, em vez de repetido em cada linha) */
  function renderCtx() {
    const chips = [];
    if (nifSel) { const l = ALL.filter(r => String(r.nif) === nifSel);
      if (l.length) { chips.push(['Tomador', l[0].tomador + ' · NIF ' + l[0].nif]);
        const ap = [...new Set(l.map(r => r.apolice + ' / ' + r.adesao_n))], rf = [...new Set(l.map(r => r.referencia).filter(Boolean))];
        chips.push([ap.length > 1 ? 'Apólices / adesões' : 'Apólice / adesão', ap.slice(0, 3).join(' · ') + (ap.length > 3 ? ' …' : '')]); } }
    $('ctx').innerHTML = chips.map(([k, v]) => '<div class="ctxi"><small>' + esc(k) + '</small><b>' + esc(v) + '</b></div>').join('');
  }
  function render() {
    const comP = ROWS.filter(r => r.passos.length), sk = comP.reduce((a, r) => a + r.seg_kg, 0), pk = comP.reduce((a, r) => a + r.perda_kg, 0);
    renderCtx();
    const dir = comP.filter(r => r.estado === 'sim').length, inc = comP.filter(r => r.estado === 'incompleto').length;
    const refs = [...new Set(ROWS.map(r => r.referencia).filter(Boolean))];
    $('tot').innerHTML = (refs.length ? '<div class="kpi" title="' + esc(refs.join(', ')) + '"><span>Referência</span><b>' + (refs.length === 1 ? esc(refs[0]) : refs.length + ' referências') + '</b></div>' : '') + '<div class="kpi"><span>Subparcelas com prejuízo</span><b>' + comP.length + '</b></div>' +
      '<div class="kpi"><span>Kg segurados</span><b>' + nf(sk, 1) + ' <small>kg</small></b></div>' +
      '<div class="kpi big"><span>Kg perdidos</span><b>' + nf(pk, 1) + ' <small>kg</small></b></div>' +
      '<div class="kpi big"><span>Prejuízo global</span><b>' + (sk ? nf(pk / sk * 100, 2) : '0') + ' <small>%</small></b></div>' +
      '<div class="kpi"><span>Com direito</span><b>' + dir + '</b></div>' + (inc ? '<div class="kpi alerta" title="Falta a causa do sinistro ou o PMI dessa causa"><span>Por definir</span><b>' + inc + '</b></div>' : '');
    if (!ALL.length) { $('tbl').innerHTML = '<div class="note">Ainda não há dados. Importe primeiro o Parcelário.</div>'; return; }
    if (tab === 'res') {
      const res = DB.resumoSinistros(ROWS).sort((a, b) => String(a.tomador).localeCompare(String(b.tomador), 'pt'));
      if (!res.length) { $('tbl').innerHTML = '<div class="note">Ainda não há sinistros com percentagem. Escolha um tomador, crie um sinistro e escreva as percentagens' + (canWrite() ? ', ou importe o Excel.' : '.') + '</div>'; return; }
      $('tbl').innerHTML = '<table class="t"><tr><th>Tomador</th><th>NIF</th><th class="n">Sinistros</th><th class="n">Subparcelas</th><th class="n">Kg segurados</th><th class="n">Kg perdidos</th><th class="n">Remanescente (kg)</th><th class="n">% global</th><th class="n">Com direito</th><th class="n">Por definir</th></tr>' +
        res.map(a => '<tr data-k="' + esc(a.nif) + '"><td>' + esc(a.tomador) + '</td><td>' + esc(a.nif) + '</td><td class="n">' + a.n_sinistros + '</td><td class="n">' + a.n_itens + '</td><td class="n">' + nf(a.seg_kg, 1) + '</td><td class="n">' + nf(a.perda_kg, 1) + '</td><td class="n">' + nf(a.rem_kg, 1) + '</td><td class="n">' + nf(a.pct_global, 2) + '</td><td class="n">' + a.direito + '</td><td class="n">' + (a.incompleto || '') + '</td></tr>').join('') +
        '</table><div class="note">Clique num tomador para ver o detalhe e escrever percentagens.</div>';
      return;
    }
    if (nifSel) return renderGrelha();
    const lista = ROWS.filter(r => r.passos.length).sort((a, b) => String(a.tomador).localeCompare(String(b.tomador), 'pt') || String(a.parcela).localeCompare(String(b.parcela)));
    if (!lista.length) { $('tbl').innerHTML = '<div class="note">Sem subparcelas com prejuízo nestes filtros. Para escrever percentagens, escolha um tomador no filtro.</div>'; return; }
    $('tbl').innerHTML = '<table class="t"><tr><th>Tomador</th><th>Ref.</th><th>Parcela / Sub.</th><th>Cultura</th><th class="n">Kg segurados</th><th class="n">Sinistros</th><th class="n">Perda (kg)</th><th class="n">Remanescente (kg)</th><th class="n">% global</th><th class="n">PMI %</th><th>Direito</th></tr>' +
      lista.slice(0, 500).map(r => '<tr title="' + esc(cadeiaTxt(r)) + '"><td>' + esc(r.tomador) + '</td><td>' + esc(r.referencia) + '</td><td>' + esc(r.parcela + ' / ' + (r.sub_ref || r.nosa)) + '</td><td title="' + esc(CULT.detalhe(r.cultura)) + '">' + esc(r.cultura_grupo) + '</td><td class="n">' + nf(r.seg_kg, 2) + '</td><td class="n">' + r.passos.length + '</td><td class="n">' + nf(r.perda_kg, 2) + '</td><td class="n">' + nf(r.rem_kg, 2) + '</td><td class="n">' + nf(r.pct_global, 2) + '</td><td class="n">' + nf(r.pmi_final, 1) + '</td><td>' + estadoHtml(r) + '</td></tr>').join('') +
      '</table>' + (lista.length > 500 ? '<div class="note">A mostrar 500 de ' + lista.length + '. Use os filtros.</div>' : '');
  }
  function renderGrelha() {
    const rf = $('fRef').value, adm = canWrite(), causas = DB.causas(conn());
    const sins = conn().all('SELECT * FROM sinistro WHERE tomador_nif=? ORDER BY referencia, num', [nifSel]).filter(s => !rf || s.referencia === rf);
    let rows = ROWS.filter(r => String(r.nif) === nifSel).sort((a, b) => String(a.parcela).localeCompare(String(b.parcela)) || String(a.sub_ref || a.nosa).localeCompare(String(b.sub_ref || b.nosa), 'pt', { numeric: true }));
    if ($('chkSo').checked) rows = rows.filter(r => r.passos.length);
    const nome = (rows[0] && rows[0].tomador) || nifSel;
    const cab = sins.map(s => { const c = s.causa_id ? causas.find(x => x.id === s.causa_id) : null;
      return '<th class="sinh"><b>Sinistro ' + s.num + '</b>' + (s.referencia ? ' <span class="muted">(' + esc(s.referencia) + ')</span>' : '') +
        (adm ? '<select data-cs="' + s.id + '"><option value="">(causa por definir)</option>' + causas.map(x => '<option value="' + x.id + '"' + (x.id === s.causa_id ? ' selected' : '') + '>' + esc(x.nome) + '</option>').join('') + '</select><input type="date" data-ds="' + s.id + '" value="' + esc(s.data || '') + '"><button class="mini danger" type="button" data-del="' + s.id + '">apagar sinistro</button>'
          : '<span class="sub">' + esc(c ? c.nome : 'causa por definir') + (s.data ? ' · ' + esc(s.data) : '') + '</span>') + '</th>'; }).join('');
    const corpo = rows.map(r => '<tr title="' + esc(cadeiaTxt(r)) + '"><td>' + esc(r.parcela + ' / ' + (r.sub_ref || r.nosa)) + '</td><td title="' + esc(CULT.detalhe(r.cultura)) + '">' + esc(r.cultura_grupo) + '</td><td class="n">' + nf(r.seg_kg, 2) + '</td>' +
      sins.map(s => { const p = r.passos.find(x => x.sinistro_id === s.id);
        const sub = p ? '<span class="sub">perde ' + nf(p.perda_kg, 2) + ' kg · ficam ' + nf(p.rem_kg, 2) + '</span>' : '';
        return '<td class="n">' + (adm ? '<input class="pctin" type="number" min="0" max="100" step="0.1" data-s="' + s.id + '" data-i="' + r.id + '" value="' + (p ? p.pct : '') + '"> %' : (p ? nf(p.pct, 2) + ' %' : '')) + sub + '</td>'; }).join('') +
      '<td class="n">' + nf(r.rem_kg, 2) + '</td><td class="n">' + nf(r.perda_kg, 2) + '</td><td class="n">' + (r.passos.length ? nf(r.pct_global, 2) + ' %' : '') + '</td><td class="n">' + (r.passos.length ? nf(r.pmi_final, 1) : '') + '</td><td>' + estadoHtml(r) + '</td></tr>').join('');
    const T = rows.reduce((a, r) => ({ seg: a.seg + r.seg_kg, rem: a.rem + r.rem_kg, perda: a.perda + r.perda_kg }), { seg: 0, rem: 0, perda: 0 });
    $('tbl').innerHTML = '<div class="note"><b>' + esc(nome) + '</b> · ' + sins.length + ' sinistro(s)' + (sins.length || !adm ? '' : ' · use “Criar sinistro para este tomador” à esquerda') + '. Passe o rato por cima de uma linha para ver a cadeia de cálculo.</div>' +
      '<table class="t"><tr><th>Parcela / Sub.</th><th>Cultura</th><th class="n">Kg segurados</th>' + cab + '<th class="n">Remanescente (kg)</th><th class="n">Perda total (kg)</th><th class="n">% global</th><th class="n">PMI %</th><th>Direito</th></tr>' + corpo +
      '<tr class="tot"><td>Total</td><td></td><td class="n">' + nf(T.seg, 2) + '</td>' + sins.map(() => '<td></td>').join('') + '<td class="n">' + nf(T.rem, 2) + '</td><td class="n">' + nf(T.perda, 2) + '</td><td class="n">' + (T.seg ? nf(T.perda / T.seg * 100, 2) + ' %' : '') + '</td><td></td><td></td></tr></table>';
  }
  $('tbl').onclick = async e => {
    const t = e.target, del = t.closest && t.closest('button[data-del]');
    if (del) {
      if (!canWrite()) return;
      if (!confirm('Apagar este sinistro e todas as suas percentagens' + (CLOUD ? ', também na nuvem' : '') + '?')) return;
      DB.deleteSinistro(conn(), Number(del.getAttribute('data-del'))); await depois('Sinistro apagado.'); return;
    }
    const tr = t.closest && t.closest('tr[data-k]');
    if (tr) { const k = tr.getAttribute('data-k'), r = ALL.find(x => String(x.nif) === k); if (r) { $('fTom').value = r.tomador + ' (' + r.nif + ')'; applyFilters(); setTab('det'); } }
  };
  $('tbl').onchange = async e => {
    const t = e.target, g = k => (t.getAttribute ? t.getAttribute(k) : null); if (!canWrite()) return;
    if (g('data-s') != null) {
      try { DB.setAvaliacao(conn(), Number(g('data-s')), Number(g('data-i')), t.value); } catch (er) { $('msgS').textContent = er.message; reload(); return; }
      await depois('Percentagem guardada.'); return;
    }
    if (g('data-cs') != null) { DB.setSinistro(conn(), Number(g('data-cs')), { causa_id: t.value ? Number(t.value) : null }); await depois('Causa atualizada.'); return; }
    if (g('data-ds') != null) { DB.setSinistro(conn(), Number(g('data-ds')), { data: t.value }); await depois('Data atualizada.'); }
  };
  async function depois(msg) { try { await Store.save(); } catch (e) {} reload(); $('msgS').textContent = msg; await publish(); }

  /* ---------- novo sinistro e causas (administrador) ---------- */
  $('btnNovoSin').onclick = async () => {
    if (!canWrite()) return;
    if (!nifSel) { $('msgS').textContent = 'Escolha primeiro um tomador (escreva o nome ou o NIF e escolha na lista).'; return; }
    let ref = $('fRef').value; const refs = [...new Set(ALL.filter(r => String(r.nif) === nifSel).map(r => r.referencia))];
    if (!ref) { if (refs.length === 1) ref = refs[0]; else { $('msgS').textContent = 'Este tomador tem mais do que uma referência: escolha a referência no filtro.'; return; } }
    DB.novoSinistro(conn(), nifSel, ref, $('novaCausa').value ? Number($('novaCausa').value) : null, $('novaData').value || null);
    setTab('det'); await depois('Sinistro criado. Escreva agora as percentagens na tabela.');
  };
  $('btnBulk').onclick = async () => {
    if (!canWrite()) return;
    const num = $('bulkNum').value, causa = $('bulkCausa').value, rf = $('fRef').value;
    if (!num || !causa) { $('msgS').textContent = 'Escolha o número do sinistro e a causa.'; return; }
    const n = conn().all('SELECT COUNT(*) AS n FROM sinistro WHERE num=?' + (rf ? ' AND referencia=?' : ''), [Number(num)].concat(rf ? [rf] : []))[0].n;
    if (!n) { $('msgS').textContent = 'Não há sinistros com esse número.'; return; }
    const nome = DB.causas(conn()).find(c => String(c.id) === causa).nome;
    if (!confirm('Definir “' + nome + '” como causa de ' + n + ' sinistro(s) n.º ' + num + (rf ? ' (referência ' + rf + ')' : ' (todos os tomadores)') + '? Substitui a causa que já lá estiver.')) return;
    DB.setCausaPorNumero(conn(), Number(num), Number(causa), rf); await depois(n + ' sinistro(s) atualizado(s).');
  };
  $('btnCausa').onclick = async () => {
    if (!canWrite()) return;
    try { const r = DB.addCausa(conn(), $('causaNome').value, $('causaRisco').value); $('causaNome').value = ''; await depois(r.nova ? 'Causa acrescentada.' : 'Essa causa já existe.'); }
    catch (e) { $('msgS').textContent = e.message; }
  };

  /* ---------- importar só as percentagens ---------- */
  function pickSheet(wb) {
    for (const n of wb.SheetNames) { const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '', raw: true }); if (rows.length && Object.keys(rows[0]).some(h => norm(h) === 'APOLICE')) return rows; }
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
  }
  $('fileSin').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f || !canWrite()) return;
    let html;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true }), rep = DB.importSinistros(conn(), pickSheet(wb), f.name, {});
      html = '<div class="rep"><b>' + esc(f.name) + '</b>' + (rep.colunas.length ? 'Colunas de percentagem encontradas: sinistro ' + rep.colunas.join(', ') + '.<br>' : '') +
        rep.linhas + ' subparcelas com prejuízo lidas: <b style="display:inline">' + rep.novas + ' avaliações novas</b>, ' + rep.atualizadas + ' atualizadas, ' + rep.iguais + ' já existiam. ' + rep.sinistrosNovos + ' sinistro(s) criado(s)' + (rep.sinistrosNovos ? ' (a causa fica por definir: escolha-a no topo de cada sinistro)' : '') + '.' +
        (rep.semItemTotal ? '<ul>' + rep.semItem.slice(0, 6).map(m => '<li>' + esc(m) + '</li>').join('') + (rep.semItemTotal > 6 ? '<li>… e mais ' + (rep.semItemTotal - 6) + '.</li>' : '') + '</ul><div>Importe essas subparcelas no Parcelário primeiro.</div>' : '') +
        (rep.avisos.length ? '<ul>' + rep.avisos.map(m => '<li>' + esc(m) + '</li>').join('') + '</ul>' : '') + '</div>';
    } catch (err) { html = '<div class="rep"><b>' + esc(f.name) + '</b><span style="color:var(--err)">Não foi possível importar: ' + esc(err.message) + '</span></div>'; }
    $('impS').innerHTML = html; e.target.value = '';
    try { await Store.save(); } catch (er) {}
    reload(); await publish();
  });

  /* ---------- exportar ---------- */
  $('btnCsvS').onclick = () => {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"', n = (v, d) => v == null ? '' : Number(v).toFixed(d).replace('.', ',');
    const maxP = ROWS.reduce((m, r) => Math.max(m, r.passos.length), 0), cab = ['Tomador', 'NIF', 'Referência', 'Parcela', 'Subparcela', 'Cultura', 'Kg segurados'];
    for (let k = 1; k <= maxP; k++) cab.push('Sinistro ' + k + ' causa', 'Sinistro ' + k + ' %', 'Sinistro ' + k + ' perda kg', 'Sinistro ' + k + ' remanescente kg');
    cab.push('Remanescente final kg', 'Perda total kg', '% global', 'PMI %', 'Direito a indemnização');
    const dir = r => r.estado === 'sim' ? 'Sim' : r.estado === 'nao' ? 'Não' : r.estado === 'incompleto' ? 'Por definir' : '';
    const linhas = [cab.map(q).join(';')].concat(ROWS.map(r => { const c = [q(r.tomador), q(r.nif), q(r.referencia), q(r.parcela), q(r.sub_ref || r.nosa), q(r.cultura_grupo), n(r.seg_kg, 2)];
      for (let k = 0; k < maxP; k++) { const p = r.passos[k]; c.push(q(p ? p.causa : ''), p ? n(p.pct, 2) : '', p ? n(p.perda_kg, 2) : '', p ? n(p.rem_kg, 2) : ''); }
      c.push(n(r.rem_kg, 2), n(r.perda_kg, 2), r.passos.length ? n(r.pct_global, 2) : '', r.passos.length ? n(r.pmi_final, 1) : '', q(dir(r))); return c.join(';'); }));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = 'agroperit-sinistros.csv'; document.body.appendChild(a); a.click(); a.remove();
  };

  /* ---------- nuvem: perfis e publicação (o login está em gate.js) ---------- */
  function applyRole() { $('secAdmin').hidden = !canWrite(); $('nuvem').hidden = !CLOUD; }
  async function loadFromCloud() {
    if (DB.pendingCount(conn()) && !confirm('Há alterações ainda não publicadas que se vão perder. Continuar?')) return;
    Store.reset(); $('nuvemMsg').textContent = '';
    try { await Cloud.pull(conn(), (t, n) => { $('tot').textContent = 'A descarregar dados da nuvem… ' + t + ' (' + n + ')'; }); $('nuvemMsg').textContent = 'Dados da nuvem carregados às ' + new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' }) + '.'; }
    catch (e) { $('nuvemMsg').textContent = 'Não foi possível descarregar: ' + e.message; }
    reload();
  }
  async function publish() {
    if (!CLOUD || ROLE !== 'admin' || PUBLISHING) return;
    const n = DB.pendingCount(conn()); if (!n) return;
    PUBLISHING = true; $('btnRetryPub').hidden = true; $('nuvemMsg').textContent = 'A publicar ' + n + ' alterações na nuvem…';
    try { await Cloud.push(conn(), (t, e) => { $('nuvemMsg').textContent = 'A publicar… ' + e + ' de ' + n; }); $('nuvemMsg').textContent = 'Publicado na nuvem.'; }
    catch (e) { $('nuvemMsg').textContent = 'Não foi possível publicar: ' + e.message; $('btnRetryPub').hidden = false; }
    PUBLISHING = false;
  }
  $('btnRetryPub').onclick = publish; $('btnSync').onclick = loadFromCloud;

  (async () => {
    try {
      const g = await Gate.start(); CLOUD = g.cloud; ROLE = g.role;
      if (CLOUD) { await Store.initMemory(); applyRole(); $('nuvemTxt').textContent = (g.email || '') + ' · ' + (ROLE === 'admin' ? 'administrador (pode editar)' : 'consulta'); await loadFromCloud(); }
      else { await Store.init(); applyRole(); reload(); }
    } catch (e) { $('fatal').hidden = false; $('fatal').textContent = e.message; }
  })();
})();
