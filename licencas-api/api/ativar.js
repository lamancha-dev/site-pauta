// API da PAUTA: controla em quantos computadores diferentes cada chave de licença
// está a ser usada. Os dados (quais chaves, quantos aparelhos) vivem num ficheiro
// JSON dentro deste mesmo repositório GitHub (site-pauta), lido e escrito através
// da API do GitHub — não há nenhuma base de dados nova a gerir.
//
// NUNCA recebe nem guarda dados de alunos, notas ou turmas — só o identificador
// da licença (vindo da própria chave assinada) e um identificador aleatório do
// computador, gerado pela PAUTA.

const REPO = 'lamancha-dev/site-pauta';
const CAMINHO = 'licencas-api/dados/licencas.json';

function ghHeaders() {
  return {
    Authorization: `Bearer ${process.env.PAUTA_GITHUB_TOKEN}`,
    'User-Agent': 'pauta-licencas-api',
    Accept: 'application/vnd.github+json',
  };
}

async function lerDados() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${CAMINHO}`, { headers: ghHeaders() });
  if (!r.ok) throw new Error('não foi possível ler os dados (' + r.status + ')');
  const j = await r.json();
  const dados = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
  return { dados, sha: j.sha };
}

async function gravarDados(dados, sha, mensagem) {
  const content = Buffer.from(JSON.stringify(dados, null, 2)).toString('base64');
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${CAMINHO}`, {
    method: 'PUT',
    headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: mensagem, content, sha }),
  });
  if (!r.ok) throw new Error('não foi possível gravar os dados (' + r.status + ')');
}

async function abrirAviso(id, limite) {
  await fetch(`https://api.github.com/repos/${REPO}/issues`, {
    method: 'POST',
    headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: `Licença ${id}: mais de ${limite} computadores`,
      body:
        `A chave de licença com identificador \`${id}\` foi usada em mais de ${limite} computadores diferentes.\n\n` +
        `Verifique se foi partilhada com alguém. Se confirmar que sim, pode anular esta chave: abra o ficheiro ` +
        `\`${CAMINHO}\` neste repositório, encontre a entrada \`"${id}"\` e mude \`"revogada": false\` para \`"revogada": true\`. ` +
        `A partir daí, essa chave deixa de funcionar em computadores novos.`,
    }),
  });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: true }); // falha aberta: nunca bloqueia por engano

  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    const id = String((body && body.id) || '').slice(0, 100);
    const dispositivo = String((body && body.dispositivo) || '').slice(0, 100);
    if (!id || !dispositivo) return res.status(200).json({ ok: true }); // dados em falta: não bloqueia

    const { dados, sha } = await lerDados();
    dados.chaves ||= {};
    const limite = Number(dados.limite) || 5;
    const entry = (dados.chaves[id] ||= { revogada: false, dispositivos: [] });

    if (entry.revogada) return res.status(200).json({ ok: false, motivo: 'revogada' });
    if (entry.dispositivos.includes(dispositivo)) return res.status(200).json({ ok: true });

    if (entry.dispositivos.length >= limite) {
      if (!entry.avisado) {
        entry.avisado = true;
        try { await abrirAviso(id, limite); } catch (e) { /* o aviso falhar não deve impedir a resposta */ }
        try { await gravarDados(dados, sha, `Aviso: licença ${id} passou do limite`); } catch (e) { }
      }
      return res.status(200).json({ ok: false, motivo: 'limite' });
    }

    entry.dispositivos.push(dispositivo);
    await gravarDados(dados, sha, `Ativação: licença ${id} (${entry.dispositivos.length}/${limite})`);
    return res.status(200).json({ ok: true });
  } catch (e) {
    // qualquer falha técnica (ex.: GitHub em baixo) nunca deve impedir um professor de corrigir testes
    return res.status(200).json({ ok: true });
  }
}
