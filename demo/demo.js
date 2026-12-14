// Demonstração do Pesquisa de Preços: dados FICTÍCIOS, sem login e sem internet.
// Tudo fica na memória da página: ao recarregar (ou clicar em "Reiniciar"), volta ao estado de exemplo.
// Usa o mesmo app.js do app oficial; só troca a conexão com o banco por esta simulação.
(function () {
  var URL_DEMO = 'https://demo.invalid';
  window.APP_CONFIG = { url: URL_DEMO, key: 'demo', demo: true, ns: 'precosdemo' };

  var DIA = 86400000, agora = Date.now();
  function ha(dias, h) { return new Date(agora - dias * DIA - (h || 0) * 3600000).toISOString(); }

  var colecoes = [
    { id: 'remedios', nome: 'Remédios', perfil: 'remedios', rotulos: {}, criado_em: ha(200) },
    { id: 'C2', nome: 'Oficina de marcenaria', perfil: 'construcao', rotulos: {}, criado_em: ha(100) }
  ];
  var lojas = [
    { id: 'L1', nome: 'Farmácia Central' }, { id: 'L2', nome: 'Droga Norte' },
    { id: 'L3', nome: 'Saúde Mais' }, { id: 'L4', nome: 'Preço Bom' }, { id: 'L5', nome: 'Drogaria Sul' }
  ];
  var grupos = [{ id: 'G1', nome: 'Anti-inflamatório 50' }, { id: 'G2', nome: 'Pressão 10 (Tensol e genérico)' }];
  function it(id, nome, dosagem, qtd, grupo, gen, orig) {
    return { id: id, nome: nome, dosagem: dosagem, qtd: qtd, unidade: 'comprimido', grupo_id: grupo, generico: !!gen, nome_original: orig || null };
  }
  var itens = [
    it('I1', 'Alivium', '50', 30, 'G1'), it('I2', 'Alivium', '50', 60, 'G1'),
    it('I3', 'Dorzen', '50', 30, 'G1'),
    it('I4', 'Diclofenaco Potássico', '50', 30, 'G1', true, 'Alivium'),
    it('I5', 'Tensol', '10', 30, 'G2'), it('I6', 'Tensol', '10', 60, 'G2'),
    it('I7', 'Besilato de Amlodipina', '10', 30, 'G2', true, 'Tensol'),
    it('I8', 'Vitalux D', '2000', 30, null), it('I9', 'Vitalux D', '2000', 60, null),
    it('I10', 'Calmaris', '25', 30, null),
    it('I11', 'Gastrin', '20', 28, null)
  ];

  // Preço por comprimido de referência de cada item e fator de cada loja (L1..L5).
  var ref = { I1: 2.10, I2: 1.85, I3: 2.00, I4: 0.95, I5: 1.60, I6: 1.40, I7: 0.62, I8: 1.25, I9: 1.05, I10: 1.90, I11: 2.40 };
  var fator = { L1: 0.98, L2: 1.08, L3: 1.00, L4: 1.04, L5: 1.15 };
  var precos = [], seq = 0;
  function add(item, loja, valor, status, dias, extra) {
    seq++;
    var q = itens.filter(function (i) { return i.id === item; })[0].qtd;
    var r = { item_id: item, loja_id: loja, valor: status === 'ok' ? Math.round(valor * 100) / 100 : null, status: status, lancado_em: ha(dias, seq % 7),
      lancado_por: 'U-DEMO', fonte: 'manual', qtd_promo: null, valor_promo: null, n: seq };
    if (extra) for (var k in extra) r[k] = extra[k];
    precos.push(r); return r;
  }
  Object.keys(ref).forEach(function (id, ix) {
    var q = itens.filter(function (i) { return i.id === id; })[0].qtd;
    Object.keys(fator).forEach(function (lj, jx) {
      var base = ref[id] * q * fator[lj] * (1 + 0.17 * Math.sin(ix * 2.3 + jx * 1.9 + 1)); // cada loja vence em itens diferentes
      // histórico: três levantamentos (90, 45 e 8 dias atrás) com leve variação
      add(id, lj, base * 1.07, 'ok', 95);
      add(id, lj, base * 1.03, 'ok', 45);
      add(id, lj, base, 'ok', 8);
    });
  });
  function atual(item, loja) { // último lançamento de um par item/loja
    var r = precos.filter(function (p) { return p.item_id === item && p.loja_id === loja; }); return r[r.length - 1];
  }
  // situações de exemplo: sem estoque, preço antigo, promoção "leve mais, pague menos", preço fora da curva
  atual('I2', 'L4').status = 'sem_estoque'; atual('I2', 'L4').valor = null;
  atual('I10', 'L5').status = 'sem_estoque'; atual('I10', 'L5').valor = null;
  var velho = atual('I9', 'L2'); velho.valor = Math.round(velho.valor * 0.9 * 100) / 100;
  precos.filter(function (p) { return p.item_id === 'I9' && p.loja_id === 'L2'; }).forEach(function (p, i) { p.lancado_em = ha([210, 165, 120][i]); }); // preço desatualizado (selo vermelho)
  var p1 = atual('I7', 'L3'); p1.qtd_promo = 3; p1.valor_promo = Math.round(p1.valor * 0.82 * 100) / 100;
  var p2 = atual('I1', 'L1'); p2.qtd_promo = 2; p2.valor_promo = Math.round(p2.valor * 0.88 * 100) / 100;
  var p3 = atual('I8', 'L1'); p3.qtd_promo = 2; p3.valor_promo = Math.round(p3.valor * 0.9 * 100) / 100;
  var p4 = atual('I3', 'L5'); p4.valor = Math.round(p4.valor * 1.5 * 100) / 100; // fora da curva (aparece o ⚠)
  // alguns lançamentos feitos "hoje" para o selo verde do Pesquisar
  ['I4', 'I5', 'I6'].forEach(function (id) { ['L1', 'L3'].forEach(function (lj) { atual(id, lj).lancado_em = ha(0, 2); }); });

  // ---- Coleção 2: oficina de marcenaria (outro tipo de produto, com outras unidades) ----
  lojas.forEach(function (x) { x.colecao_id = 'remedios'; });
  grupos.forEach(function (x) { x.colecao_id = 'remedios'; });
  itens.forEach(function (x) { x.colecao_id = 'remedios'; });
  var lojas2 = [{ id: 'M1', nome: 'Casa Forte' }, { id: 'M2', nome: 'Depósito Central' }, { id: 'M3', nome: 'Madeireira Pinheiro' }, { id: 'M4', nome: 'Construmais' }];
  var grupos2 = [{ id: 'GM1', nome: 'Cimento CP-II (todas as marcas)' }, { id: 'GM2', nome: 'Verniz brilhante' }];
  function it2(id, nome, dosagem, qtd, un, grupo) {
    return { id: id, nome: nome, dosagem: dosagem, qtd: qtd, unidade: un, grupo_id: grupo, generico: false, nome_original: null, colecao_id: 'C2' };
  }
  var itens2 = [
    it2('J1', 'Cimento Forte', 'CP-II', 25, 'kg', 'GM1'), it2('J2', 'Cimento Forte', 'CP-II', 50, 'kg', 'GM1'),
    it2('J3', 'Cimento Sul', 'CP-II', 50, 'kg', 'GM1'),
    it2('J4', 'Verniz Marítimo', 'Brilhante', 0.9, 'litro', 'GM2'), it2('J5', 'Verniz Marítimo', 'Brilhante', 3.6, 'litro', 'GM2'),
    it2('J6', 'Verniz Naval', 'Brilhante', 0.9, 'litro', 'GM2'), it2('J7', 'Verniz Naval', 'Brilhante', 3.6, 'litro', 'GM2'),
    it2('J8', 'Parafuso Chipboard', '4,5x40', 100, 'unidade', null), it2('J9', 'Parafuso Chipboard', '4,5x40', 500, 'unidade', null),
    it2('J10', 'Cola de Madeira PVA', '', 1, 'kg', null), it2('J11', 'Cola de Madeira PVA', '', 5, 'kg', null),
    it2('J12', 'Chapa MDF', '15 mm', 5.04, 'm2', null)
  ];
  lojas2.forEach(function (x) { x.colecao_id = 'C2'; });
  grupos2.forEach(function (x) { x.colecao_id = 'C2'; });
  var ref2 = { J1: 0.86, J2: 0.78, J3: 0.74, J4: 57.8, J5: 52.8, J6: 67.8, J7: 59.7, J8: 0.14, J9: 0.105, J10: 24, J11: 19.6, J12: 37.5 };
  var fator2 = { M1: 0.99, M2: 1.07, M3: 1.0, M4: 1.05 };
  Object.keys(ref2).forEach(function (id, ix) {
    var q = itens2.filter(function (i) { return i.id === id; })[0].qtd;
    Object.keys(fator2).forEach(function (lj, jx) {
      var base = ref2[id] * q * fator2[lj] * (1 + 0.14 * Math.sin(ix * 2.1 + jx * 1.7 + 0.5));
      [[95, 1.06], [45, 1.03], [8, 1]].forEach(function (par) { seq++; precos.push({ item_id: id, loja_id: lj, valor: Math.round(base * par[1] * 100) / 100, status: 'ok', lancado_em: ha(par[0], seq % 7), lancado_por: 'U-DEMO', fonte: 'manual', qtd_promo: null, valor_promo: null, n: seq }); });
    });
  });
  function atual2(item, loja) { var r = precos.filter(function (p) { return p.item_id === item && p.loja_id === loja; }); return r[r.length - 1]; }
  atual2('J9', 'M3').status = 'sem_estoque'; atual2('J9', 'M3').valor = null;
  var q1 = atual2('J11', 'M1'); q1.qtd_promo = 2; q1.valor_promo = Math.round(q1.valor * 0.9 * 100) / 100;
  var q2 = atual2('J12', 'M4'); q2.valor = Math.round(q2.valor * 1.45 * 100) / 100; // fora da curva
  var q3 = atual2('J6', 'M2'); precos.filter(function (p) { return p.item_id === 'J6' && p.loja_id === 'M2'; }).forEach(function (p, i) { p.lancado_em = ha([200, 150, 110][i]); }); // desatualizado
  itens = itens.concat(itens2); lojas = lojas.concat(lojas2); grupos = grupos.concat(grupos2);

  var db = { colecoes: colecoes, lojas: lojas, grupos: grupos, itens: itens, precos: precos, perfis: [{ user_id: 'U-DEMO', papel: 'chave', email: 'demonstracao@exemplo.com' }] };

  function resp(code, obj) {
    return Promise.resolve(new Response(obj === null || obj === undefined ? null : JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json' } }));
  }
  function filtro(rows, q) { // filtros do PostgREST usados pelo app: id=eq/in, item_id=eq
    var f = q.get('id'), fi = q.get('item_id');
    if (f) { if (f.indexOf('eq.') === 0) rows = rows.filter(function (r) { return r.id === f.slice(3); });
      else if (f.indexOf('in.') === 0) { var ids = (f.match(/"([^"]*)"/g) || []).map(function (x) { return x.replace(/"/g, ''); }); rows = rows.filter(function (r) { return ids.indexOf(r.id) >= 0; }); } }
    if (fi) rows = rows.filter(function (r) { return r.item_id === fi.replace('eq.', ''); });
    return rows;
  }
  function ordenar(rows, ord) {
    if (!ord) return rows;
    var cs = ord.split(',').map(function (c) { var p = c.split('.'); return { k: p[0], d: p[1] === 'desc' ? -1 : 1 }; });
    return rows.slice().sort(function (a, b) {
      for (var i = 0; i < cs.length; i++) { var x = a[cs[i].k], y = b[cs[i].k]; if (x < y) return -cs[i].d; if (x > y) return cs[i].d; } return 0;
    });
  }

  var fetchReal = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    url = String(url);
    if (url.indexOf(URL_DEMO) !== 0) return fetchReal(url, opts);
    opts = opts || {};
    var u = new window.URL(url), q = u.searchParams, metodo = (opts.method || 'GET').toUpperCase();
    if (u.pathname.indexOf('/auth/v1/') === 0) return resp(200, {});
    var tab = u.pathname.split('/').pop();
    var corpo = opts.body ? JSON.parse(opts.body) : null;
    if (metodo === 'GET') {
      var rows;
      if (tab === 'precos_atuais') {
        var best = {}; db.precos.forEach(function (p) { var k = p.item_id + '|' + p.loja_id; if (!best[k] || best[k].lancado_em < p.lancado_em || (best[k].lancado_em === p.lancado_em && best[k].n <= p.n)) best[k] = p; });
        rows = Object.keys(best).map(function (k) { return best[k]; });
      } else if (tab === 'perfis') rows = db.perfis; else rows = db[tab];
      if (!rows) return resp(404, {});
      rows = ordenar(filtro(rows, q), q.get('order'));
      var off = Number(q.get('offset') || 0), lim = q.get('limit') ? Number(q.get('limit')) : rows.length;
      return resp(200, rows.slice(off, off + lim));
    }
    if (metodo === 'POST') {
      var lista = Array.isArray(corpo) ? corpo : [corpo], novos = [];
      lista.forEach(function (r) {
        seq++;
        if (tab === 'precos') { r = Object.assign({ n: seq, lancado_em: new Date().toISOString() }, r); }
        else { r = Object.assign({ id: tab.charAt(0).toUpperCase() + (seq + 100) }, r); if (tab === 'itens') r = Object.assign({ unidade: 'comprimido', grupo_id: null, nome_original: null }, r); if (tab === 'colecoes') r = Object.assign({ criado_em: new Date().toISOString(), rotulos: {} }, r); }
        db[tab].push(r); novos.push(r);
      });
      return resp(201, novos);
    }
    if (metodo === 'PATCH') { filtro(db[tab], q).forEach(function (r) { Object.assign(r, corpo); }); return resp(204); }
    if (metodo === 'DELETE') {
      var rm = filtro(db[tab], q); db[tab] = db[tab].filter(function (r) { return rm.indexOf(r) < 0; });
      if (tab === 'colecoes') {
        var cids = rm.map(function (c) { return c.id; });
        var iids = db.itens.filter(function (i) { return cids.indexOf(i.colecao_id) >= 0; }).map(function (i) { return i.id; });
        db.precos = db.precos.filter(function (p) { return iids.indexOf(p.item_id) < 0; });
        ['itens', 'grupos', 'lojas'].forEach(function (k) { db[k] = db[k].filter(function (r) { return cids.indexOf(r.colecao_id) < 0; }); });
      }
      if (tab === 'grupos') db.itens.forEach(function (i) { if (rm.some(function (g) { return g.id === i.grupo_id; })) i.grupo_id = null; });
      return resp(204);
    }
    return resp(405, {});
  };
})();
