/* Área de gestão: turmas, partidas do dia e publicação do ranking. */
/*__FILTRO__*/
const TOKEN_KEY = 'gta-glicerio-gestao-token';
let token = null;
try { token = sessionStorage.getItem(TOKEN_KEY); } catch (e) { /* sem armazenamento */ }
let painel = { turmas: [], dias: [], publicacoes: [] };
let atual = { ranking: [], publicacoes: [] };

async function api(acao, dados = {}) {
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ acao, ...dados })
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && acao !== 'entrar') { logout(data.erro); throw new Error(data.erro); }
  if (!res.ok) throw new Error(data.erro || 'Algo deu errado. Tente de novo.');
  return data;
}

function setMsg(id, text, kind) {
  const el = $(id);
  el.textContent = text || '';
  el.classList.toggle('is-error', kind === 'error');
  el.classList.toggle('is-ok', kind === 'ok');
}

function showView(name) {
  $('v-login').hidden = name !== 'login';
  $('v-app').hidden = name !== 'app';
  $('g-logout').hidden = name !== 'app';
}

function logout(reason) {
  token = null;
  try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* ok */ }
  showView('login');
  setMsg('login-msg', reason || '', reason ? 'error' : null);
  $('login-pwd').value = '';
  $('login-pwd').focus();
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const senha = $('login-pwd').value;
  if (!senha) { setMsg('login-msg', 'Digite a senha.', 'error'); return; }
  setMsg('login-msg', 'Entrando…');
  try {
    const data = await api('entrar', { senha });
    token = data.token;
    try { sessionStorage.setItem(TOKEN_KEY, token); } catch (e) { /* ok */ }
    setMsg('login-msg', '');
    await start();
  } catch (e) {
    setMsg('login-msg', e.message, 'error');
    $('login-pwd').select();
  }
});
$('g-logout').addEventListener('click', () => logout());

/* --- Abas --- */
const TABS = ['partidas', 'estatisticas', 'turmas', 'publicados', 'palavras'];
function selectTab(name) {
  TABS.forEach(t => {
    $(`tab-${t}`).setAttribute('aria-selected', String(t === name));
    $(`p-${t}`).hidden = t !== name;
  });
  setMsg('app-msg', '');
}
TABS.forEach(t => $(`tab-${t}`).addEventListener('click', () => selectTab(t)));

async function loadPainel() {
  painel = await api('painel');
  renderTurmas();
  renderPublicados();
  renderPalavras();
  renderFiltros();
  renderStatFiltros();
}

/* --- Turmas --- */
function renderTurmas() {
  const list = painel.turmas;
  $('t-table').hidden = !list.length;
  $('t-empty').hidden = list.length > 0;
  $('t-body').innerHTML = list.map(t => `<tr>
    <td class="name" data-label="Turma">${escapeHtml(t.nome)}</td>
    <td data-label="Situação">${t.ativa ? 'Ativa · aparece no jogo' : 'Arquivada'}</td>
    <td class="num" data-label="Partidas">${t.partidas}</td>
    <td class="actions"><button type="button" class="link-btn" data-toggle="${t.id}" data-ativa="${t.ativa ? 0 : 1}">${t.ativa ? 'Arquivar' : 'Reativar'}</button>${t.partidas ? '' : `<button type="button" class="link-btn" data-del-turma="${t.id}">Excluir</button>`}</td>
  </tr>`).join('');
}

$('t-form').addEventListener('submit', async event => {
  event.preventDefault();
  const nome = $('t-nome').value.trim().replace(/\s+/g, ' ');
  const problem = !nome ? 'Digite o nome da turma.' : classProblem(nome);
  if (problem) { setMsg('t-msg', problem, 'error'); $('t-nome').focus(); return; }
  try {
    await api('criarTurma', { nome });
    $('t-nome').value = '';
    setMsg('t-msg', `Turma “${nome}” criada. Ela já aparece na tela de identificação do jogo.`, 'ok');
    await loadPainel();
  } catch (e) { setMsg('t-msg', e.message, 'error'); }
});

$('t-body').addEventListener('click', async event => {
  const toggle = event.target.closest('[data-toggle]'), del = event.target.closest('[data-del-turma]');
  try {
    if (toggle) await api('turmaAtiva', { id: Number(toggle.dataset.toggle), ativa: toggle.dataset.ativa === '1' });
    if (del) {
      const t = painel.turmas.find(x => x.id === Number(del.dataset.delTurma));
      if (!confirm(`Excluir a turma “${t.nome}”?`)) return;
      await api('excluirTurma', { id: t.id });
    }
    if (toggle || del) await loadPainel();
  } catch (e) { setMsg('t-msg', e.message, 'error'); }
});

/* --- Palavras proibidas (lista extra, só no servidor) --- */
function renderPalavras() {
  const list = painel.palavras || [];
  $('w-table').hidden = !list.length;
  $('w-empty').hidden = list.length > 0;
  $('w-body').innerHTML = list.map(w => `<tr>
    <td class="name" data-label="Palavra">${escapeHtml(w.palavra)}</td>
    <td data-label="Como bloqueia">${w.dentro ? 'Também dentro de outras palavras' : 'Só a palavra inteira'}</td>
    <td class="actions"><button type="button" class="link-btn" data-del-palavra="${w.id}">Remover</button></td>
  </tr>`).join('');
}

/** Lista fixa do filtro (a mesma do jogo), em ordem alfabética */
function renderFixedWords() {
  const sorted = list => [...new Set(list)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const words = sorted(BLOCKED_WORDS), roots = sorted(BLOCKED_ROOTS);
  const chips = list => list.map(w => `<span>${escapeHtml(w)}</span>`).join('');
  $('w-fixed-words').innerHTML = chips(words);
  $('w-fixed-roots').innerHTML = chips(roots);
  $('w-fixed-count').textContent = `${words.length + roots.length} termos`;
}
renderFixedWords();

$('w-form').addEventListener('submit', async event => {
  event.preventDefault();
  const palavra = $('w-palavra').value.trim().replace(/\s+/g, ' ');
  if (!palavra) { setMsg('w-msg', 'Digite a palavra.', 'error'); $('w-palavra').focus(); return; }
  try {
    await api('adicionarPalavra', { palavra, dentro: $('w-dentro').checked });
    $('w-palavra').value = '';
    $('w-dentro').checked = false;
    setMsg('w-msg', `“${palavra}” adicionada. Já vale para novos nomes e turmas.`, 'ok');
    await loadPainel();
  } catch (e) { setMsg('w-msg', e.message, 'error'); }
});

$('w-body').addEventListener('click', async event => {
  const del = event.target.closest('[data-del-palavra]');
  if (!del) return;
  const w = (painel.palavras || []).find(x => x.id === Number(del.dataset.delPalavra));
  if (!confirm(`Remover “${w.palavra}” da lista?`)) return;
  try { await api('removerPalavra', { id: w.id }); await loadPainel(); setMsg('w-msg', `“${w.palavra}” removida.`, 'ok'); }
  catch (e) { setMsg('w-msg', e.message, 'error'); }
});

/* --- Partidas e publicação --- */
function renderFiltros() {
  const turma = $('m-turma').value;
  // 1) Turma
  $('m-turma').innerHTML = painel.turmas.map(t => `<option value="${t.id}">${escapeHtml(t.nome)}${t.ativa ? '' : ' (arquivada)'}</option>`).join('') +
    '<option value="todas">Todas as turmas</option><option value="sem">Sem turma</option>';
  if ([...$('m-turma').options].some(o => o.value === turma)) $('m-turma').value = turma;
  renderDias();
}
/** 2) Datas com partidas na turma escolhida, da mais recente para a mais antiga */
function renderDias() {
  const turma = $('m-turma').value, dia = $('m-dia').value;
  const id = turma === 'todas' ? null : turma === 'sem' ? 0 : Number(turma);
  const dias = id === null ? painel.dias : (painel.diasTurma || []).filter(d => Number(d.turma_id) === id);
  const total = dias.reduce((n, d) => n + d.partidas, 0);
  const plural = n => `${n} partida${n === 1 ? '' : 's'}`;
  $('m-dia').innerHTML = dias.length
    ? dias.map(d => `<option value="${d.dia}">${fmtDay(d.dia, false)} · ${plural(d.partidas)}</option>`).join('') +
      `<option value="todas">Todas as datas · ${plural(total)}</option>`
    : '<option value="">Sem partidas ainda</option>';
  if (dia === 'todas' ? dias.length : dias.some(d => d.dia === dia)) $('m-dia').value = dia;
  loadPartidas();
}

async function loadPartidas() {
  const dia = $('m-dia').value;
  if (!dia) {
    $('m-table').hidden = true; $('m-pub').hidden = true; $('m-export').hidden = true;
    $('m-empty').hidden = false;
    $('m-empty').textContent = 'Nenhuma partida desta turma ainda. Os resultados chegam aqui quando os alunos concluem a jornada.';
    return;
  }
  try {
    atual = await api('partidas', { dia, turma: $('m-turma').value, incluirTeste: $('m-teste').checked });
  } catch (e) { setMsg('app-msg', e.message, 'error'); return; }
  const rows = atual.ranking;
  $('m-table').hidden = !rows.length;
  $('m-export').hidden = !rows.length;
  $('m-empty').hidden = rows.length > 0;
  $('m-empty').textContent = 'Nenhuma partida nesta seleção.';
  $('m-body').innerHTML = rows.map(r => `<tr class="${r.pos <= 3 ? 'is-top' : ''}">
    <td class="pos" data-label="Posição">${r.pos}º</td>
    <td class="name" data-label="Participante">${escapeHtml(r.nome)}${r.teste ? '<span class="tag">teste</span>' : ''}</td>
    <td data-label="Turma">${escapeHtml(r.turma || (r.turma_texto ? `${r.turma_texto} (não cadastrada)` : 'Sem turma'))}</td>
    <td class="num grade-cell" data-label="Pontos">${r.pontos}</td>
    <td class="num" data-label="Nota">${fmtGrade(r.nota)}</td>
    <td class="num" data-label="Erros">${r.erros}</td>
    <td class="num" data-label="Dicas">${r.dicas}</td>
    <td class="num" data-label="Tempo">${fmtTime(r.tempo_ms)}</td>
    <td class="num" data-label="Partidas">${r.partidas}</td>
    <td class="actions"><button type="button" class="link-btn" data-del="${r.id}" data-nome="${escapeHtml(r.nome)}">Excluir partida</button></td>
  </tr>`).join('');
  renderPubBox(rows.length);
}

function renderPubBox(count) {
  const turma = $('m-turma').value;
  const box = $('m-pub');
  if (turma === 'sem') {
    box.hidden = false;
    $('m-pub-text').textContent = 'Para publicar, escolha “Todas as turmas” ou uma turma cadastrada.';
    $('m-publish').hidden = true; $('m-unpublish').hidden = true;
    return;
  }
  const turmaId = turma === 'todas' ? null : Number(turma);
  const pub = atual.publicacoes.find(p => (p.turma_id || null) === turmaId);
  const escopo = turmaId ? `da turma ${painel.turmas.find(t => t.id === turmaId)?.nome}` : 'de todas as turmas';
  const quando = $('m-dia').value === 'todas' ? 'de todas as datas' : 'deste dia';
  box.hidden = false;
  $('m-publish').hidden = !count;
  $('m-publish').textContent = pub ? 'Atualizar publicação' : 'Publicar ranking';
  $('m-unpublish').hidden = !pub;
  $('m-unpublish').dataset.id = pub ? pub.id : '';
  $('m-pub-text').textContent = pub
    ? `Ranking ${escopo} ${quando === 'deste dia' ? '' : quando + ' '}publicado em ${fmtStamp(pub.publicada_em)}. Partidas novas só entram quando você atualizar a publicação.`
    : count ? `O ranking ${escopo} ${quando} ainda não foi publicado. Os alunos só veem depois da publicação.` : 'Sem partidas para publicar.';
}

/** Baixa o ranking da seleção atual como CSV (abre no Excel e no Google Planilhas) */
function exportCsv() {
  const rows = atual.ranking;
  if (!rows.length) return;
  const turmaSel = $('m-turma'), diaSel = $('m-dia');
  const cell = v => { const t = String(v ?? ''); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['Posição', 'Participante', 'Turma', 'Pontos', 'Nota', 'Estrelas', 'Tentativas incorretas', 'Dicas', 'Missões puladas', 'Tempo', 'Partidas', 'Última partida'];
  const lines = rows.map(r => [r.pos, r.nome, r.turma || r.turma_texto || 'Sem turma', r.pontos, fmtGrade(r.nota), r.estrelas, r.erros, r.dicas, r.pulados,
    fmtTime(r.tempo_ms), r.partidas, new Date(r.jogado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })].map(cell).join(';'));
  const nome = `ranking-${turmaSel.options[turmaSel.selectedIndex].text}-${diaSel.value === 'todas' ? 'todas-as-datas' : diaSel.value}`
    .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]+/g, '-');
  const blob = new Blob(['\ufeff' + [head.join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${nome}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('m-export-csv').addEventListener('click', exportCsv);

/** Abre o ranking da seleção numa página de impressão: no diálogo, "Salvar como PDF" */
function exportPdf() {
  const rows = atual.ranking;
  if (!rows.length) return;
  const turmaSel = $('m-turma'), diaSel = $('m-dia');
  const turma = turmaSel.options[turmaSel.selectedIndex].text;
  const quando = diaSel.value === 'todas' ? 'Todas as datas' : fmtDay(diaSel.value, false);
  const gerado = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const body = rows.map(r => `<tr><td>${r.pos}º</td><td class="n">${escapeHtml(r.nome)}</td><td>${escapeHtml(r.turma || r.turma_texto || 'Sem turma')}</td>
    <td class="r b">${r.pontos}</td><td class="r">${fmtGrade(r.nota)}</td><td>${'★'.repeat(r.estrelas)}${'☆'.repeat(5 - r.estrelas)}</td>
    <td class="r">${r.erros}</td><td class="r">${r.dicas}</td><td class="r">${r.pulados}</td><td class="r">${fmtTime(r.tempo_ms)}</td></tr>`).join('');
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Ranking · ${escapeHtml(turma)} · ${escapeHtml(quando)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  body { font: 10.5pt/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1b1424; margin: 0; }
  h1 { font-size: 18pt; margin: 0 0 2pt; } .meta { margin: 0 0 10pt; color: #5b5266; font-size: 9.5pt; }
  table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
  th { text-align: left; font-size: 8pt; text-transform: uppercase; letter-spacing: .06em; color: #5b5266; border-bottom: 1.5pt solid #1b1424; padding: 4pt; }
  td { padding: 4pt; border-bottom: .5pt solid #d8d2de; } td.r, th.r { text-align: right; font-variant-numeric: tabular-nums; }
  td.n, td.b { font-weight: 600; } tr:nth-child(-n+3) td:first-child { font-weight: 700; }
  .foot { margin-top: 10pt; font-size: 8.5pt; color: #5b5266; }
</style></head><body>
<h1>GTA · Edição Porto Alegre · Ranking</h1>
<p class="meta">Turma: <b>${escapeHtml(turma)}</b> · Data: <b>${escapeHtml(quando)}</b> · ${rows.length} participante${rows.length === 1 ? '' : 's'} · gerado em ${gerado}</p>
<table><thead><tr><th>Pos.</th><th>Participante</th><th>Turma</th><th class="r">Pontos</th><th class="r">Nota</th><th>Nível</th><th class="r">Erros</th><th class="r">Dicas</th><th class="r">Puladas</th><th class="r">Tempo</th></tr></thead>
<tbody>${body}</tbody></table>
<p class="foot">Vale a última tentativa de cada participante. Empate: menos tentativas incorretas e, depois, menos tempo.</p>
<script>addEventListener('load', () => setTimeout(() => print(), 300));<\/script>
</body></html>`;
  const w = window.open('', '_blank');
  if (!w) { setMsg('app-msg', 'O navegador bloqueou a nova janela. Permita pop-ups para esta página e tente de novo.', 'error'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}
$('m-export-pdf').addEventListener('click', exportPdf);

$('m-turma').addEventListener('change', renderDias);
['m-dia', 'm-teste'].forEach(id => $(id).addEventListener('change', loadPartidas));

$('m-publish').addEventListener('click', async () => {
  const turma = $('m-turma').value;
  try {
    const { publicacao } = await api('publicar', { dia: $('m-dia').value, turmaId: turma === 'todas' ? null : Number(turma), incluirTeste: $('m-teste').checked });
    setMsg('app-msg', `Ranking publicado com ${publicacao.total} participante${publicacao.total === 1 ? '' : 's'}.`, 'ok');
    await loadPainel();
  } catch (e) { setMsg('app-msg', e.message, 'error'); }
});

$('m-unpublish').addEventListener('click', async () => {
  if (!confirm('Despublicar este ranking? Os alunos deixam de vê-lo.')) return;
  try {
    await api('despublicar', { id: Number($('m-unpublish').dataset.id) });
    setMsg('app-msg', 'Ranking despublicado.', 'ok');
    await loadPainel();
  } catch (e) { setMsg('app-msg', e.message, 'error'); }
});

$('m-body').addEventListener('click', async event => {
  const btn = event.target.closest('[data-del]');
  if (!btn) return;
  if (!confirm(`Excluir esta partida de ${btn.dataset.nome}? Se houver outra partida, a tentativa anterior assume o lugar.`)) return;
  try {
    await api('excluirPartida', { id: btn.dataset.del });
    setMsg('app-msg', 'Partida excluída. Se o ranking já estava publicado, atualize a publicação.', 'ok');
    await loadPainel();
  } catch (e) { setMsg('app-msg', e.message, 'error'); }
});

/* --- Estatísticas --- */
const MISSAO_NOME = { 1: 'Mercado Público', 2: 'Parque Redenção', 3: 'Beira-Rio', 4: 'Usina do Gasômetro', 5: 'Arena do Grêmio', 6: 'Aeroporto' };
const num = (v, d = 1) => v == null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = v => v == null ? '—' : `${Math.round(v * 100)}%`;
const tempo = ms => ms == null ? '—' : fmtTime(ms);

function renderStatFiltros() {
  const turma = $('s-turma').value;
  $('s-turma').innerHTML = painel.turmas.map(t => `<option value="${t.id}">${escapeHtml(t.nome)}${t.ativa ? '' : ' (arquivada)'}</option>`).join('') +
    '<option value="todas">Todas as turmas</option>';
  $('s-turma').value = [...$('s-turma').options].some(o => o.value === turma) ? turma : 'todas';
  renderStatDias();
}
function renderStatDias() {
  const turma = $('s-turma').value, dia = $('s-dia').value;
  const dias = turma === 'todas' ? painel.dias : (painel.diasTurma || []).filter(d => Number(d.turma_id) === Number(turma));
  $('s-dia').innerHTML = '<option value="todas">Todas as datas</option>' + dias.map(d => `<option value="${d.dia}">${fmtDay(d.dia, false)}</option>`).join('');
  if (dias.some(d => d.dia === dia)) $('s-dia').value = dia;
  loadStats();
}

async function loadStats() {
  let st;
  try { st = await api('estatisticas', { turma: $('s-turma').value, dia: $('s-dia').value, incluirTeste: $('s-teste').checked }); }
  catch (e) { setMsg('app-msg', e.message, 'error'); return; }
  const has = st.partidas > 0;
  $('s-empty').hidden = has;
  ['s-grid', 's-stars'].forEach(id => { if (!has) $(id).innerHTML = ''; });
  $('s-table').hidden = $('s-m-title').hidden = $('s-e-title').hidden = !has;
  $('s-meta').textContent = has ? `${st.partidas} partida${st.partidas === 1 ? '' : 's'} de ${st.alunos} aluno${st.alunos === 1 ? '' : 's'}. Aqui entram todas as tentativas, não só a última.` : '';
  $('s-m-note').textContent = '';
  if (!has) return;
  const card = (label, value, sub) => `<div class="stat"><span class="stat__label">${label}</span><span class="stat__value">${value}</span>${sub ? `<span class="stat__sub">${sub}</span>` : ''}</div>`;
  $('s-grid').innerHTML = [
    card('Tempo médio', tempo(st.tempoMedia), `mediana ${tempo(st.tempoMediana)}`),
    card('Tentativas incorretas', num(st.errosMedia), 'média por partida'),
    card('Dicas', num(st.dicasMedia), 'média por partida'),
    card('Missões puladas', num(st.puladosMedia), `${pct(st.semPular)} não pularam nenhuma`),
    card('Pontos', num(st.pontosMedia, 0), 'média de 600'),
    card('Nota', num(st.notaMedia), 'média de 10')
  ].join('');
  const det = st.missoes.filter(m => m.partidas);
  const worst = det.length ? det.reduce((a, b) => (b.errosMedia > a.errosMedia ? b : a)).n : null;
  $('s-table').hidden = $('s-m-title').hidden = !det.length;
  const semEtapas = det.some(m => m.comEtapas < m.partidas), semTempo = det.some(m => m.comTempo < m.partidas);
  $('s-m-note').textContent = !det.length
    ? 'As partidas desta seleção são de antes do detalhamento por missão, que começou em 30/11/2026. As próximas já entram aqui.'
    : `Baseado em ${det[0].partidas} partida${det[0].partidas === 1 ? '' : 's'} com detalhe por missão (registrado a partir de 30/11/2026).` +
      (semEtapas || semTempo ? ' Fórmula, resposta e tempo só aparecem nas partidas jogadas depois dessa atualização.' : '');
  $('s-body').innerHTML = det.map(m => `<tr class="${m.n === worst ? 'is-worst' : ''}">
    <td class="name" data-label="Missão">${MISSAO_NOME[m.n]}</td>
    <td class="num" data-label="Erros por partida">${num(m.errosMedia)}</td>
    <td class="num" data-label="Na fórmula">${m.comEtapas ? num(m.formulaMedia) : '—'}</td>
    <td class="num" data-label="Na resposta">${m.comEtapas ? num(m.respostaMedia) : '—'}</td>
    <td class="num" data-label="De primeira">${pct(m.semErro)}</td>
    <td class="num" data-label="Pediram dica">${pct(m.dica)}</td>
    <td class="num" data-label="Pularam">${pct(m.pulou)}</td>
    <td class="num" data-label="Tempo (mediana)">${tempo(m.tempoMediana)}</td>
  </tr>`).join('');
  const max = Math.max(1, ...st.estrelas.map(e => e.partidas));
  $('s-stars').innerHTML = st.estrelas.map(e => `<div class="stat-bar"><span>${e.estrelas ? '★'.repeat(e.estrelas) : 'sem estrelas'}</span>
    <span class="stat-bar__track"><span class="stat-bar__fill" style="width:${(e.partidas / max) * 100}%"></span></span><span class="num">${e.partidas}</span></div>`).join('');
}
$('s-turma').addEventListener('change', renderStatDias);
['s-dia', 's-teste'].forEach(id => $(id).addEventListener('change', loadStats));

/* --- Publicados --- */
function renderPublicados() {
  const list = painel.publicacoes;
  $('u-table').hidden = !list.length;
  $('u-empty').hidden = list.length > 0;
  $('u-body').innerHTML = list.map(p => {
    const q = new URLSearchParams({ dia: p.dia || 'todas', ...(p.turma_nome ? { turma: p.turma_nome } : {}) });
    return `<tr>
      <td class="name" data-label="Data">${p.dia ? fmtDay(p.dia, false) : 'Todas as datas'}</td>
      <td data-label="Turma">${escapeHtml(p.turma_nome || 'Todas as turmas')}</td>
      <td class="num" data-label="Participantes">${p.total}</td>
      <td data-label="Publicado em">${fmtStamp(p.publicada_em)}</td>
      <td class="actions"><a class="link-btn" href="/ranking?${q}" target="_blank" rel="noopener">Ver</a><button type="button" class="link-btn" data-unpub="${p.id}">Despublicar</button></td>
    </tr>`;
  }).join('');
}

$('u-body').addEventListener('click', async event => {
  const btn = event.target.closest('[data-unpub]');
  if (!btn || !confirm('Despublicar este ranking? Os alunos deixam de vê-lo.')) return;
  try {
    await api('despublicar', { id: Number(btn.dataset.unpub) });
    setMsg('app-msg', 'Ranking despublicado.', 'ok');
    await loadPainel();
  } catch (e) { setMsg('app-msg', e.message, 'error'); }
});

async function start() {
  showView('app');
  selectTab('partidas');
  try { await loadPainel(); } catch (e) { if (token) setMsg('app-msg', e.message, 'error'); }
}

if (token) start(); else logout();
