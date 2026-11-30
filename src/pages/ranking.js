/* Ranking público: lê as publicações feitas na gestão. */
let pubs = [];
const params = new URLSearchParams(location.search);

function rowHtml(e) {
  return `<tr class="${e.pos <= 3 ? 'is-top' : ''}">
    <td class="pos" data-label="Posição">${e.pos}º</td>
    <td class="name" data-label="Participante">${escapeHtml(e.nome)}</td>
    <td data-label="Turma">${escapeHtml(e.turma || 'Sem turma')}</td>
    <td class="num grade-cell" data-label="Pontos">${e.pontos ?? 0}</td>
    <td data-label="Nível"><span class="star-text" aria-label="${e.estrelas ?? 0} de 5 estrelas">${'★'.repeat(e.estrelas ?? 0)}${'☆'.repeat(5 - (e.estrelas ?? 0))}</span>${e.pulados ? ` <span class="tag">${e.pulados} pulada${e.pulados > 1 ? 's' : ''}</span>` : ''}</td>
    <td class="num" data-label="Tentativas incorretas">${e.erros}</td>
    <td class="num" data-label="Dicas">${e.dicas}</td>
    <td class="num" data-label="Tempo">${fmtTime(e.tempoMs)}</td>
  </tr>`;
}

const byName = (a, b) => a.localeCompare(b, 'pt-BR', { numeric: true });
/** Todas as turmas que aparecem em alguma publicação (própria ou dentro da geral) */
function turmaOptions() {
  const names = new Set();
  pubs.forEach(p => { if (p.turma) names.add(p.turma.nome); else p.entradas.forEach(e => names.add(e.turma || 'Sem turma')); });
  const opts = [...names].sort(byName).map(n => ({ value: n, label: n }));
  if (pubs.some(p => !p.turma)) opts.push({ value: '', label: 'Todas as turmas' });
  return opts;
}
/** Datas com ranking para a turma escolhida, da mais recente para a mais antiga */
function dayOptions(turma) {
  const days = [...new Set(pubs.map(p => p.dia))].filter(d => d !== 'todas').sort().reverse();
  if (pubs.some(p => p.dia === 'todas')) days.push('todas');   // "Todas as datas" por último
  return days.filter(d => { const e = entriesFor(d, turma); return e && e.entradas.length; });
}

function entriesFor(day, turma) {
  const list = pubs.filter(p => p.dia === day);
  if (!turma) { const g = list.find(p => !p.turma); return g ? { pub: g, entradas: g.entradas } : null; }
  const own = list.find(p => p.turma && p.turma.nome === turma);
  if (own) return { pub: own, entradas: own.entradas };
  const g = list.find(p => !p.turma);
  if (!g) return null;
  const entradas = g.entradas.filter(e => (e.turma || 'Sem turma') === turma).map((e, i) => ({ ...e, pos: i + 1 }));
  return { pub: g, entradas };
}

function renderTurmas() {
  const opts = turmaOptions();
  const keep = params.get('turma') ?? (pubs.find(p => p.turma) || {}).turma?.nome ?? opts[0].value;
  $('f-turma').innerHTML = opts.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('');
  $('f-turma').value = opts.some(o => o.value === keep) ? keep : opts[0].value;
}
function renderDias() {
  const days = dayOptions($('f-turma').value), keep = $('f-dia').value || params.get('dia');
  $('f-dia').innerHTML = days.map(d => `<option value="${d}">${d === 'todas' ? 'Todas as datas' : fmtDay(d)}</option>`).join('');
  if (days.includes(keep)) $('f-dia').value = keep;
}

function renderTable() {
  const day = $('f-dia').value, turma = $('f-turma').value;
  const data = day ? entriesFor(day, turma) : null;
  const rows = data ? data.entradas : [];
  $('r-body').innerHTML = rows.map(rowHtml).join('');
  $('r-table').hidden = !rows.length;
  $('r-empty').hidden = rows.length > 0;
  $('r-empty').textContent = 'Nenhum participante nesta seleção.';
  $('r-meta').textContent = data
    ? `${rows.length} participante${rows.length === 1 ? '' : 's'} · ${turma || 'todas as turmas'}${day === 'todas' ? ' · todas as datas' : ''} · publicado em ${fmtStamp(data.pub.publicadaEm)}`
    : '';
  const q = new URLSearchParams({ ...(turma ? { turma } : {}), ...(day ? { dia: day } : {}) });
  history.replaceState(null, '', `${location.pathname}?${q}`);
}

async function load() {
  try {
    const res = await fetch('/api/ranking', { headers: { Accept: 'application/json' } });
    const data = await res.json();
    if (!res.ok) throw new Error(data.erro);
    pubs = data.publicacoes || [];
  } catch (e) {
    $('r-meta').textContent = '';
    $('r-empty').hidden = false;
    $('r-empty').textContent = 'Não foi possível carregar o ranking agora. Tente de novo em instantes.';
    return;
  }
  const days = [...new Set(pubs.map(p => p.dia))];
  if (!days.length) {
    $('r-meta').textContent = '';
    $('r-empty').hidden = false;
    $('r-empty').textContent = 'Nenhum ranking foi publicado ainda. Assim que o professor publicar, ele aparece aqui.';
    return;
  }
  $('r-filters').hidden = false;
  renderTurmas();
  renderDias();
  renderTable();
}

$('f-turma').addEventListener('change', () => { $('f-dia').value = ''; renderDias(); renderTable(); });
$('f-dia').addEventListener('change', renderTable);
load();
