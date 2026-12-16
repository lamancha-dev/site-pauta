// API da PAUTA: controla em quantos computadores diferentes cada chave de licença
// está a ser usada. Os dados (quais chaves, quantos aparelhos) ficam guardados
// numa pequena base de dados do próprio Vercel (KV) — não precisa de nenhuma
// conta nem chave à parte: basta ligar um "KV Database" a este projeto no
// painel do Vercel e ele próprio trata de tudo.
//
// NUNCA recebe nem guarda dados de alunos, notas ou turmas — só o identificador
// da licença (vindo da própria chave assinada) e um identificador aleatório do
// computador, gerado pela PAUTA.

const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;

async function kv(comando) {
  const r = await fetch(KV_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(comando),
  });
  if (!r.ok) throw new Error('kv falhou (' + r.status + ')');
  const j = await r.json();
  return j.result;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(200).json({ ok: true }); // falha aberta: nunca bloqueia por engano

  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    const id = String((body && body.id) || '').slice(0, 100);
    const dispositivo = String((body && body.dispositivo) || '').slice(0, 100);
    if (!id || !dispositivo || !KV_URL || !KV_TOKEN) return res.status(200).json({ ok: true });

    const chaveKV = 'licenca:' + id;
    const limite = 5;
    const atual = await kv(['GET', chaveKV]);
    const entry = atual ? JSON.parse(atual) : { revogada: false, dispositivos: [], avisado: false };

    if (entry.revogada) return res.status(200).json({ ok: false, motivo: 'revogada' });
    if (entry.dispositivos.includes(dispositivo)) return res.status(200).json({ ok: true });

    if (entry.dispositivos.length >= limite) {
      if (!entry.avisado) { entry.avisado = true; await kv(['SET', chaveKV, JSON.stringify(entry)]); }
      return res.status(200).json({ ok: false, motivo: 'limite' });
    }

    entry.dispositivos.push(dispositivo);
    await kv(['SET', chaveKV, JSON.stringify(entry)]);
    return res.status(200).json({ ok: true });
  } catch (e) {
    // qualquer falha técnica nunca deve impedir um professor de corrigir testes
    return res.status(200).json({ ok: true });
  }
}
