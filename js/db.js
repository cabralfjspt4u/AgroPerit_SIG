/* AGROPERIT Parcelário – organização dos dados (SQLite), importação sem duplicados, arquivo-morto e consultas.
   Funciona com qualquer "ligação" que tenha: exec(sql), run(sql,params), all(sql,params), lastId(). */
(function (root) {
  'use strict';

  /* =================== ESTRUTURA DA BASE DE DADOS ===================
     Cada informação fica guardada UMA só vez:
       tomador      quem é (NIF, nome, NIFAP)
       adesao       contrato: apólice + nº de adesão (ou "sem nº" + NIF nas apólices individuais)
       parcela      nº da parcela IFAP e concelho
       subparcela   cada subparcela + o que vem do iSIP/IFAP (polígono, classe, área…)
       cultura      descrições de cultura (guardadas uma vez)
       item         o que está seguro: adesão + subparcela (+ sub_ref, ex. "38.1") → cultura, ha, produtividade, preço
       risco/perfil/perfil_risco   franquias, PMI e agravamentos (conjuntos iguais guardados uma vez)
     NÃO se guarda o que se calcula: produção = ha × produtividade; capital = produção × preço.
     ARQUIVO-MORTO: item.oculto_em preenchido = o item (e o seu polígono) deixa de aparecer em tudo. */
  const ITEM_DDL = (n) => `CREATE TABLE IF NOT EXISTS ${n}(
  id INTEGER PRIMARY KEY, adesao_id INTEGER NOT NULL REFERENCES adesao(id),
  subparcela_id INTEGER NOT NULL REFERENCES subparcela(id), cultura_id INTEGER REFERENCES cultura(id),
  sub_ref TEXT NOT NULL DEFAULT '', ha REAL, prod_kg_ha REAL, preco_eur_kg REAL, idade TEXT, oculto_em TEXT,
  perfil_id INTEGER REFERENCES perfil(id),
  UNIQUE(adesao_id, subparcela_id, sub_ref));`;
  const ADESAO_DDL = (n) => `CREATE TABLE IF NOT EXISTS ${n}(
  id INTEGER PRIMARY KEY, apolice TEXT NOT NULL, adesao_n TEXT NOT NULL, referencia TEXT NOT NULL DEFAULT '',
  tomador_nif TEXT NOT NULL REFERENCES tomador(nif),
  inicio TEXT, nif_tomador_apolice TEXT, ref_produtividade TEXT, ref_preco TEXT,
  UNIQUE(apolice, adesao_n, referencia));`;
  const VIEW_SELECT = `SELECT i.id AS id, t.nif AS nif, t.nome AS tomador, a.apolice AS apolice, a.adesao_n AS adesao_n, a.referencia AS referencia, a.inicio AS inicio,
       p.parcela AS parcela, s.nosa AS nosa, i.sub_ref AS sub_ref, p.concelho_cod AS concelho_cod, p.concelho AS concelho,
       c.descricao AS cultura, i.ha AS ha, i.prod_kg_ha AS prod_kg_ha, i.preco_eur_kg AS preco_eur_kg, i.idade AS idade,
       i.ha * i.prod_kg_ha AS producao_kg, i.ha * i.prod_kg_ha * i.preco_eur_kg AS capital_eur,
       s.id AS subparcela_id, s.ifap_estado AS ifap_estado, s.ifap_area_m2 / 10000.0 AS ifap_ha, i.perfil_id AS perfil_id, i.oculto_em AS oculto_em
FROM item i JOIN adesao a ON a.id = i.adesao_id JOIN tomador t ON t.nif = a.tomador_nif
JOIN subparcela s ON s.id = i.subparcela_id JOIN parcela p ON p.parcela = s.parcela
LEFT JOIN cultura c ON c.id = i.cultura_id`;
  const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta(chave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE IF NOT EXISTS tomador(nif TEXT PRIMARY KEY, nome TEXT NOT NULL, nifap TEXT);
${ADESAO_DDL('adesao')}
CREATE TABLE IF NOT EXISTS parcela(parcela TEXT PRIMARY KEY, concelho_cod TEXT, concelho TEXT);
CREATE TABLE IF NOT EXISTS subparcela(
  id INTEGER PRIMARY KEY, parcela TEXT NOT NULL REFERENCES parcela(parcela), nosa INTEGER NOT NULL,
  ifap_estado TEXT, ifap_em TEXT, ifap_classe TEXT, ifap_grau_cob TEXT, ifap_abandono TEXT,
  ifap_data_revisao TEXT, ifap_area_m2 REAL, geom TEXT,
  UNIQUE(parcela, nosa));
CREATE TABLE IF NOT EXISTS cultura(id INTEGER PRIMARY KEY, descricao TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS risco(id INTEGER PRIMARY KEY, chave TEXT NOT NULL UNIQUE, nome TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS perfil(id INTEGER PRIMARY KEY, chave TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS perfil_risco(
  perfil_id INTEGER NOT NULL REFERENCES perfil(id), risco_id INTEGER NOT NULL REFERENCES risco(id),
  agr, franquia TEXT, pmi REAL, PRIMARY KEY(perfil_id, risco_id));
${ITEM_DDL('item')}
CREATE TABLE IF NOT EXISTS importacao(
  id INTEGER PRIMARY KEY, ficheiro TEXT, em TEXT, linhas INTEGER, novos INTEGER, atualizados INTEGER, iguais INTEGER, avisos INTEGER);
CREATE TABLE IF NOT EXISTS causa(id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE, risco_chave TEXT);
CREATE TABLE IF NOT EXISTS sinistro(
  id INTEGER PRIMARY KEY, tomador_nif TEXT NOT NULL REFERENCES tomador(nif), referencia TEXT NOT NULL DEFAULT '', num INTEGER NOT NULL,
  causa_id INTEGER REFERENCES causa(id), data TEXT, nota TEXT, UNIQUE(tomador_nif, referencia, num));
CREATE TABLE IF NOT EXISTS avaliacao(
  sinistro_id INTEGER NOT NULL REFERENCES sinistro(id), item_id INTEGER NOT NULL REFERENCES item(id), pct REAL NOT NULL,
  PRIMARY KEY(sinistro_id, item_id));
CREATE VIEW IF NOT EXISTS v_item AS ${VIEW_SELECT}
WHERE i.oculto_em IS NULL;
CREATE VIEW IF NOT EXISTS v_item_arq AS ${VIEW_SELECT}
WHERE i.oculto_em IS NOT NULL;`;

  /* bases criadas por versões anteriores: acrescenta referencia (adesão) e sub_ref/idade/oculto_em (item) */
  function migrate(conn) {
    const cols = t => { try { return conn.all('PRAGMA table_info(' + t + ')').map(r => r.name); } catch (e) { return []; } };
    const ci = cols('item'), ca = cols('adesao');
    const precisaItem = ci.length && !(ci.includes('sub_ref') && ci.includes('idade') && ci.includes('oculto_em'));
    const precisaAdesao = ca.length && !ca.includes('referencia');
    if (!precisaItem && !precisaAdesao) return;
    conn.exec('DROP VIEW IF EXISTS v_item; DROP VIEW IF EXISTS v_item_arq;');
    conn.all("SELECT name FROM sqlite_master WHERE type='trigger'").forEach(r => { if (r.name.indexOf('_alt_') === 0) conn.exec('DROP TRIGGER IF EXISTS ' + r.name); });
    let fkLigado = false; try { const f = conn.all('PRAGMA foreign_keys')[0]; fkLigado = !!(f && f.foreign_keys); } catch (e) {}
    if (fkLigado) conn.exec('PRAGMA foreign_keys=OFF');   // só durante a troca das tabelas
    conn.exec('BEGIN');
    try {
      if (precisaAdesao) {
        conn.exec(ADESAO_DDL('adesao_novo'));
        conn.exec("INSERT INTO adesao_novo(id,apolice,adesao_n,referencia,tomador_nif,inicio,nif_tomador_apolice,ref_produtividade,ref_preco) SELECT id,apolice,adesao_n,'',tomador_nif,inicio,nif_tomador_apolice,ref_produtividade,ref_preco FROM adesao");
        conn.exec('DROP TABLE adesao'); conn.exec('ALTER TABLE adesao_novo RENAME TO adesao');
      }
      if (precisaItem) {
        conn.exec(ITEM_DDL('item_novo'));
        const idade = ci.includes('idade') ? 'idade' : (ci.includes('idade_anos') ? 'CAST(idade_anos AS TEXT)' : 'NULL');
        conn.exec('INSERT INTO item_novo(id,adesao_id,subparcela_id,cultura_id,sub_ref,ha,prod_kg_ha,preco_eur_kg,idade,oculto_em,perfil_id) SELECT id,adesao_id,subparcela_id,cultura_id,' +
          (ci.includes('sub_ref') ? 'sub_ref' : "''") + ',ha,prod_kg_ha,preco_eur_kg,' + idade + ',' + (ci.includes('oculto_em') ? 'oculto_em' : 'NULL') + ',perfil_id FROM item');
        conn.exec('DROP TABLE item'); conn.exec('ALTER TABLE item_novo RENAME TO item');
      }
      conn.exec('COMMIT');
    } catch (e) { try { conn.exec('ROLLBACK'); } catch (e2) {} if (fkLigado) conn.exec('PRAGMA foreign_keys=ON'); throw e; }
    if (fkLigado) conn.exec('PRAGMA foreign_keys=ON');
  }
  const CAUSAS_BASE = [[1, 'Geada', 'GEADA'], [2, 'Granizo', 'GRANIZO'], [3, 'Tornado', 'TORNADO'], [4, 'Tromba de água', 'TROMBADEAGUA'], [5, 'Queda de neve', 'QUEDADENEVE'], [6, 'Escaldão', 'ESCALDAO']];
  function ensureSchema(conn) {
    migrate(conn);
    conn.exec('DROP VIEW IF EXISTS v_item; DROP VIEW IF EXISTS v_item_arq;');   // as vistas refrescam sempre
    conn.exec(SCHEMA); conn.run("INSERT OR IGNORE INTO meta(chave,valor) VALUES('versao','3')", []);
    CAUSAS_BASE.forEach(c => conn.run('INSERT OR IGNORE INTO causa(id,nome,risco_chave) VALUES(?,?,?)', c));
  }
  function clearAll(conn) {
    conn.exec('DELETE FROM avaliacao; DELETE FROM sinistro; DELETE FROM perfil_risco; DELETE FROM item; DELETE FROM perfil; DELETE FROM risco; DELETE FROM cultura; DELETE FROM subparcela; DELETE FROM parcela; DELETE FROM adesao; DELETE FROM tomador; DELETE FROM importacao;');
  }

  /* =================== LIMPEZA DOS VALORES DO EXCEL =================== */
  const norm = s => String(s == null ? '' : s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function parseNum(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let s = String(v).trim().replace(/[\s\u00a0€%]/g, ''); if (!s) return null;
    if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.'); else if (s.includes(',')) s = s.replace(',', '.');
    const n = Number(s); return isFinite(n) ? n : null;
  }
  /* PMI: aceita 20, 0,2 ou 0,201 e guarda sempre em percentagem, arredondada a 0,5 (20 e 20,1 → 20; 0,05 → 5) */
  function pmiPct(v) {
    const n = parseNum(v); if (n == null) return null;
    const p = (n > 0 && n <= 1) ? n * 100 : n; return Math.round(p * 2) / 2;
  }
  const txt = v => v == null ? null : (String(v).trim() || null);
  function idStr(v) { if (v == null || v === '') return null; if (typeof v === 'number') return String(Math.round(v)); return String(v).trim().replace(/\.0+$/, '') || null; }
  function subStr(v) { if (v == null || v === '') return null; if (typeof v === 'number') return String(v); return String(v).trim().replace(',', '.') || null; }
  const p2 = n => String(n).padStart(2, '0');
  function isoDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) { if (isNaN(v)) return null; const d = new Date(v.getTime() + 12 * 3600 * 1000); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
    if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400000)); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
    const s = String(v).trim(); let m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3] + '-' + p2(m[2]) + '-' + p2(m[1]);
    return s || null;
  }

  /* riscos: nomes diferentes (AGR / FRANQUIA / PMI) ficam juntos num só risco */
  const RISKS = [['Incêndio e Raio', ['INCENDIOCLIMATICORAIO']], ['Tornado'], ['Tromba de água'], ['Geada'], ['Queda de neve'], ['Granizo'], ['Chuva persistente'],
    ['Vingamento'], ['Javali', ['JAVALIECEREAIS', 'JAVALISECEREAIS']], ['Escaldão'], ['Escaldão pomóidas'], ['Raio'], ['Desavinho'], ['Incêndio'], ['Precipitação forte'], ['Ventos fortes'],
    ['Aluimento de terras'], ['Flamingo', ['FLAMINGOARROZ']], ['Extensão de prazo'], ['Incêndio não meteorológico', ['INCNAOMETEOROLOGICO']], ['Fendilhamento do fruto'],
    ['Geada no Algarve'], ['Geada na floração', ['GEADANAFLORAC']], ['Replante poda'], ['Seca (paramétrico)'], ['Desavinho paramétrico']];
  const RISK_ALIAS = new Map();
  RISKS.forEach(([nome, al]) => { const k = norm(nome); RISK_ALIAS.set(k, { chave: k, nome }); (al || []).forEach(a => RISK_ALIAS.set(a, { chave: k, nome })); });
  function canonRisk(raw) {
    const k = norm(raw); if (RISK_ALIAS.has(k)) return RISK_ALIAS.get(k);
    const nome = String(raw).trim().toLowerCase().replace(/^./, c => c.toUpperCase()); return { chave: k, nome };
  }

  /* =================== IMPORTAÇÃO (junta sem duplicar, carrega tudo o que tem parcela) =================== */
  const same = (a, b) => (typeof a === 'number' && typeof b === 'number') ? Math.abs(a - b) < 1e-9 : a === b;
  function capitalCompativel(bruto, calc) {          // o Excel por vezes perde a vírgula (4549,0884 → 45490884)
    if (bruto == null || calc == null) return true;
    if (Math.abs(bruto - calc) < 0.02) return true;
    for (let k = 1; k <= 8; k++) if (Math.abs(bruto / Math.pow(10, k) - calc) < 0.02) return true;
    return false;
  }

  function importRows(conn, rows, fileName, opts) {
    opts = opts || {};
    const rep = { ficheiro: fileName || '', linhas: 0, novos: 0, atualizados: 0, iguais: 0, ignoradas: 0, vazias: 0, totais: 0, arquivadas: 0, semAdesao: 0,
      avisos: [], mudancas: [], linhasIgnoradas: [], completadas: [], incompletas: [], grupos: [] };
    const last = { apolice: null, adesao: null, nome: null, nif: null };
    if (!rows || !rows.length) { rep.avisos.push('O ficheiro não tem linhas de dados.'); return rep; }
    const heads = Object.keys(rows[0]), H = {};
    heads.forEach(h => { const k = norm(h); if (!(k in H)) H[k] = h; });
    const col = (...keys) => { for (const k of keys) if (H[k]) return H[k]; return null; };
    const C = {
      apolice: col('APOLICE'), adesao: null,
      capital: col('CAPITAL'), inicio: col('INICIO'), tomador: col('TOMADOR'), nif: col('NIF'), parcela: col('PARCELA'), subparcela: col('SUBPARCELA'),
      comb: col('PARCELASUBPARCELA'), cultura: col('CULTURAOBJECTO'), ha: col('HAOBJECTO'), prod: col('PRODKGHAOBJECTO'), preco: col('PRECOOBJECTO'),
      capObj: col('CAPITALOBJECTO'), idade: col('IDADEANOS'), concelho: col('CODIGODOCONCELHO'), nifTomador: col('NIFTOMADOR'), nifap: col('NIFAP'),
      refProd: col('REFPRODUTIVIDADE'), refPreco: col('REFPRECO')
    };
    { const k = Object.keys(H).find(x => /^ADESAO/.test(x)); if (k) C.adesao = H[k]; }
    // referência (campanha): a indicada, ou o ano de início mais comum no ficheiro
    let ref = opts.referencia != null ? String(opts.referencia).trim() : '';
    if (!ref && C.inicio) {
      const cnt = {}; rows.forEach(r => { const iso = isoDate(r[C.inicio]), y = iso && iso.slice(0, 4); if (/^\d{4}$/.test(y || '')) cnt[y] = (cnt[y] || 0) + 1; });
      const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]; if (best) ref = best[0];
    }
    rep.referencia = ref;
    const falta = ['apolice', 'nif', 'tomador'].filter(k => !C[k]);
    if (!C.adesao) rep.avisos.push('O Excel não tem coluna de adesão: todas as linhas entram como "sem nº".');
    if (!C.parcela && !C.comb) falta.push('parcela');
    if (falta.length) { rep.avisos.push('Faltam colunas obrigatórias no Excel: ' + falta.join(', ') + '.'); return rep; }
    const riskCols = [];
    heads.forEach(h => { let m;
      if ((m = h.match(/^\s*AGR\s*[-–]\s*(.+)$/i))) riskCols.push({ h, tipo: 'agr', r: canonRisk(m[1]) });
      else if ((m = h.match(/^\s*FRANQUIA\s*:\s*(.+)$/i))) riskCols.push({ h, tipo: 'franquia', r: canonRisk(m[1]) });
      else if ((m = h.match(/^\s*PMI\s*:\s*(.+)$/i))) riskCols.push({ h, tipo: 'pmi', r: canonRisk(m[1]) }); });

    const one = (sql, p) => conn.all(sql, p || [])[0] || null;
    const cache = { risco: new Map(), perfil: new Map(), cultura: new Map() };
    const mudanca = (m) => { if (rep.mudancas.length < 300) rep.mudancas.push(m); };
    const sumAdesao = new Map(), partilhadas = new Map(), adVisto = new Map(), conflAdesao = new Set();

    function updateIfChanged(table, where, whereVals, old, neu, label) {
      const sets = [], vals = [], ch = [];
      for (const f of Object.keys(neu)) {
        const n = neu[f]; if (n == null || n === '') continue;
        if (!same(old[f], n)) { sets.push(f + '=?'); vals.push(n); ch.push(f + ': ' + (old[f] == null ? '(vazio)' : old[f]) + ' → ' + n); }
      }
      if (!sets.length) return false;
      conn.run('UPDATE ' + table + ' SET ' + sets.join(',') + ' WHERE ' + where, vals.concat(whereVals));
      mudanca(label + ' · ' + ch.join(' · ')); return true;
    }
    function getRisco(r) {
      if (cache.risco.has(r.chave)) return cache.risco.get(r.chave);
      let row = one('SELECT id FROM risco WHERE chave=?', [r.chave]);
      if (!row) { conn.run('INSERT INTO risco(chave,nome) VALUES(?,?)', [r.chave, r.nome]); row = { id: conn.lastId() }; }
      cache.risco.set(r.chave, row.id); return row.id;
    }
    function getPerfil(row) {
      const per = new Map();
      for (const rc of riskCols) {
        const v = row[rc.h]; if (v == null || String(v).trim() === '') continue;
        const e = per.get(rc.r.chave) || { r: rc.r, agr: null, franquia: null, pmi: null };
        if (rc.tipo === 'agr') { const n = parseNum(v); e.agr = n != null ? n : txt(v); }
        else if (rc.tipo === 'franquia') e.franquia = txt(v); else e.pmi = pmiPct(v);
        per.set(rc.r.chave, e);
      }
      if (!per.size) return null;
      const ents = [...per.values()].sort((a, b) => a.r.chave < b.r.chave ? -1 : 1);
      const chave = ents.map(e => e.r.chave + ':' + (e.agr ?? '') + '|' + (e.franquia ?? '') + '|' + (e.pmi ?? '')).join(';');
      if (cache.perfil.has(chave)) return cache.perfil.get(chave);
      let pf = one('SELECT id FROM perfil WHERE chave=?', [chave]);
      if (!pf) {
        conn.run('INSERT INTO perfil(chave) VALUES(?)', [chave]); pf = { id: conn.lastId() };
        ents.forEach(e => conn.run('INSERT INTO perfil_risco(perfil_id,risco_id,agr,franquia,pmi) VALUES(?,?,?,?,?)', [pf.id, getRisco(e.r), e.agr, e.franquia, e.pmi]));
      }
      cache.perfil.set(chave, pf.id); return pf.id;
    }
    function upTomador(nif, nome, nifap, label) {
      const t = one('SELECT * FROM tomador WHERE nif=?', [nif]);
      if (!t) { conn.run('INSERT INTO tomador(nif,nome,nifap) VALUES(?,?,?)', [nif, nome, nifap]); return false; }
      return updateIfChanged('tomador', 'nif=?', [nif], t, { nome, nifap }, label || ('Tomador ' + nif));
    }

    conn.exec('BEGIN');
    try {
      rows.forEach((row, idx) => {
        const linha = idx + 2;
        const adRaw = C.adesao ? txt(row[C.adesao]) : null;

        // linha de grupo (=GRUPO=): identifica o tomador da apólice (ex.: uma associação); não é uma subparcela
        if (adRaw && norm(adRaw) === 'GRUPO') {
          const gnif = idStr(C.nif ? row[C.nif] : null), gnome = txt(C.tomador ? row[C.tomador] : null);
          if (gnif && gnome) { upTomador(gnif, gnome, null, 'Tomador da apólice ' + gnif); rep.grupos.push('Linha ' + linha + ': ' + gnome + ' (NIF ' + gnif + ') registado como tomador da apólice.'); }
          else rep.vazias++;
          return;
        }

        // parcela e subparcela (a subparcela pode ter sufixo, ex.: 38.1 → polígono 38, identificação 38.1)
        let P = idStr(C.parcela ? row[C.parcela] : null), subTxt = null;
        if (C.comb && row[C.comb] != null && String(row[C.comb]).includes('/')) { const t = String(row[C.comb]).split('/'); P = P || (t[0] || '').trim(); subTxt = (t[1] || '').trim().replace(',', '.') || null; }
        if (!subTxt) subTxt = subStr(C.subparcela ? row[C.subparcela] : null);
        let apolice = txt(C.apolice ? row[C.apolice] : null), adesaoN = adRaw ? idStr(row[C.adesao]) : null, nif = idStr(C.nif ? row[C.nif] : null), nome = txt(C.tomador ? row[C.tomador] : null);
        const pOk = /^\d+$/.test(P || ''), sOk = /^\d+(\.\d+)?$/.test(subTxt || '');

        if (opts.preencherAcima && pOk && sOk) {
          const fx = [];
          if (!apolice && last.apolice) { apolice = last.apolice; fx.push('apólice'); }
          if (!adesaoN && last.adesao && apolice === last.apolice) { adesaoN = last.adesao; fx.push('adesão'); }
          if (!nome && last.nome) { nome = last.nome; fx.push('nome'); }
          if (!nif && last.nif && nome === last.nome) { nif = last.nif; fx.push('NIF'); }
          if (fx.length && rep.completadas.length < 200) rep.completadas.push('Linha ' + linha + ' (' + P + '/' + subTxt + '): completada com a linha de cima → ' + fx.join(', '));
        }
        if (apolice && apolice !== last.apolice) { last.apolice = apolice; last.adesao = null; }
        if (adesaoN) last.adesao = adesaoN;
        if (nome) { if (nome !== last.nome) last.nif = null; last.nome = nome; }
        if (nif) last.nif = nif;

        if (!pOk || !sOk) {   // sem parcela/subparcela não há o que guardar
          const falta1 = [];
          if (!pOk) falta1.push('parcela' + (P ? ' ("' + P + '")' : ''));
          if (!sOk) falta1.push('subparcela' + (subTxt ? ' ("' + subTxt + '")' : ''));
          if (!P && !subTxt && !apolice && !adesaoN && !nif && !nome) { rep.vazias++; return; }
          if (/^(TOTAL|TOTAIS|SUBTOTAL)/.test(norm(apolice || '')) || norm(nome || '') === 'TOTAL') { rep.totais++; return; }   // linha de totais do Excel
          rep.ignoradas++;
          if (rep.avisos.length < 30) rep.avisos.push('Linha ' + linha + ' ignorada: falta ' + falta1.join(', ') + '.');
          if (rep.linhasIgnoradas.length < 500) {
            const g = c => (c && row[c] != null && row[c] !== '') ? (row[c] instanceof Date ? isoDate(row[c]) : row[c]) : '';
            rep.linhasIgnoradas.push({ linha, falta: falta1.join(', '), valores: { 'Tomador': g(C.tomador), 'NIF': g(C.nif), 'Apólice': g(C.apolice), 'Adesão': g(C.adesao),
              'Parcela': P || '', 'Subparcela': subTxt || '', 'Cultura': g(C.cultura), 'Ha': g(C.ha), 'Capital (objeto)': g(C.capObj) } });
          }
          return;
        }

        // tem parcela: importa SEMPRE, mesmo que falte apólice, adesão, NIF ou nome (campos em falta ficam assinalados)
        const emFalta = [];
        if (!apolice) { apolice = 'SEM APÓLICE'; emFalta.push('apólice'); }
        let nifKey = nif;
        if (!nifKey) { nifKey = nome ? 'SEM-NIF:' + norm(nome).slice(0, 24) : 'SEM-TOMADOR'; emFalta.push('NIF'); }
        if (!nome) { nome = nif ? 'Sem nome (NIF ' + nif + ')' : 'Sem tomador'; emFalta.push('nome'); }
        let semNum = false;
        if (!adesaoN) { adesaoN = 'sem nº ' + nifKey; semNum = true; rep.semAdesao++; }
        if ((emFalta.length || semNum) && rep.incompletas.length < 200) rep.incompletas.push('Linha ' + linha + ' (' + P + '/' + subTxt + '): importada sem ' + (semNum ? 'nº de adesão' + (emFalta.length ? ', ' : '') : '') + emFalta.join(', ') + '.');
        rep.linhas++;
        const nosa = parseInt(subTxt, 10), subRef = subTxt === String(nosa) ? '' : subTxt;
        let alterado = false;

        // tomador
        if (upTomador(nifKey, nome, idStr(C.nifap ? row[C.nifap] : null))) alterado = true;

        // adesão (identificada por apólice + nº; se o mesmo nº já pertence a outro tomador, fica uma adesão separada)
        const aNeu = { tomador_nif: nifKey, inicio: isoDate(C.inicio ? row[C.inicio] : null), nif_tomador_apolice: idStr(C.nifTomador ? row[C.nifTomador] : null),
          ref_produtividade: txt(C.refProd ? row[C.refProd] : null), ref_preco: txt(C.refPreco ? row[C.refPreco] : null) };
        let adLabel = adesaoN, a = one('SELECT * FROM adesao WHERE apolice=? AND adesao_n=? AND referencia=?', [apolice, adesaoN, ref]), adesaoId;
        if (a && a.tomador_nif !== nifKey) {
          const k2 = apolice + '/' + adesaoN;
          if (!partilhadas.has(k2)) partilhadas.set(k2, new Set([a.tomador_nif]));
          partilhadas.get(k2).add(nifKey);
          adLabel = adesaoN + ' · ' + nifKey;
          a = one('SELECT * FROM adesao WHERE apolice=? AND adesao_n=? AND referencia=?', [apolice, adLabel, ref]);
        }
        if (!a) { conn.run('INSERT INTO adesao(apolice,adesao_n,referencia,tomador_nif,inicio,nif_tomador_apolice,ref_produtividade,ref_preco) VALUES(?,?,?,?,?,?,?,?)',
          [apolice, adLabel, ref, nifKey, aNeu.inicio, aNeu.nif_tomador_apolice, aNeu.ref_produtividade, aNeu.ref_preco]); adesaoId = conn.lastId(); adVisto.set(adesaoId, aNeu); }
        else {
          adesaoId = a.id;
          if (adVisto.has(adesaoId)) {      // já vista nesta importação: a 1.ª linha manda; avisa se as outras discordam
            const prev = adVisto.get(adesaoId);
            ['inicio', 'nif_tomador_apolice'].forEach(f => { const kk = adesaoId + f;
              if (aNeu[f] && prev[f] && aNeu[f] !== prev[f] && !conflAdesao.has(kk)) { conflAdesao.add(kk);
                rep.avisos.push('Adesão ' + apolice + '/' + adLabel + ': "' + (f === 'inicio' ? 'Início' : 'NIF tomador') + '" difere entre linhas (' + prev[f] + ' / ' + aNeu[f] + '). Fica o da primeira linha.'); } });
          } else { adVisto.set(adesaoId, aNeu); if (updateIfChanged('adesao', 'id=?', [a.id], a, aNeu, 'Adesão ' + apolice + '/' + adLabel)) alterado = true; }
        }

        // parcela
        let cod = null, nomeConc = null;
        if (C.concelho && row[C.concelho] != null && row[C.concelho] !== '') { const t2 = String(row[C.concelho]).split('|'); cod = txt(t2[0]); nomeConc = txt(t2[1]); if (t2.length === 1) { nomeConc = cod; cod = null; } }
        let p = one('SELECT * FROM parcela WHERE parcela=?', [P]);
        if (!p) conn.run('INSERT INTO parcela(parcela,concelho_cod,concelho) VALUES(?,?,?)', [P, cod, nomeConc]);
        else if (updateIfChanged('parcela', 'parcela=?', [P], p, { concelho_cod: cod, concelho: nomeConc }, 'Parcela ' + P)) alterado = true;

        // subparcela (um polígono por parcela + nº inteiro)
        let s = one('SELECT id FROM subparcela WHERE parcela=? AND nosa=?', [P, nosa]);
        if (!s) { conn.run('INSERT INTO subparcela(parcela,nosa) VALUES(?,?)', [P, nosa]); s = { id: conn.lastId() }; }

        // cultura
        let culturaId = null; const cd = txt(C.cultura ? row[C.cultura] : null);
        if (cd) { culturaId = cache.cultura.get(cd); if (!culturaId) { let c = one('SELECT id FROM cultura WHERE descricao=?', [cd]);
          if (!c) { conn.run('INSERT INTO cultura(descricao) VALUES(?)', [cd]); c = { id: conn.lastId() }; } culturaId = c.id; cache.cultura.set(cd, culturaId); } }

        // item
        const ha = parseNum(C.ha ? row[C.ha] : null), prod = parseNum(C.prod ? row[C.prod] : null), preco = parseNum(C.preco ? row[C.preco] : null);
        const iNeu = { cultura_id: culturaId, ha, prod_kg_ha: prod, preco_eur_kg: preco, idade: txt(C.idade ? row[C.idade] : null), perfil_id: getPerfil(row) };
        const calc = (ha != null && prod != null && preco != null) ? ha * prod * preco : null;
        if (C.capObj && !capitalCompativel(parseNum(row[C.capObj]), calc)) { if (rep.avisos.length < 30) rep.avisos.push('Linha ' + linha + ' (' + P + '/' + subTxt + '): o capital do Excel difere de ha × produtividade × preço.'); }
        const key = apolice + '/' + adLabel; const sa = sumAdesao.get(key) || { calc: 0, decl: null, n: 0 };
        sa.calc += calc || 0; sa.n++; if (C.capital) { const d = parseNum(row[C.capital]); if (d != null) sa.decl = d; } sumAdesao.set(key, sa);
        const it = one('SELECT * FROM item WHERE adesao_id=? AND subparcela_id=? AND sub_ref=?', [adesaoId, s.id, subRef]);
        if (!it) { conn.run('INSERT INTO item(adesao_id,subparcela_id,sub_ref,cultura_id,ha,prod_kg_ha,preco_eur_kg,idade,perfil_id) VALUES(?,?,?,?,?,?,?,?,?)',
          [adesaoId, s.id, subRef, iNeu.cultura_id, ha, prod, preco, iNeu.idade, iNeu.perfil_id]); rep.novos++; }
        else if (it.oculto_em) { rep.arquivadas++; }       // está no arquivo-morto: fica como está
        else { const ch = updateIfChanged('item', 'id=?', [it.id], it, iNeu, 'Subparcela ' + P + '/' + subTxt + ' (adesão ' + apolice + '/' + adLabel + ')');
          if (ch || alterado) rep.atualizados++; else rep.iguais++; }
      });
      partilhadas.forEach((s, k) => rep.avisos.push('Adesão ' + k + ': o mesmo número é usado por ' + s.size + ' tomadores diferentes (NIF ' + [...s].join(', ') + '). Ficam como adesões separadas.'));
      sumAdesao.forEach((v, k) => { if (v.decl != null && Math.abs(v.decl - v.calc) > 0.05)
        rep.avisos.push('Adesão ' + k + ': o capital do Excel (' + v.decl.toFixed(2) + ' €) difere da soma das subparcelas (' + v.calc.toFixed(2) + ' €).'); });
      conn.run('INSERT INTO importacao(ficheiro,em,linhas,novos,atualizados,iguais,avisos) VALUES(?,?,?,?,?,?,?)',
        [rep.ficheiro, new Date().toISOString().slice(0, 19).replace('T', ' '), rep.linhas, rep.novos, rep.atualizados, rep.iguais, rep.avisos.length]);
      conn.exec('COMMIT');
    } catch (e) { try { conn.exec('ROLLBACK'); } catch (e2) {} throw e; }
    return rep;
  }

  /* =================== CONSULTAS (só o que está visível; o arquivo-morto não aparece) =================== */
  const items = conn => conn.all('SELECT * FROM v_item ORDER BY tomador, parcela, nosa, sub_ref');
  function counts(conn) {
    return conn.all(`SELECT COUNT(DISTINCT nif) AS tomadores, COUNT(DISTINCT apolice || '|' || adesao_n) AS adesoes, COUNT(DISTINCT parcela) AS parcelas,
      COUNT(DISTINCT subparcela_id) AS subparcelas, COUNT(*) AS itens,
      COUNT(DISTINCT CASE WHEN ifap_estado IN ('subparcela','parcela_inteira') THEN subparcela_id END) AS com_poligono FROM v_item`)[0];
  }
  function aggregate(list, keyFn, labelFn) {
    const m = new Map();
    list.forEach(r => { const k = keyFn(r); const a = m.get(k) || { key: k, label: labelFn ? labelFn(r) : k, n: 0, ha: 0, prod_kg: 0, capital: 0 };
      a.n++; a.ha += r.ha || 0; a.prod_kg += r.producao_kg || 0; a.capital += r.capital_eur || 0; m.set(k, a); });
    return [...m.values()].map(a => Object.assign(a, { prod_kg_ha: a.ha ? a.prod_kg / a.ha : null, preco_medio: a.prod_kg ? a.capital / a.prod_kg : null }));
  }
  const totals = list => aggregate(list, () => 'total')[0] || { n: 0, ha: 0, prod_kg: 0, capital: 0, prod_kg_ha: null, preco_medio: null };

  /* =================== ARQUIVO-MORTO, ELIMINAÇÃO E LIMPEZA =================== */
  const chunks = (ids, n) => { const out = []; for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n)); return out; };
  function archive(conn, ids, quando) {
    const ts = quando || new Date().toISOString().slice(0, 19).replace('T', ' ');
    chunks(ids, 400).forEach(c => conn.run('UPDATE item SET oculto_em=? WHERE oculto_em IS NULL AND id IN (' + c.map(() => '?').join(',') + ')', [ts].concat(c)));
    return ids.length;
  }
  function restore(conn, ids) {
    chunks(ids, 400).forEach(c => conn.run('UPDATE item SET oculto_em=NULL WHERE id IN (' + c.map(() => '?').join(',') + ')', c));
    return ids.length;
  }
  /* o que fica sem uso (adesões, subparcelas com polígono, tomadores, parcelas, culturas, perfis) também desaparece */
  function cleanOrphans(conn) {
    conn.exec(`DELETE FROM avaliacao WHERE item_id NOT IN (SELECT id FROM item);
DELETE FROM adesao WHERE id NOT IN (SELECT adesao_id FROM item);
DELETE FROM subparcela WHERE id NOT IN (SELECT subparcela_id FROM item);
DELETE FROM avaliacao WHERE sinistro_id IN (SELECT id FROM sinistro WHERE tomador_nif NOT IN (SELECT tomador_nif FROM adesao)
  AND tomador_nif NOT IN (SELECT nif_tomador_apolice FROM adesao WHERE nif_tomador_apolice IS NOT NULL));
DELETE FROM sinistro WHERE tomador_nif NOT IN (SELECT tomador_nif FROM adesao)
  AND tomador_nif NOT IN (SELECT nif_tomador_apolice FROM adesao WHERE nif_tomador_apolice IS NOT NULL);
DELETE FROM tomador WHERE nif NOT IN (SELECT tomador_nif FROM adesao)
  AND nif NOT IN (SELECT nif_tomador_apolice FROM adesao WHERE nif_tomador_apolice IS NOT NULL);
DELETE FROM parcela WHERE parcela NOT IN (SELECT parcela FROM subparcela);
DELETE FROM cultura WHERE id NOT IN (SELECT cultura_id FROM item WHERE cultura_id IS NOT NULL);
DELETE FROM perfil_risco WHERE perfil_id NOT IN (SELECT perfil_id FROM item WHERE perfil_id IS NOT NULL);
DELETE FROM perfil WHERE id NOT IN (SELECT perfil_id FROM item WHERE perfil_id IS NOT NULL);`);
  }
  function deleteItems(conn, ids) {
    conn.exec('BEGIN');
    try {
      chunks(ids, 400).forEach(c => {
        const q = c.map(() => '?').join(',');
        conn.run('DELETE FROM avaliacao WHERE item_id IN (' + q + ')', c);
        conn.run('DELETE FROM item WHERE id IN (' + q + ')', c);
      });
      cleanOrphans(conn); conn.exec('COMMIT');
    } catch (e) { try { conn.exec('ROLLBACK'); } catch (e2) {} throw e; }
    return ids.length;
  }
  const archivedItems = conn => conn.all('SELECT * FROM v_item_arq ORDER BY tomador, parcela, nosa, sub_ref');

  /* =================== SINISTROS: causas, avaliações (% apuradas) e cadeia de prejuízos =================== */
  const causas = conn => conn.all('SELECT * FROM causa ORDER BY id');
  const riscosLista = conn => conn.all('SELECT chave, nome FROM risco ORDER BY nome');
  function addCausa(conn, nome, riscoChave) {
    nome = String(nome || '').trim(); if (!nome) throw new Error('Escreva o nome da causa.');
    const ex = conn.all('SELECT id FROM causa WHERE lower(nome)=lower(?)', [nome])[0]; if (ex) return { id: ex.id, nova: false };
    const id = conn.all('SELECT COALESCE(MAX(id),6)+1 AS n FROM causa')[0].n;
    conn.run('INSERT INTO causa(id,nome,risco_chave) VALUES(?,?,?)', [id, nome, riscoChave || null]); return { id, nova: true };
  }
  function ensureSinistro(conn, nif, referencia, num) {
    const s = conn.all('SELECT id FROM sinistro WHERE tomador_nif=? AND referencia=? AND num=?', [nif, referencia || '', num])[0];
    if (s) return { id: s.id, novo: false };
    conn.run('INSERT INTO sinistro(tomador_nif,referencia,num) VALUES(?,?,?)', [nif, referencia || '', num]); return { id: conn.lastId(), novo: true };
  }
  function novoSinistro(conn, nif, referencia, causaId, data) {
    const n = conn.all('SELECT COALESCE(MAX(num),0)+1 AS n FROM sinistro WHERE tomador_nif=? AND referencia=?', [nif, referencia || ''])[0].n;
    conn.run('INSERT INTO sinistro(tomador_nif,referencia,num,causa_id,data) VALUES(?,?,?,?,?)', [nif, referencia || '', n, causaId || null, data || null]); return conn.lastId();
  }
  function setSinistro(conn, id, campos) {
    const ks = Object.keys(campos).filter(k => ['causa_id', 'data', 'nota'].includes(k)); if (!ks.length) return;
    conn.run('UPDATE sinistro SET ' + ks.map(k => k + '=?').join(',') + ' WHERE id=?', ks.map(k => campos[k] === '' ? null : campos[k]).concat([id]));
  }
  function setAvaliacao(conn, sinistroId, itemId, pct) {
    const p = parseNum(pct);
    if (p == null || p <= 0) { conn.run('DELETE FROM avaliacao WHERE sinistro_id=? AND item_id=?', [sinistroId, itemId]); return; }
    if (p > 100) throw new Error('A percentagem não pode passar de 100.');
    conn.run('INSERT OR REPLACE INTO avaliacao(sinistro_id,item_id,pct) VALUES(?,?,?)', [sinistroId, itemId, p]);
  }
  function setCausaPorNumero(conn, num, causaId, referencia) {
    const w = 'num=?' + (referencia ? ' AND referencia=?' : ''), a = [Number(num)].concat(referencia ? [referencia] : []);
    const n = conn.all('SELECT COUNT(*) AS n FROM sinistro WHERE ' + w, a)[0].n;
    conn.run('UPDATE sinistro SET causa_id=? WHERE ' + w, [causaId || null].concat(a)); return n;
  }
  function deleteSinistro(conn, id) { conn.run('DELETE FROM avaliacao WHERE sinistro_id=?', [id]); conn.run('DELETE FROM sinistro WHERE id=?', [id]); }

  /* Cadeia de prejuízos por subparcela: cada sinistro incide sobre o REMANESCENTE do anterior.
     Ex.: 100 kg, 20% → perde 20, ficam 80; 20% de 80 → perde 16, ficam 64. O prejuízo global é o acumulado.
     Tem direito a indemnização se o prejuízo acumulado for SUPERIOR ao PMI da causa do sinistro (PMI da tabela, por risco).
     Não se calcula o valor da indemnização (só kg segurados, perdidos e remanescentes). */
  function calcSinistros(conn) {
    const itens = items(conn), idx = new Map(itens.map(r => [r.id, r]));
    const cs = new Map(conn.all('SELECT * FROM causa').map(c => [c.id, c]));
    const sins = conn.all('SELECT * FROM sinistro'), sinById = new Map(sins.map(s => [s.id, s]));
    const pmi = new Map(); conn.all('SELECT pr.perfil_id AS p, r.chave AS k, pr.pmi AS pmi FROM perfil_risco pr JOIN risco r ON r.id = pr.risco_id').forEach(x => pmi.set(x.p + '|' + x.k, x.pmi));
    // sem causa definida: usa o PMI do item se for o mesmo para todas as causas (caso comum); se diferir, fica "por definir"
    const chavesCausa = new Set(conn.all('SELECT DISTINCT risco_chave AS k FROM causa WHERE risco_chave IS NOT NULL').map(x => x.k)), conj = new Map(), pmiGeral = new Map();
    pmi.forEach((v, key) => { const i = key.indexOf('|'), p = key.slice(0, i), k = key.slice(i + 1); if (!chavesCausa.has(k) || v == null) return; if (!conj.has(p)) conj.set(p, new Set()); conj.get(p).add(v); });
    conj.forEach((s, p) => pmiGeral.set(Number(p), s.size === 1 ? [...s][0] : null));
    const porItem = new Map();
    conn.all('SELECT sinistro_id, item_id, pct FROM avaliacao').forEach(a => { if (!idx.has(a.item_id) || !sinById.has(a.sinistro_id) || !(a.pct > 0)) return; if (!porItem.has(a.item_id)) porItem.set(a.item_id, []); porItem.get(a.item_id).push(a); });
    const ordem = (a, b) => { const sa = sinById.get(a.sinistro_id), sb = sinById.get(b.sinistro_id); return sa.referencia === sb.referencia ? sa.num - sb.num : (sa.referencia < sb.referencia ? -1 : 1); };
    const out = [];
    idx.forEach((it, id) => {
      const lista = (porItem.get(id) || []).sort(ordem), seg = (it.ha || 0) * (it.prod_kg_ha || 0);
      let rem = seg, direito = false, incompleto = false; const passos = [];
      lista.forEach(a => {
        const s = sinById.get(a.sinistro_id), c = s.causa_id ? cs.get(s.causa_id) : null, antes = rem, perda = antes * a.pct / 100;
        rem = antes - perda; const cum = seg > 0 ? (seg - rem) / seg * 100 : 0;
        const origem = c ? 'causa' : 'geral', p = (c && c.risco_chave && it.perfil_id != null) ? pmi.get(it.perfil_id + '|' + c.risco_chave) : (!c && it.perfil_id != null ? pmiGeral.get(it.perfil_id) : null), pm = p == null ? null : p;
        const ult = pm != null && cum > pm + 1e-9; if (ult) direito = true; else if (pm == null) incompleto = true;
        passos.push({ sinistro_id: s.id, num: s.num, referencia: s.referencia, causa_id: s.causa_id, causa: c ? c.nome : null, data: s.data, pct: a.pct, antes_kg: antes, perda_kg: perda, rem_kg: rem, cum_pct: cum, pmi: pm, pmi_origem: pm == null ? null : origem, ultrapassa: pm == null ? null : ult });
      });
      const estado = !passos.length ? 'sem prejuizo' : direito ? 'sim' : incompleto ? 'incompleto' : 'nao';
      const ultimo = passos[passos.length - 1];
      out.push(Object.assign({}, it, { seg_kg: seg, perda_kg: seg - rem, rem_kg: rem, pct_global: seg > 0 ? (seg - rem) / seg * 100 : 0, passos, estado, pmi_final: ultimo ? ultimo.pmi : null }));
    });
    return out;
  }
  function resumoSinistros(res) {
    const m = new Map();
    res.forEach(r => { if (!r.passos.length) return;
      const a = m.get(r.nif) || { nif: r.nif, tomador: r.tomador, n_itens: 0, seg_kg: 0, perda_kg: 0, rem_kg: 0, sins: new Set(), direito: 0, incompleto: 0 };
      a.n_itens++; a.seg_kg += r.seg_kg; a.perda_kg += r.perda_kg; a.rem_kg += r.rem_kg; r.passos.forEach(p => a.sins.add(p.referencia + '#' + p.num));
      if (r.estado === 'sim') a.direito++; if (r.estado === 'incompleto') a.incompleto++; m.set(r.nif, a); });
    return [...m.values()].map(a => Object.assign(a, { n_sinistros: a.sins.size, pct_global: a.seg_kg ? a.perda_kg / a.seg_kg * 100 : 0 }));
  }

  /* importa só as colunas de percentagem (ex.: "% 1ª Avaliação/Sinistro") de uma tabela igual à do parcelário.
     As subparcelas têm de existir já no parcelário. As contas (perdas, remanescentes, cadeia) calculam-se, não se carregam. */
  function importSinistros(conn, rows, fileName, opts) {
    opts = opts || {};
    const rep = { ficheiro: fileName || '', colunas: [], linhas: 0, semParcela: 0, semPrejuizo: 0, semItem: [], ambiguas: 0, sinistrosNovos: 0, novas: 0, atualizadas: 0, iguais: 0, avisos: [] };
    if (!rows || !rows.length) { rep.avisos.push('O ficheiro não tem linhas.'); return rep; }
    const heads = Object.keys(rows[0]), H = {}; heads.forEach(h => { const k = norm(h); if (!(k in H)) H[k] = h; });
    const col = (...ks) => { for (const k of ks) if (H[k]) return H[k]; return null; };
    const C = { apolice: col('APOLICE'), tomador: col('TOMADOR'), nif: col('NIF'), parcela: col('PARCELA'), subparcela: col('SUBPARCELA'), comb: col('PARCELASUBPARCELA') };
    if (!C.parcela && !C.comb) { rep.avisos.push('Faltam as colunas da parcela (PARCELA/SUBPARCELA).'); return rep; }
    const pcols = []; heads.forEach(h => { const m = String(h).match(/^\s*%\s*(\d+)\s*[ªº°]?\s*(aval|sinistro)/i); if (m) pcols.push({ h, k: Number(m[1]), f: 1 }); });
    if (!pcols.length) { rep.avisos.push('Não encontrei colunas de percentagem (por exemplo "% 1ª Avaliação/Sinistro").'); return rep; }
    pcols.sort((a, b) => a.k - b.k);
    pcols.forEach(pc => { let mx = 0; rows.forEach(r => { const v = parseNum(r[pc.h]); if (v != null && v > mx) mx = v; }); pc.f = (mx > 0 && mx <= 1) ? 100 : 1; });
    rep.colunas = pcols.map(p => p.k);
    const refFiltro = opts.referencia != null ? String(opts.referencia).trim() : '';
    conn.exec('BEGIN');
    try {
      rows.forEach((row, idx) => {
        const linha = idx + 2;
        let P = idStr(C.parcela ? row[C.parcela] : null), subTxt = null;
        if (C.comb && row[C.comb] != null && String(row[C.comb]).includes('/')) { const t = String(row[C.comb]).split('/'); P = P || (t[0] || '').trim(); subTxt = (t[1] || '').trim().replace(',', '.') || null; }
        if (!subTxt) subTxt = subStr(C.subparcela ? row[C.subparcela] : null);
        if (!/^\d+$/.test(P || '') || !/^\d+(\.\d+)?$/.test(subTxt || '')) { rep.semParcela++; return; }
        const vals = pcols.map(pc => { const v = parseNum(row[pc.h]); return { k: pc.k, pct: v == null ? 0 : Math.round(v * pc.f * 1e6) / 1e6 }; }).filter(x => x.pct > 0);
        if (!vals.length) { rep.semPrejuizo++; return; }
        rep.linhas++;
        const nif = idStr(C.nif ? row[C.nif] : null), nome = txt(C.tomador ? row[C.tomador] : null), apolice = txt(C.apolice ? row[C.apolice] : null);
        const nifKey = nif ? nif : (nome ? 'SEM-NIF:' + norm(nome).slice(0, 24) : 'SEM-TOMADOR');
        const nosa = parseInt(subTxt, 10), subRef = subTxt === String(nosa) ? '' : subTxt;
        let cand = conn.all(`SELECT i.id AS id, a.apolice AS apolice, a.referencia AS referencia FROM item i JOIN adesao a ON a.id=i.adesao_id JOIN subparcela s ON s.id=i.subparcela_id
          WHERE s.parcela=? AND s.nosa=? AND i.sub_ref=? AND a.tomador_nif=? AND i.oculto_em IS NULL`, [P, nosa, subRef, nifKey]);
        if (refFiltro) cand = cand.filter(c => c.referencia === refFiltro);
        if (!cand.length) { rep.semItemTotal = (rep.semItemTotal || 0) + 1; if (rep.semItem.length < 100) rep.semItem.push('Linha ' + linha + ' (' + P + '/' + subTxt + '): não existe no parcelário'); return; }
        if (cand.length > 1) { rep.ambiguas++; const pref = apolice ? cand.filter(c => c.apolice === apolice) : []; if (pref.length) cand = pref; }
        const item = cand[0];
        vals.forEach(v => {
          const s = ensureSinistro(conn, nifKey, item.referencia, v.k); if (s.novo) rep.sinistrosNovos++;
          const ex = conn.all('SELECT pct FROM avaliacao WHERE sinistro_id=? AND item_id=?', [s.id, item.id])[0];
          if (!ex) { conn.run('INSERT INTO avaliacao(sinistro_id,item_id,pct) VALUES(?,?,?)', [s.id, item.id, v.pct]); rep.novas++; }
          else if (Math.abs(ex.pct - v.pct) > 1e-9) { conn.run('UPDATE avaliacao SET pct=? WHERE sinistro_id=? AND item_id=?', [v.pct, s.id, item.id]); rep.atualizadas++; }
          else rep.iguais++;
        });
      });
      conn.exec('COMMIT');
    } catch (e) { try { conn.exec('ROLLBACK'); } catch (e2) {} throw e; }
    rep.semItemTotal = rep.semItemTotal || 0;
    return rep;
  }

  /* =================== DADOS DO iSIP/IFAP (guardados uma vez por subparcela) =================== */
  function roundCoords(c, d) { d = d == null ? 6 : d; return typeof c[0] === 'number' ? c.map(x => +x.toFixed(d)) : c.map(x => roundCoords(x, d)); }
  function fromLookup(r) {
    const gj = r.ok || r.parcela; if (!gj || !gj.features || !gj.features.length) return { estado: 'nao_encontrada' };
    const polys = [];
    gj.features.forEach(f => { const g = f.geometry; if (!g) return; if (g.type === 'Polygon') polys.push(g.coordinates); else if (g.type === 'MultiPolygon') g.coordinates.forEach(x => polys.push(x)); });
    const geom = polys.length === 1 ? { type: 'Polygon', coordinates: roundCoords(polys[0]) } : { type: 'MultiPolygon', coordinates: roundCoords(polys) };
    const pr = gj.features[0].properties || {}; const area = gj.features.reduce((s, f) => s + (Number(f.properties && f.properties.AREA) || 0), 0);
    return { estado: r.ok ? 'subparcela' : 'parcela_inteira', classe: txt(pr.CLASSE), grau_cob: txt(pr.GRAU_COB), abandono: txt(pr.ABANDONO),
      data_revisao: txt(pr.DATA_REVISAO), area_m2: area || null, geom: JSON.stringify(geom) };
  }
  function saveIfap(conn, subparcelaId, rec) {
    conn.run('UPDATE subparcela SET ifap_estado=?, ifap_em=?, ifap_classe=?, ifap_grau_cob=?, ifap_abandono=?, ifap_data_revisao=?, ifap_area_m2=?, geom=? WHERE id=?',
      [rec.estado, new Date().toISOString().slice(0, 10), rec.classe ?? null, rec.grau_cob ?? null, rec.abandono ?? null, rec.data_revisao ?? null, rec.area_m2 ?? null, rec.geom ?? null, subparcelaId]);
  }
  const geomOf = (conn, subId) => { const r = conn.all('SELECT geom, ifap_classe, ifap_grau_cob, ifap_abandono, ifap_data_revisao, ifap_area_m2, ifap_estado FROM subparcela WHERE id=?', [subId])[0]; return r && r.geom ? Object.assign({}, r, { geometry: JSON.parse(r.geom) }) : null; };

  /* =================== REGISTO DAS ALTERAÇÕES (para publicar na nuvem só o que mudou) =================== */
  const TRACK = [
    { t: 'tomador', k: 'nif', n: 'NEW.nif', o: 'OLD.nif' }, { t: 'parcela', k: 'parcela', n: 'NEW.parcela', o: 'OLD.parcela' }, { t: 'cultura', k: 'id', n: 'NEW.id', o: 'OLD.id' },
    { t: 'risco', k: 'id', n: 'NEW.id', o: 'OLD.id' }, { t: 'perfil', k: 'id', n: 'NEW.id', o: 'OLD.id' },
    { t: 'perfil_risco', k: "perfil_id || '|' || risco_id", n: "NEW.perfil_id || '|' || NEW.risco_id", o: "OLD.perfil_id || '|' || OLD.risco_id" },
    { t: 'causa', k: 'id', n: 'NEW.id', o: 'OLD.id' }, { t: 'sinistro', k: 'id', n: 'NEW.id', o: 'OLD.id' },
    { t: 'avaliacao', k: "sinistro_id || '|' || item_id", n: "NEW.sinistro_id || '|' || NEW.item_id", o: "OLD.sinistro_id || '|' || OLD.item_id" },
    { t: 'adesao', k: 'id', n: 'NEW.id', o: 'OLD.id' }, { t: 'subparcela', k: 'id', n: 'NEW.id', o: 'OLD.id' }, { t: 'item', k: 'id', n: 'NEW.id', o: 'OLD.id' }, { t: 'importacao', k: 'id', n: 'NEW.id', o: 'OLD.id' }];
  function enableTracking(conn) {
    conn.exec('CREATE TABLE IF NOT EXISTS _alt(t TEXT NOT NULL, k TEXT NOT NULL, PRIMARY KEY(t, k)); CREATE TABLE IF NOT EXISTS _del(t TEXT NOT NULL, k TEXT NOT NULL, PRIMARY KEY(t, k));');
    TRACK.forEach(x => {
      ['INSERT', 'UPDATE'].forEach(ev => conn.exec('CREATE TRIGGER IF NOT EXISTS _alt_' + ev.charAt(0).toLowerCase() + '_' + x.t + ' AFTER ' + ev + ' ON ' + x.t +
        " BEGIN INSERT OR IGNORE INTO _alt(t, k) VALUES('" + x.t + "', CAST(" + x.n + ' AS TEXT)); END;'));
      conn.exec('CREATE TRIGGER IF NOT EXISTS _alt_d_' + x.t + ' AFTER DELETE ON ' + x.t +
        " BEGIN INSERT OR IGNORE INTO _del(t, k) VALUES('" + x.t + "', CAST(" + x.o + ' AS TEXT)); END;');
    });
  }
  function pendingCount(conn) {
    let n = 0; ['_alt', '_del'].forEach(t => { try { n += conn.all('SELECT COUNT(*) AS n FROM ' + t)[0].n; } catch (e) {} }); return n;
  }
  function clearTouched(conn) { ['_alt', '_del'].forEach(t => { try { conn.exec('DELETE FROM ' + t); } catch (e) {} }); }

  const API = { setCausaPorNumero, causas, riscosLista, addCausa, ensureSinistro, novoSinistro, setSinistro, setAvaliacao, deleteSinistro, calcSinistros, resumoSinistros, importSinistros, TRACK, enableTracking, pendingCount, clearTouched, SCHEMA, ensureSchema, migrate, clearAll, importRows, items, counts, aggregate, totals,
    archive, restore, deleteItems, cleanOrphans, archivedItems, fromLookup, saveIfap, geomOf, parseNum, pmiPct, isoDate, norm, canonRisk };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.DB = API;
})(typeof window !== 'undefined' ? window : globalThis);
