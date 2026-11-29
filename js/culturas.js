/* AGROPERIT Parcelário – harmoniza as culturas: "SVC: DOURO | …" é Vinha, "MAÇÃ - TAXAS VARIÁVEIS" é Maçãs, etc.
   A descrição original fica guardada; o grupo é o que se vê e filtra, e o detalhe aparece ao passar o rato.
   Para acrescentar um grupo novo, junte uma linha a REGRAS. */
(function (root) {
  'use strict';
  const minus = s => String(s || '').trim().toLowerCase();
  const cap = s => minus(s).replace(/(^|[\s|:(+\-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/-(Os|Do|Da|De)-/g, (m, a) => '-' + a.toLowerCase() + '-');
  const REGRAS = [
    { re: /^\s*SVC\b/i, grupo: 'Vinha', detalhe: d => {
      const m = d.match(/^\s*SVC\s*:?\s*([^|]*)\|?\s*(.*)$/i), reg = m ? cap(m[1]) : '', cob = m ? cap(m[2]) : '';
      return 'Vinha (SVC)' + (reg ? ' · Região: ' + reg : '') + (cob ? ' · Coberturas: ' + cob : ''); } },
    { re: /^\s*OLIVAL/i, grupo: 'Olival', detalhe: d => {
      const m = d.match(/\(([^)]*)\)/); return 'Olival para azeitona de azeite' + (m ? ' · ' + minus(m[1]) : ''); } },
    { re: /^\s*MA[ÇC][ÃA]/i, grupo: 'Maçãs', detalhe: d => 'Maçã' + (/TAXAS\s+VARI/i.test(d) ? ' · taxas variáveis' : '') },
    { re: /^\s*MIRTILO/i, grupo: 'Mirtilos', detalhe: d => 'Mirtilo' + (/TAXAS\s+VARI/i.test(d) ? ' · taxas variáveis' : '') },
    { re: /^\s*PERA\b/i, grupo: 'Peras', detalhe: () => 'Pera' },
    { re: /^\s*CEREJ/i, grupo: 'Cerejas', detalhe: () => 'Cereja' }
  ];
  function regra(d) { for (const r of REGRAS) if (r.re.test(d || '')) return r; return null; }
  const grupo = d => { if (d == null || d === '') return '(sem cultura)'; const r = regra(d); return r ? r.grupo : cap(String(d).split('|')[0]); };
  const detalhe = d => { if (d == null || d === '') return ''; const r = regra(d); return (r ? r.detalhe(d) : cap(d)) + '\n(original: ' + d + ')'; };
  /* texto do "balão" de um grupo: as variantes e quantas linhas tem cada uma. lista = linhas com .cultura */
  function balao(lista, g) {
    const m = new Map(); lista.forEach(r => { if (grupo(r.cultura) === g) m.set(r.cultura, (m.get(r.cultura) || 0) + 1); });
    const v = [...m.entries()].sort((a, b) => b[1] - a[1]);
    return v.length <= 1 ? (v.length ? detalhe(v[0][0]).split('\n')[0] : '') : g + ' junta ' + v.length + ' tipos:\n' + v.map(([d, n]) => '• ' + detalhe(d).split('\n')[0] + ' (' + n + ')').join('\n');
  }
  root.CULT = { grupo, detalhe, balao, REGRAS };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CULT;
})(typeof window !== 'undefined' ? window : globalThis);
