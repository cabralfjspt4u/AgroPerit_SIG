/* AGROPERIT Parcelário – acesso condicionado a TODAS as páginas (login só por convite).
   Sem Supabase configurado (js/config.js vazio) não há login: o site funciona só no computador, como antes. */
(function (root) {
  'use strict';
  const MARKUP = `<div id="login" hidden>
  <div class="card">
    <img class="logo logo-light" src="assets/logo.png" alt="AGROPERIT">
    <img class="logo logo-dark" src="assets/logo-branco.png" alt="AGROPERIT">
    <h1 class="brand"><span class="a">AGRO</span><span class="p">PERIT</span> <span class="sub">Acesso reservado</span></h1>
    <div id="loginForm">
      <p class="muted">Acesso só por convite.</p>
      <label class="muted" for="lgEmail">Email</label><input id="lgEmail" type="email" autocomplete="username">
      <label class="muted" for="lgPass">Palavra-passe</label><input id="lgPass" type="password" autocomplete="current-password">
      <button id="lgGo" class="btn" type="button">Entrar</button>
      <a href="#" id="lgForgot" class="muted">Esqueci-me da palavra-passe</a>
    </div>
    <div id="pwForm" hidden>
      <label class="muted" for="pwNew">Nova palavra-passe (mínimo 8 caracteres)</label><input id="pwNew" type="password" autocomplete="new-password">
      <label class="muted" for="pwNew2">Repita a palavra-passe</label><input id="pwNew2" type="password" autocomplete="new-password">
      <button id="pwGo" class="btn" type="button">Guardar palavra-passe</button>
    </div>
    <div id="lgMsg" class="aviso" hidden></div>
  </div>
</div>`;
  const $ = id => document.getElementById(id);
  let promessa = null, resolver = null, rejeitar = null;

  function showMsg(t) { const m = $('lgMsg'); m.hidden = !t; m.textContent = t || ''; }
  function showLogin(modo) { $('login').hidden = false; $('loginForm').hidden = modo === 'pw'; $('pwForm').hidden = modo !== 'pw'; }
  function motivoLogin(e) {
    const m = String((e && e.message) || '').toLowerCase();
    if (m.includes('invalid login credentials')) return 'Email ou palavra-passe incorretos. Confirme que não há espaços e que a conta foi criada no Supabase com “Create new user” e “Auto Confirm User” marcado (contas só “convidadas” não têm palavra-passe).';
    if (m.includes('email not confirmed')) return 'A conta ainda não está confirmada. No Supabase, em Authentication → Users, apague este utilizador e crie-o de novo com “Auto Confirm User” marcado.';
    if (m.includes('invalid api key') || m.includes('apikey')) return 'A chave do Supabase no ficheiro js/config.js não está correta (use a chave “anon / public” do mesmo projeto).';
    if (m.includes('failed to fetch') || m.includes('network') || m.includes('load failed')) return 'Não consegui ligar ao Supabase. Verifique a internet e o endereço (URL) em js/config.js. O projeto também pode estar em pausa.';
    if (m.includes('rate limit') || m.includes('too many')) return 'Demasiadas tentativas seguidas. Espere alguns minutos e tente de novo.';
    return 'Não foi possível entrar: ' + ((e && e.message) || 'erro desconhecido');
  }
  function motivoReset(e) {
    const m = String((e && e.message) || '').toLowerCase();
    if (m.includes('not authorized') || m.includes('not_authorized')) return 'O serviço de email gratuito do Supabase só envia para membros da organização. Peça ao administrador para repor a sua palavra-passe.';
    if (m.includes('rate limit') || m.includes('too many') || m.includes('seconds')) return 'Foi atingido o limite de emails do Supabase. Tente daqui a uma hora ou peça ao administrador para repor a sua palavra-passe.';
    return 'Não foi possível enviar o email: ' + ((e && e.message) || 'erro desconhecido') + '. Peça ao administrador para repor a sua palavra-passe.';
  }
  function acrescentarSair() {
    try {
      const nav = document.querySelector && document.querySelector('.nav');
      if (nav && !$('navOut')) { nav.insertAdjacentHTML('beforeend', '<a href="#" id="navOut">Sair</a>'); $('navOut').onclick = e => { if (e && e.preventDefault) e.preventDefault(); logout(); }; }
    } catch (e) {}
  }
  async function entrar() {
    try {
      const papel = await Cloud.role();
      if (!papel) { await Cloud.signOut(); showLogin('login'); showMsg('Esta conta não tem acesso. Peça um convite ao administrador.'); return; }
      const s = await Cloud.session();
      $('login').hidden = true; showMsg(''); acrescentarSair();
      resolver({ cloud: true, role: papel, email: (s && s.user && s.user.email) || '' });
    } catch (e) { showLogin('login'); showMsg('Não foi possível entrar: ' + e.message); }
  }
  function ligar() {
    $('lgGo').onclick = async () => {
      const email = $('lgEmail').value.trim(), pass = $('lgPass').value; if (!email || !pass) { showMsg('Escreva o email e a palavra-passe.'); return; }
      showMsg('A entrar…');
      try { await Cloud.signIn(email, pass); } catch (e) { showMsg(motivoLogin(e)); return; }
      $('lgPass').value = ''; await entrar();
    };
    $('lgPass').addEventListener('keydown', e => { if (e.key === 'Enter') $('lgGo').onclick(); });
    $('lgForgot').onclick = async e => {
      if (e && e.preventDefault) e.preventDefault();
      const email = $('lgEmail').value.trim(); if (!email) { showMsg('Escreva primeiro o seu email e clique outra vez.'); return; }
      showMsg('A enviar o pedido…');
      try { await Cloud.resetPassword(email); } catch (err) { showMsg(motivoReset(err)); return; }
      showMsg('Pedido enviado. Se este email fizer parte da equipa, deve receber uma mensagem em poucos minutos (veja também o spam). Se não chegar, peça ao administrador para repor a palavra-passe.');
    };
    $('pwGo').onclick = async () => {
      const p = $('pwNew').value; if (p.length < 8) { showMsg('A palavra-passe tem de ter pelo menos 8 caracteres.'); return; }
      if (p !== $('pwNew2').value) { showMsg('As duas palavras-passe não são iguais.'); return; }
      try { await Cloud.setPassword(p); history.replaceState(null, '', location.pathname); await entrar(); } catch (e) { showMsg('Não foi possível guardar: ' + e.message); }
    };
  }
  /* Em modo nuvem devolve uma promessa que só se cumpre depois do login (com o perfil: admin ou leitor). */
  function start() {
    if (promessa) return promessa;
    promessa = new Promise((res, rej) => {
      resolver = res; rejeitar = rej;
      (async () => {
        try {
          const cfg = root.AGROPERIT_CONFIG || {};
          if (!(cfg.supabaseUrl && cfg.supabaseKey)) {
            try {   // num site publicado, avisar que o login NÃO está ativo
              const l = root.location;
              if (l && /^https?:$/.test(l.protocol || '') && !/^(localhost|127\.)/.test(l.hostname || '')) {
                document.body.insertAdjacentHTML('afterbegin', '<div id="semLogin" class="semlogin">⚠ O login está desativado neste endereço: o ficheiro js/config.js não existe, está vazio ou não carregou. Qualquer pessoa com o link consegue abrir esta página. <a id="semLoginX">fechar</a></div>');
                $('semLoginX').onclick = () => { $('semLogin').hidden = true; };
              }
            } catch (e) {}
            res({ cloud: false, role: 'admin', email: '' }); return;
          }
          document.body.insertAdjacentHTML('afterbegin', MARKUP);
          if (!Cloud.init(cfg)) throw new Error('Não consegui carregar o serviço de login (precisa de internet).');
          ligar();
          const link = /type=(invite|recovery)/.test(location.hash || ''), s = await Cloud.session();
          if (s && link) { showLogin('pw'); showMsg('Bem-vindo! Defina a sua palavra-passe para continuar.'); }
          else if (s) await entrar(); else showLogin('login');
        } catch (e) { rej(e); }
      })();
    });
    return promessa;
  }
  async function logout() { await Cloud.signOut(); location.reload(); }
  root.Gate = { start, logout };
})(typeof window !== 'undefined' ? window : globalThis);
