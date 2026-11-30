/* POST /api/admin: área de gestão (com senha).
   Corpo: { acao, ...dados }. Todas as ações, menos "entrar", pedem o token. */
import { sql, ensureSchema } from '../lib/db.js';
import { send, handle, fail, readBody, keyOf } from '../lib/http.js';
import { passwordMatches, issueToken, requireAdmin } from '../lib/auth.js';
import { classProblem, filterKey } from '../lib/filtro.js';
import { extraWords } from '../lib/palavras.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const toId = v => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw fail(400, 'Identificador inválido.'); return n; };
const toDay = v => { if (v === 'todas') return null; if (!DAY.test(String(v))) throw fail(400, 'Data inválida.'); return String(v); };   // null = todas as datas

/** Última partida de cada pessoa no dia (ou em todas as datas, com dia nulo) e na turma, já ordenada para o ranking. */
async function lastOfDay(dia, turma, incluirTeste) {
  const turmaFilter = turma === 'todas' ? sql``
    : turma === 'sem' ? sql`AND r.turma_id IS NULL`
    : sql`AND r.turma_id = ${toId(turma)}`;
  const rows = await sql`
    SELECT * FROM (
      SELECT DISTINCT ON (r.nome_chave, COALESCE(r.turma_id, 0))
        r.id, r.nome, r.turma_id, t.nome AS turma, r.turma_texto, r.pontos, r.estrelas, r.nota::float AS nota, r.conceito,
        r.tempo_ms, r.erros, r.dicas, r.pulados, r.teste, r.jogado_em,
        COUNT(*) OVER (PARTITION BY r.nome_chave, COALESCE(r.turma_id, 0)) AS partidas
      FROM resultados r LEFT JOIN turmas t ON t.id = r.turma_id
      WHERE ${dia ? sql`r.dia = ${dia}` : sql`true`} ${turmaFilter} ${incluirTeste ? sql`` : sql`AND NOT r.teste`}
      ORDER BY r.nome_chave, COALESCE(r.turma_id, 0), r.jogado_em DESC, r.id DESC   -- vale sempre a última tentativa
    ) ultimas
    ORDER BY pontos DESC, erros ASC, tempo_ms ASC, jogado_em ASC`;
  return rows.map((r, i) => ({ ...r, partidas: Number(r.partidas), pos: i + 1 }));
}

const avg = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
const median = list => {
  if (!list.length) return null;
  const v = [...list].sort((a, b) => a - b), m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const share = (list, test) => list.length ? list.filter(test).length / list.length : null;

const actions = {
  /** Levantamento das partidas: médias gerais e, por missão, erros, dicas, pulos e tempo. */
  async estatisticas(b) {
    const dia = toDay(b.dia || 'todas');
    const turma = b.turma || 'todas';
    const turmaFilter = turma === 'todas' ? sql`` : turma === 'sem' ? sql`AND turma_id IS NULL` : sql`AND turma_id = ${toId(turma)}`;
    const rows = await sql`
      SELECT nome_chave, pontos, estrelas, nota::float AS nota, tempo_ms, erros, dicas, pulados, detalhe, to_char(dia, 'YYYY-MM-DD') AS dia
      FROM resultados
      WHERE ${dia ? sql`dia = ${dia}` : sql`true`} ${turmaFilter} ${b.incluirTeste ? sql`` : sql`AND NOT teste`}`;
    const missoes = [1, 2, 3, 4, 5, 6].map(n => {
      const d = rows.map(r => r.detalhe && r.detalhe[n]).filter(Boolean);
      const jogou = d.filter(x => !x.pulou);
      const etapas = d.filter(x => x.formula != null);
      const tempos = d.filter(x => x.ms).map(x => x.ms);
      return {
        n, partidas: d.length,
        errosMedia: avg(d.map(x => x.erros)), semErro: share(d, x => !x.erros && !x.pulou),
        formulaMedia: avg(etapas.map(x => x.formula)), respostaMedia: avg(etapas.map(x => x.resposta)), comEtapas: etapas.length,
        dica: share(d, x => x.dica), pulou: share(d, x => x.pulou), jogaram: jogou.length,
        tempoMediana: median(tempos), comTempo: tempos.length
      };
    });
    return {
      partidas: rows.length,
      alunos: new Set(rows.map(r => r.nome_chave)).size,
      comDetalhe: rows.filter(r => r.detalhe).length,
      tempoMedia: avg(rows.map(r => r.tempo_ms)), tempoMediana: median(rows.map(r => r.tempo_ms)),
      errosMedia: avg(rows.map(r => r.erros)), dicasMedia: avg(rows.map(r => r.dicas)), puladosMedia: avg(rows.map(r => r.pulados)),
      semPular: share(rows, r => !r.pulados), pontosMedia: avg(rows.map(r => r.pontos)), notaMedia: avg(rows.map(r => r.nota)),
      estrelas: [5, 4, 3, 2, 1, 0].map(e => ({ estrelas: e, partidas: rows.filter(r => r.estrelas === e).length })),
      missoes
    };
  },

  async painel() {
    const turmas = await sql`
      SELECT t.id, t.nome, t.ativa, COUNT(r.id)::int AS partidas
      FROM turmas t LEFT JOIN resultados r ON r.turma_id = t.id
      GROUP BY t.id ORDER BY t.ativa DESC, t.nome`;
    const dias = await sql`
      SELECT to_char(dia, 'YYYY-MM-DD') AS dia, COUNT(*)::int AS partidas, COUNT(*) FILTER (WHERE teste)::int AS testes
      FROM resultados GROUP BY dia ORDER BY dia DESC LIMIT 120`;
    // Dias com partidas em cada turma (a gestão escolhe a turma primeiro, depois a data)
    const diasTurma = await sql`
      SELECT COALESCE(turma_id, 0) AS turma_id, to_char(dia, 'YYYY-MM-DD') AS dia, COUNT(*)::int AS partidas
      FROM resultados GROUP BY 1, dia ORDER BY dia DESC LIMIT 2000`;
    const publicacoes = await sql`
      SELECT id, to_char(dia, 'YYYY-MM-DD') AS dia, turma_id, turma_nome, jsonb_array_length(entradas)::int AS total, publicada_em
      FROM publicacoes ORDER BY turma_nome NULLS LAST, dia DESC NULLS FIRST`;
    const palavras = await sql`SELECT id, palavra, dentro FROM palavras_proibidas ORDER BY palavra`;
    return { turmas, dias, diasTurma, publicacoes, palavras };
  },

  async adicionarPalavra(b) {
    const palavra = String(b.palavra || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const chave = filterKey(palavra);
    if (chave.length < 2) throw fail(400, 'Digite uma palavra com pelo menos 2 letras.');
    const rows = await sql`
      INSERT INTO palavras_proibidas (palavra, chave, dentro) VALUES (${palavra}, ${chave}, ${Boolean(b.dentro)})
      ON CONFLICT (chave) DO NOTHING RETURNING id, palavra, dentro`;
    if (!rows.length) throw fail(409, `“${palavra}” já está na lista.`);
    return { palavra: rows[0] };
  },

  async removerPalavra(b) {
    await sql`DELETE FROM palavras_proibidas WHERE id = ${toId(b.id)}`;
    return { ok: true };
  },

  async criarTurma(b) {
    const nome = String(b.nome || '').trim().replace(/\s+/g, ' ').slice(0, 20);
    if (!nome) throw fail(400, 'Digite o nome da turma.');
    const msg = classProblem(nome, await extraWords());
    if (msg) throw fail(400, msg);
    const rows = await sql`INSERT INTO turmas (nome, chave) VALUES (${nome}, ${keyOf(nome).replace(/[^\p{L}\p{N}]/gu, '')}) ON CONFLICT (chave) DO NOTHING RETURNING id, nome`;
    if (!rows.length) throw fail(409, `A turma “${nome}” já existe.`);
    return { turma: rows[0] };
  },

  async turmaAtiva(b) {
    await sql`UPDATE turmas SET ativa = ${Boolean(b.ativa)} WHERE id = ${toId(b.id)}`;
    return { ok: true };
  },

  async excluirTurma(b) {
    const id = toId(b.id);
    const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM resultados WHERE turma_id = ${id}`;
    if (n > 0) throw fail(409, 'Essa turma já tem partidas. Arquive em vez de excluir.');
    await sql`DELETE FROM turmas WHERE id = ${id}`;
    return { ok: true };
  },

  async partidas(b) {
    const dia = toDay(b.dia);
    const ranking = await lastOfDay(dia, b.turma || 'todas', Boolean(b.incluirTeste));
    const pub = await sql`
      SELECT id, turma_id, publicada_em FROM publicacoes WHERE ${dia ? sql`dia = ${dia}` : sql`dia IS NULL`}`;
    return { ranking, publicacoes: pub };
  },

  async excluirPartida(b) {
    await sql`DELETE FROM resultados WHERE id = ${toId(b.id)}`;
    return { ok: true };
  },

  async publicar(b) {
    const dia = toDay(b.dia);
    const turmaId = b.turmaId ? toId(b.turmaId) : null;
    let turmaNome = null;
    if (turmaId) {
      const [t] = await sql`SELECT nome FROM turmas WHERE id = ${turmaId}`;
      if (!t) throw fail(404, 'Turma não encontrada.');
      turmaNome = t.nome;
    }
    const ranking = await lastOfDay(dia, turmaId || 'todas', Boolean(b.incluirTeste));
    if (!ranking.length) throw fail(400, dia ? 'Não há partidas para publicar nesse dia.' : 'Não há partidas para publicar.');
    const entradas = ranking.map(r => ({
      pos: r.pos, nome: r.nome, turma: r.turma || null, pontos: r.pontos, estrelas: r.estrelas,
      tempoMs: r.tempo_ms, erros: r.erros, dicas: r.dicas, pulados: r.pulados
    }));
    const [pub] = await sql`
      INSERT INTO publicacoes (dia, turma_id, turma_nome, entradas)
      VALUES (${dia}, ${turmaId}, ${turmaNome}, ${sql.json(entradas)})
      ON CONFLICT ((COALESCE(dia, DATE '2000-01-01')), (COALESCE(turma_id, 0))) DO UPDATE SET entradas = EXCLUDED.entradas, turma_nome = EXCLUDED.turma_nome, publicada_em = now()
      RETURNING id, publicada_em`;
    return { publicacao: { ...pub, total: entradas.length } };
  },

  async despublicar(b) {
    await sql`DELETE FROM publicacoes WHERE id = ${toId(b.id)}`;
    return { ok: true };
  }
};

export default handle(async (req, res) => {
  if (req.method !== 'POST') throw fail(405, 'Método não permitido.');
  const b = await readBody(req);
  if (b.acao === 'entrar') {
    if (!passwordMatches(String(b.senha || ''))) {
      await new Promise(r => setTimeout(r, 800));   // freia tentativas de adivinhar a senha
      throw fail(401, 'Senha incorreta.');
    }
    send(res, 200, { token: issueToken() });
    return;
  }
  requireAdmin(req);
  const action = actions[b.acao];
  if (!action) throw fail(400, 'Ação desconhecida.');
  await ensureSchema();
  send(res, 200, await action(b));
});
