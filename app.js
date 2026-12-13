(() => {
'use strict';

const CFG = window.APP_CONFIG;
const SKEY = 'controleprecos.sessao.v2';
const CKEY = 'controleprecos.cache.v2';
const LIMITE_DISCREPANCIA = 0.30;
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = v => Math.round(v * 100) + '%';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cmp = (a, b) => a.localeCompare(b, 'pt-BR', { numeric: true });
const $ = s => document.querySelector(s);

/* ---------- sessão e API (Supabase por REST) ---------- */
let sessao = lerJSON(SKEY);
function lerJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
function gravarJSON(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignora */ } }
function gravarSessao(s) { sessao = s; gravarJSON(SKEY, s); }

const erroRede = () => Object.assign(new Error('Sem conexão com a internet.'), { rede: true });
async function chamar(url, opts) {
  try { return await fetch(url, opts); } catch (e) { throw erroRede(); }
}
async function authPost(caminho, corpo) {
  const r = await chamar(CFG.url + caminho, { method: 'POST', headers: { apikey: CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error_description || j.msg || j.message || 'Erro ' + r.status), { auth: true, status: r.status });
  return j;
}
const sessaoDe = j => ({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), user: { id: j.user.id, email: j.user.email } });

async function entrar(email, senha) {
  try {
    gravarSessao(sessaoDe(await authPost('/auth/v1/token?grant_type=password', { email, password: senha })));
  } catch (e) {
    if (e.auth) throw new Error('E-mail ou senha incorretos.');
    throw e;
  }
}
async function renovar() {
  if (!sessao) throw Object.assign(new Error('Sessão expirada.'), { auth: true });
  try {
    gravarSessao(sessaoDe(await authPost('/auth/v1/token?grant_type=refresh_token', { refresh_token: sessao.refresh_token })));
  } catch (e) {
    if (e.auth) { gravarSessao(null); throw Object.assign(new Error('Sua sessão expirou. Entre novamente.'), { auth: true }); }
    throw e;
  }
}
async function sair() {
  if (sessao) { try { await fetch(CFG.url + '/auth/v1/logout', { method: 'POST', headers: { apikey: CFG.key, Authorization: 'Bearer ' + sessao.access_token } }); } catch (e) { /* ignora */ } }
  gravarSessao(null); gravarJSON(CKEY, null);
  dados = vazio(); papel = null; offline = false; view = 'comparador';
  render();
}

function traduzir(j, status) {
  const c = j && j.code, m = (j && j.message) || '';
  if (c === '23505') return 'Já existe um registro com esse nome.';
  if (c === '42501' || /row-level security/i.test(m)) return 'Você não tem permissão para esta ação.';
  if (c === '23514') return 'Valor inválido.';
  if (c === '23503') return 'Este registro está em uso e não pode ser removido.';
  return m || 'Erro ' + status;
}

async function rest(metodo, tabela, { query = '', corpo, retornar = false } = {}, tentou = false) {
  if (!sessao) throw Object.assign(new Error('Faça login.'), { auth: true });
  if (sessao.expires_at - Date.now() / 1000 < 60) await renovar();
  const h = { apikey: CFG.key, Authorization: 'Bearer ' + sessao.access_token, 'Accept-Profile': 'precos', 'Content-Profile': 'precos' };
  if (corpo !== undefined) h['Content-Type'] = 'application/json';
  if (retornar) h.Prefer = 'return=representation';
  const r = await chamar(`${CFG.url}/rest/v1/${tabela}${query}`, { method: metodo, headers: h, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  if (r.status === 401 && !tentou) { await renovar(); return rest(metodo, tabela, { query, corpo, retornar }, true); }
  if (r.status === 401) { gravarSessao(null); throw Object.assign(new Error('Sua sessão expirou. Entre novamente.'), { auth: true }); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(traduzir(j, r.status)); }
  return r.status === 204 ? null : r.json().catch(() => null);
}
const lista = ids => '(' + ids.map(i => '"' + String(i).replace(/"/g, '') + '"').join(',') + ')';

/* ---------- dados ---------- */
const vazio = () => ({ lojas: [], grupos: [], itens: [], precos: [] });
let dados = vazio();
let papel = null;
let offline = false;
let view = 'comparador';
let busca = '';
let edicao = null;
let lancLoja = '';
let carregando = false;
const abertos = new Set();

function aplicar(c) {
  papel = c.papel; dados = c.dados;
}
async function carregar() {
  carregando = true; render();
  try {
    const [perfil, lojas, grupos, itens, precos] = await Promise.all([
      rest('GET', 'perfis', { query: `?select=papel&user_id=eq.${sessao.user.id}` }),
      rest('GET', 'lojas', { query: '?select=*&order=nome' }),
      rest('GET', 'grupos', { query: '?select=*&order=nome' }),
      rest('GET', 'itens', { query: '?select=*&order=nome,qtd' }),
      rest('GET', 'precos_atuais', { query: '?select=*' })
    ]);
    const c = {
      papel: perfil && perfil[0] ? perfil[0].papel : null,
      dados: {
        lojas,
        grupos,
        itens: itens.map(i => ({ id: i.id, nome: i.nome, dosagem: i.dosagem, qtd: i.qtd, unidade: i.unidade, grupoId: i.grupo_id })),
        precos: precos.map(p => ({ itemId: p.item_id, lojaId: p.loja_id, valor: p.valor == null ? null : Number(p.valor), status: p.status, em: p.lancado_em }))
      },
      em: new Date().toISOString()
    };
    aplicar(c); offline = false;
    gravarJSON(CKEY, { ...c, uid: sessao.user.id });
  } catch (e) {
    if (e.auth) { carregando = false; render(); return; }
    const cache = lerJSON(CKEY);
    if (e.rede && cache && sessao && cache.uid === sessao.user.id) { aplicar(cache); offline = cache.em; }
    else avisar(e.message, true);
  }
  carregando = false; render();
}

/* ---------- utilidades de comparação ---------- */
const chaveProduto = it => it.nome.trim().toLowerCase() + '|' + it.dosagem;
const lojaPorId = id => dados.lojas.find(l => l.id === id);
const rotuloItem = it => `${it.nome} ${it.dosagem} · ${it.qtd} cp`;
const precoAtual = (itemId, lojaId) => dados.precos.find(p => p.itemId === itemId && p.lojaId === lojaId);
const dataCurta = iso => iso ? new Date(iso).toLocaleDateString('pt-BR') : '';

function mediana(v) {
  const s = [...v].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function comparaveis() {
  const mapa = new Map();
  for (const g of dados.grupos) mapa.set('g:' + g.id, { tipo: 'grupo', id: 'g:' + g.id, nome: g.nome, itens: [] });
  for (const it of dados.itens) {
    if (it.grupoId && mapa.has('g:' + it.grupoId)) { mapa.get('g:' + it.grupoId).itens.push(it); continue; }
    const k = 'p:' + chaveProduto(it);
    if (!mapa.has(k)) mapa.set(k, { tipo: 'produto', id: k, nome: `${it.nome} ${it.dosagem}`, itens: [] });
    mapa.get(k).itens.push(it);
  }
  return [...mapa.values()].filter(c => c.itens.length).sort((a, b) => cmp(a.nome, b.nome));
}
function alertaPreco(it, p) {
  const ps = dados.precos.filter(x => x.itemId === it.id && x.status === 'ok' && x.valor > 0);
  if (ps.length < 3) return null;
  const r = p.valor / mediana(ps.map(o => o.valor));
  return r > 1 + LIMITE_DISCREPANCIA ? 'alto' : r < 1 - LIMITE_DISCREPANCIA ? 'baixo' : null;
}
function analisar(c) {
  const ofertas = [];
  for (const it of c.itens) {
    for (const p of dados.precos.filter(x => x.itemId === it.id && x.status === 'ok' && x.valor > 0)) {
      const loja = lojaPorId(p.lojaId);
      if (loja) ofertas.push({ item: it, loja, valor: p.valor, unit: p.valor / it.qtd, alerta: alertaPreco(it, p) });
    }
  }
  ofertas.sort((a, b) => a.unit - b.unit);
  const venc = ofertas[0] || null, pior = ofertas[ofertas.length - 1] || null;
  const economia = venc && pior && pior.unit > venc.unit ? 1 - venc.unit / pior.unit : 0;
  return { ofertas, venc, pior, economia };
}

/* ---------- telas ---------- */
function celula(it, loja, venc) {
  const p = precoAtual(it.id, loja.id);
  if (!p) return '<td class="nd">—</td>';
  if (p.status === 'sem_estoque') return `<td class="off" title="Lançado em ${esc(dataCurta(p.em))}"><span>sem estoque</span></td>`;
  const ganhou = venc && venc.item.id === it.id && venc.loja.id === loja.id;
  const al = alertaPreco(it, p);
  const sinal = al ? ` <span title="${al === 'alto' ? 'Muito acima dos outros preços deste item' : 'Muito abaixo dos outros preços deste item'}">⚠</span>` : '';
  return `<td class="${ganhou ? 'win' : ''}" title="Lançado em ${esc(dataCurta(p.em))}">${brl.format(p.valor)}${sinal}<small>${brl.format(p.valor / it.qtd)}/cp</small></td>`;
}

function cartao(c) {
  const a = analisar(c);
  let resumo;
  if (!a.venc) resumo = '<div class="sub">Sem preço disponível</div>';
  else {
    const v = a.venc;
    resumo = `<div class="venc"><span class="preco">${brl.format(v.unit)}/cp</span>
      <span>${esc(v.loja.nome)} · ${esc(rotuloItem(v.item))} · ${brl.format(v.valor)} a caixa</span>
      ${a.economia > 0 ? `<span class="eco">${pct(a.economia)} mais barato que o pior preço</span>` : ''}</div>
      ${v.alerta === 'baixo' ? '<div class="aviso">Este preço está bem abaixo dos outros do mesmo item. Confira antes de comprar.</div>' : ''}`;
  }
  const maxUnit = a.pior ? a.pior.unit : 1;
  const rank = a.ofertas.slice(0, 8).map((o, i) => `
    <div class="lin ${i === 0 ? 'w' : ''}"><span class="nm" title="${esc(o.loja.nome + ' · ' + rotuloItem(o.item))}">${esc(o.loja.nome)}<small class="sub">${esc(o.item.nome)} · ${o.item.qtd} cp</small></span>
    <span class="trilho"><span class="barra" style="display:block;width:${Math.max(4, o.unit / maxUnit * 100)}%"></span></span>
    <span class="vl">${brl.format(o.unit)}</span></div>`).join('');
  const itens = [...c.itens].sort((x, y) => cmp(x.nome, y.nome) || x.qtd - y.qtd);
  const tabela = `<div class="tw"><table><thead><tr><th>Item</th>${dados.lojas.map(l => `<th>${esc(l.nome)}</th>`).join('')}</tr></thead><tbody>
    ${itens.map(it => `<tr><td>${esc(it.nome)} ${esc(it.dosagem)}<small>${it.qtd} comprimidos</small></td>${dados.lojas.map(l => celula(it, l, a.venc)).join('')}</tr>`).join('')}
    </tbody></table></div>`;
  const tag = c.tipo === 'grupo' ? 'grupo · ' + c.itens.length + ' itens' : c.itens.length + (c.itens.length > 1 ? ' embalagens' : ' embalagem');
  return `<details class="card" data-id="${esc(c.id)}"${abertos.has(c.id) ? ' open' : ''}><summary>
    <div class="tit"><strong>${esc(c.nome)}</strong><span class="tag">${esc(tag)}</span></div>${resumo}</summary>
    <div class="corpo"><h3>Ranking por preço por comprimido</h3><div class="rank">${rank || '<div class="sub">Sem preços</div>'}</div>
    <h3>Preços por loja (caixa e por comprimido)</h3>${tabela}
    <p class="nota">⚠ marca preço mais de ${pct(LIMITE_DISCREPANCIA)} distante da mediana dos preços do mesmo item. Célula verde é o melhor preço por comprimido do grupo. Passe o mouse (ou toque e segure) numa célula para ver a data do lançamento.</p></div></details>`;
}

function telaComparador() {
  const q = busca.trim().toLowerCase();
  const todos = comparaveis();
  const l = q ? todos.filter(c => (c.nome + ' ' + c.itens.map(i => i.nome).join(' ')).toLowerCase().includes(q)) : todos;
  return `<input class="busca" id="busca" type="search" placeholder="Buscar remédio ou grupo" value="${esc(busca)}" aria-label="Buscar">
    ${l.map(cartao).join('') || '<div class="vazio">Nada encontrado.</div>'}`;
}

function telaLancar() {
  if (!dados.lojas.length) return '<div class="vazio">Nenhuma loja cadastrada ainda.</div>';
  const loja = dados.lojas.find(l => l.id === lancLoja);
  const opcoes = `<option value="">Escolha a loja…</option>` + dados.lojas.map(l => `<option value="${esc(l.id)}" ${l.id === lancLoja ? 'selected' : ''}>${esc(l.nome)}</option>`).join('');
  let corpo = '<p class="nota">Escolha a loja onde você pesquisou. Preencha só os remédios que conferiu; o que ficar em branco não muda. Para confirmar que o preço continua o mesmo, digite-o de novo.</p>';
  if (loja) {
    const itens = [...dados.itens].sort((a, b) => cmp(a.nome, b.nome) || a.qtd - b.qtd);
    corpo = `<div class="card">${itens.map(it => {
      const p = precoAtual(it.id, loja.id);
      const atual = !p ? 'sem preço lançado' : p.status === 'sem_estoque' ? `sem estoque (${dataCurta(p.em)})` : `atual: ${brl.format(p.valor)} (${dataCurta(p.em)})`;
      return `<div class="lanc" data-item="${esc(it.id)}"><div><strong>${esc(it.nome)}</strong> <span class="sub">${esc(it.dosagem)} · ${it.qtd} cp</span><div class="atual">${esc(atual)}</div></div>
        <input type="text" inputmode="decimal" placeholder="R$" aria-label="Preço de ${esc(rotuloItem(it))}">
        <label class="se"><input type="checkbox"> sem estoque</label></div>`;
    }).join('')}</div>
    <div class="acoes"><button class="btn pri" id="lancsalvar">Salvar preços</button></div>`;
  }
  return `<h2>Lançar preços</h2><div class="campo"><label for="lancloja">Loja</label><select id="lancloja">${opcoes}</select></div>${corpo}`;
}

function produtosUnicos() {
  const m = new Map();
  for (const it of dados.itens) {
    const k = chaveProduto(it);
    if (!m.has(k)) m.set(k, { k, nome: it.nome, dosagem: it.dosagem, itens: [] });
    m.get(k).itens.push(it);
  }
  return [...m.values()].sort((a, b) => cmp(a.nome, b.nome));
}

function telaGrupos() {
  if (edicao) {
    const prods = produtosUnicos();
    const dosagens = new Set(prods.filter(p => edicao.keys.has(p.k)).map(p => p.dosagem));
    const travada = dosagens.size ? [...dosagens][0] : null;
    const linhas = prods.map(p => {
      const outro = p.itens.find(i => i.grupoId && i.grupoId !== edicao.id);
      const gOutro = outro ? dados.grupos.find(g => g.id === outro.grupoId) : null;
      const marcado = edicao.keys.has(p.k);
      const bloq = !marcado && ((travada && p.dosagem !== travada) || gOutro);
      const motivo = gOutro ? ` — já está em "${esc(gOutro.nome)}"` : (bloq ? ' — dosagem diferente' : '');
      return `<label class="${bloq ? 'bloq' : ''}"><input type="checkbox" data-k="${esc(p.k)}" ${marcado ? 'checked' : ''} ${bloq ? 'disabled' : ''}>
        <span>${esc(p.nome)} <span class="sub">${esc(p.dosagem)} · ${p.itens.map(i => i.qtd).sort((a, b) => a - b).join(' e ')} cp${motivo}</span></span></label>`;
    }).join('');
    return `<h2>${edicao.id ? 'Editar grupo' : 'Novo grupo'}</h2>
      <div class="campo"><label for="gnome">Nome do grupo</label><input type="text" id="gnome" value="${esc(edicao.nome)}" placeholder="Ex.: Rosuvastatina + Ezetimiba 20/10"></div>
      <p class="nota">Marque os remédios equivalentes. Só é possível juntar remédios com a mesma dosagem.</p>
      <div class="lista">${linhas}</div>
      <div class="acoes"><button class="btn pri" id="gsalvar">Salvar grupo</button><button class="btn" id="gcancelar">Cancelar</button></div>
      <p class="aviso" id="gerro" hidden></p>`;
  }
  const l = dados.grupos.map(g => {
    const nomes = [...new Set(dados.itens.filter(i => i.grupoId === g.id).map(i => i.nome))].join(' = ');
    return `<div class="card gl"><div><strong>${esc(g.nome)}</strong><div class="sub">${esc(nomes) || 'sem itens'}</div></div>
      <div class="acoes" style="margin:0"><button class="btn pq" data-ed="${esc(g.id)}">Editar</button><button class="btn pq perigo" data-rm="${esc(g.id)}">Excluir</button></div></div>`;
  }).join('');
  return `<h2>Grupos de remédios equivalentes</h2>
    <p class="nota">Remédios fora de um grupo são comparados só entre suas próprias embalagens (30 e 60, por exemplo).</p>
    ${l || '<div class="vazio">Nenhum grupo ainda.</div>'}
    <div class="acoes"><button class="btn pri" id="gnovo">Novo grupo</button></div>`;
}

function telaCadastros() {
  const lojas = dados.lojas.map(l => `<div class="card gl"><strong>${esc(l.nome)}</strong><button class="btn pq perigo" data-rmloja="${esc(l.id)}">Excluir</button></div>`).join('');
  const itens = [...dados.itens].sort((a, b) => cmp(a.nome, b.nome) || a.qtd - b.qtd).map(i =>
    `<div class="card gl"><div><strong>${esc(i.nome)}</strong> <span class="sub">${esc(i.dosagem)} · ${i.qtd} ${esc(i.unidade)}s</span></div><button class="btn pq perigo" data-rmitem="${esc(i.id)}">Excluir</button></div>`).join('');
  return `<h2>Lojas</h2>${lojas || '<div class="vazio">Nenhuma loja.</div>'}
    <div class="campo"><label for="nloja">Nova loja</label><div class="acoes" style="margin:0"><input type="text" id="nloja" placeholder="Nome da loja" style="flex:1"><button class="btn pri" id="addloja">Adicionar</button></div></div>
    <h2 style="margin-top:1.6rem">Remédios (itens)</h2>
    <div class="campo"><div class="dois"><div><label for="inome">Nome</label><input type="text" id="inome" placeholder="Ex.: Concor"></div>
      <div><label for="idose">Dosagem</label><input type="text" id="idose" placeholder="Ex.: 2,5"></div>
      <div><label for="iqtd">Qtd (cp)</label><input type="number" id="iqtd" min="1" step="1" placeholder="30"></div>
      <button class="btn pri" id="additem">Adicionar</button></div></div>
    <p class="nota">Cada embalagem (30, 60…) é um item separado. Depois de adicionar, lance os preços na aba Lançar.</p>
    ${itens || '<div class="vazio">Nenhum item.</div>'}`;
}

function telaLogin() {
  return `<form class="login card" id="form-login" style="padding:1.2rem"><h2>Entrar</h2>
    <div class="campo"><label for="lemail">E-mail</label><input type="email" id="lemail" autocomplete="username" required></div>
    <div class="campo"><label for="lsenha">Senha</label><input type="password" id="lsenha" autocomplete="current-password" required></div>
    <button class="btn pri" type="submit" id="lbtn">Entrar</button>
    <p class="aviso" id="lerro" hidden></p>
    <p class="nota" style="margin-top:1rem">O acesso é só para a família. Se ainda não tem conta, peça ao usuário chave.</p></form>`;
}

function telaSemAcesso() {
  return `<div class="vazio"><h2>Conta sem acesso</h2>Sua conta ainda não foi liberada neste app. Peça ao usuário chave para cadastrar o e-mail <strong>${esc(sessao.user.email)}</strong>.<div class="acoes" style="justify-content:center"><button class="btn" id="tentar">Tentar de novo</button></div></div>`;
}

/* ---------- renderização ---------- */
function abasDisponiveis() {
  const a = [['comparador', 'Comparador'], ['lancar', 'Lançar']];
  if (papel === 'chave') a.push(['grupos', 'Grupos'], ['cadastros', 'Cadastros']);
  return a;
}
function render() {
  const app = $('#app'), abas = $('#abas'), usr = $('#usuario'), faixa = $('#aviso-geral');
  if (!sessao) {
    abas.innerHTML = ''; usr.innerHTML = ''; faixa.hidden = true;
    app.innerHTML = telaLogin(); ligar(); return;
  }
  usr.innerHTML = `<span>${esc(sessao.user.email)}</span>${papel ? `<span class="papel">${papel === 'chave' ? 'Chave' : 'Membro'}</span>` : ''}<button id="sair">Sair</button>`;
  faixa.hidden = !offline;
  if (offline) faixa.textContent = `Sem conexão: mostrando os dados de ${new Date(offline).toLocaleString('pt-BR')}. Lançamentos precisam de internet.`;
  if (carregando && !papel) { abas.innerHTML = ''; app.innerHTML = '<div class="vazio">Carregando…</div>'; ligar(); return; }
  if (!papel) { abas.innerHTML = ''; app.innerHTML = telaSemAcesso(); ligar(); return; }
  const disp = abasDisponiveis();
  if (!disp.some(a => a[0] === view)) view = 'comparador';
  abas.innerHTML = disp.map(([v, t]) => `<button data-view="${v}" class="${v === view ? 'ativa' : ''}">${t}</button>`).join('');
  app.innerHTML = view === 'comparador' ? telaComparador() : view === 'lancar' ? telaLancar() : view === 'grupos' ? telaGrupos() : telaCadastros();
  ligar();
}

let toastT;
function avisar(msg, erro) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (erro ? ' erro' : ''); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, erro ? 6000 : 3500);
}
async function acao(fn, okMsg) {
  try { await fn(); if (okMsg) avisar(okMsg); }
  catch (e) { if (e.auth) { render(); } avisar(e.message, true); return false; }
  return true;
}

function ligar() {
  const el = s => document.querySelector(s);
  const lf = el('#form-login');
  if (lf) lf.addEventListener('submit', async ev => {
    ev.preventDefault();
    const b = el('#lbtn'), er = el('#lerro'); b.disabled = true; b.textContent = 'Entrando…'; er.hidden = true;
    try { await entrar(el('#lemail').value.trim(), el('#lsenha').value); await carregar(); }
    catch (e) { er.textContent = e.message; er.hidden = false; b.disabled = false; b.textContent = 'Entrar'; }
  });
  const sr = el('#sair'); if (sr) sr.onclick = sair;
  const tn = el('#tentar'); if (tn) tn.onclick = carregar;

  const bq = el('#busca');
  if (bq) bq.addEventListener('input', e => {
    busca = e.target.value; const pos = e.target.selectionStart; render();
    const n = el('#busca'); n.focus(); n.setSelectionRange(pos, pos);
  });
  document.querySelectorAll('details.card').forEach(d => d.addEventListener('toggle', () => { d.open ? abertos.add(d.dataset.id) : abertos.delete(d.dataset.id); }));

  /* lançar */
  const ll = el('#lancloja'); if (ll) ll.onchange = e => { lancLoja = e.target.value; render(); };
  document.querySelectorAll('.lanc').forEach(row => {
    const marca = () => row.classList.toggle('mudou', !!row.querySelector('input[type=text]').value.trim() || row.querySelector('input[type=checkbox]').checked);
    row.querySelectorAll('input').forEach(i => i.addEventListener('input', marca));
    row.querySelector('input[type=checkbox]').addEventListener('change', e => { row.querySelector('input[type=text]').disabled = e.target.checked; marca(); });
  });
  const ls = el('#lancsalvar'); if (ls) ls.onclick = salvarLancamentos;

  /* grupos */
  const novo = el('#gnovo'); if (novo) novo.onclick = () => { edicao = { id: null, nome: '', keys: new Set() }; render(); };
  document.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => {
    const g = dados.grupos.find(x => x.id === b.dataset.ed);
    edicao = { id: g.id, nome: g.nome, keys: new Set(dados.itens.filter(i => i.grupoId === g.id).map(chaveProduto)) }; render();
  });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    const g = dados.grupos.find(x => x.id === b.dataset.rm);
    if (!confirm(`Excluir o grupo "${g.nome}"? Os remédios voltam a ser comparados separadamente.`)) return;
    if (await acao(() => rest('DELETE', 'grupos', { query: `?id=eq.${encodeURIComponent(g.id)}` }), 'Grupo excluído.')) await carregar();
  });
  const gn = el('#gnome'); if (gn) gn.addEventListener('input', e => { edicao.nome = e.target.value; });
  document.querySelectorAll('.lista input[type=checkbox]').forEach(cb => cb.onchange = () => { cb.checked ? edicao.keys.add(cb.dataset.k) : edicao.keys.delete(cb.dataset.k); render(); });
  const can = el('#gcancelar'); if (can) can.onclick = () => { edicao = null; render(); };
  const sv = el('#gsalvar'); if (sv) sv.onclick = salvarGrupo;

  /* cadastros */
  const al = el('#addloja'); if (al) al.onclick = async () => {
    const nome = el('#nloja').value.trim(); if (!nome) return avisar('Digite o nome da loja.', true);
    if (await acao(() => rest('POST', 'lojas', { corpo: { nome } }), 'Loja adicionada.')) await carregar();
  };
  document.querySelectorAll('[data-rmloja]').forEach(b => b.onclick = async () => {
    const l = lojaPorId(b.dataset.rmloja);
    if (!confirm(`Excluir a loja "${l.nome}" e TODOS os preços lançados nela? Não dá para desfazer.`)) return;
    if (await acao(() => rest('DELETE', 'lojas', { query: `?id=eq.${encodeURIComponent(l.id)}` }), 'Loja excluída.')) await carregar();
  });
  const ai = el('#additem'); if (ai) ai.onclick = async () => {
    const nome = el('#inome').value.trim(), dosagem = el('#idose').value.trim(), qtd = parseInt(el('#iqtd').value, 10);
    if (!nome || !dosagem || !(qtd > 0)) return avisar('Preencha nome, dosagem e quantidade.', true);
    if (await acao(() => rest('POST', 'itens', { corpo: { nome, dosagem, qtd } }), 'Item adicionado.')) await carregar();
  };
  document.querySelectorAll('[data-rmitem]').forEach(b => b.onclick = async () => {
    const i = dados.itens.find(x => x.id === b.dataset.rmitem);
    if (!confirm(`Excluir "${rotuloItem(i)}" e TODOS os preços dele? Não dá para desfazer.`)) return;
    if (await acao(() => rest('DELETE', 'itens', { query: `?id=eq.${encodeURIComponent(i.id)}` }), 'Item excluído.')) await carregar();
  });
}

function lerValor(txt) {
  let s = txt.trim().replace(/^R\$\s*/i, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

async function salvarLancamentos() {
  const linhas = [];
  for (const row of document.querySelectorAll('.lanc')) {
    const id = row.dataset.item, txt = row.querySelector('input[type=text]').value, se = row.querySelector('input[type=checkbox]').checked;
    if (se) linhas.push({ item_id: id, loja_id: lancLoja, valor: null, status: 'sem_estoque', lancado_por: sessao.user.id });
    else if (txt.trim()) {
      const v = lerValor(txt);
      if (!(v > 0)) return avisar(`Preço inválido: "${txt}". Use números, como 101,99.`, true);
      linhas.push({ item_id: id, loja_id: lancLoja, valor: v, status: 'ok', lancado_por: sessao.user.id });
    }
  }
  if (!linhas.length) return avisar('Nenhum preço preenchido.', true);
  const btn = $('#lancsalvar'); btn.disabled = true; btn.textContent = 'Salvando…';
  const ok = await acao(() => rest('POST', 'precos', { corpo: linhas }), `${linhas.length} ${linhas.length > 1 ? 'preços lançados' : 'preço lançado'}.`);
  if (ok) await carregar(); else { btn.disabled = false; btn.textContent = 'Salvar preços'; }
}

async function salvarGrupo() {
  const erro = m => { const e = $('#gerro'); e.textContent = m; e.hidden = false; };
  const nome = edicao.nome.trim();
  if (!nome) return erro('Dê um nome ao grupo.');
  if (dados.grupos.some(g => g.id !== edicao.id && g.nome.toLowerCase() === nome.toLowerCase())) return erro('Já existe um grupo com esse nome.');
  if (edicao.keys.size < 2) return erro('Marque pelo menos dois remédios equivalentes.');
  const sv = $('#gsalvar'); sv.disabled = true;
  const ok = await acao(async () => {
    let id = edicao.id;
    if (id) await rest('PATCH', 'grupos', { query: `?id=eq.${encodeURIComponent(id)}`, corpo: { nome } });
    else { const r = await rest('POST', 'grupos', { corpo: { nome }, retornar: true }); id = r[0].id; }
    const selecionados = dados.itens.filter(i => edicao.keys.has(chaveProduto(i))).map(i => i.id);
    const remover = dados.itens.filter(i => i.grupoId === id && !edicao.keys.has(chaveProduto(i))).map(i => i.id);
    if (remover.length) await rest('PATCH', 'itens', { query: `?id=in.${lista(remover)}`, corpo: { grupo_id: null } });
    await rest('PATCH', 'itens', { query: `?id=in.${lista(selecionados)}`, corpo: { grupo_id: id } });
  }, 'Grupo salvo.');
  if (ok) { edicao = null; await carregar(); } else sv.disabled = false;
}

$('#abas').addEventListener('click', e => {
  const b = e.target.closest('button[data-view]'); if (!b) return;
  view = b.dataset.view; edicao = null; render();
});

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

window.addEventListener('online', () => { if (sessao && offline) carregar(); });
if (sessao) { const c = lerJSON(CKEY); if (c && c.uid === sessao.user.id) { aplicar(c); } carregar(); } else render();
})();
