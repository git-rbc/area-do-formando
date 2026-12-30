// Área do Formando — front do protótipo local.
// Conversa só com os endpoints /area-formando/* descritos na Parte 4 do plano.
// Trocar pela API real depois = mudar API_BASE e de onde vem o token.

const API_BASE = '/area-formando';

/**
 * O endereço de um arquivo que vem da API (PDF, principalmente).
 *
 * Download não passa pelo adaptador do CRM: o navegador precisa ir direto, para
 * receber o binário. Com `window.API_URL` apontando para o CRM, o caminho
 * relativo `/area-formando/...` cairia no servidor do SITE — que não tem API
 * nenhuma —, e todo PDF falharia em silêncio.
 */
function urlDoArquivo(caminho) {
  const base = String(window.API_URL || '').replace(/\/+$/, '');
  return base ? base + caminho : API_BASE + caminho;
}
const app = document.getElementById('app');
const folha = document.getElementById('folha');
const toast = document.getElementById('aviso-flutuante');

const estado = {
  token: null,
  tokenEscolha: null,
  cpf: '',
  config: null,
  eu: null,
  financeiro: null,
  contrato: null,
  turma: null,
  avisos: null,
  aba: 'inicio',
  filtro: 'todas',
  visao: 'ano',
  menuAberto: false,
};

// ---------- utilidades -------------------------------------------------------
const guardar = (t) => { try { sessionStorage.setItem('formando_token', t); } catch { /* modo privado */ } };
const recuperar = () => { try { return sessionStorage.getItem('formando_token'); } catch { return null; } };
const esquecer = () => { try { sessionStorage.removeItem('formando_token'); } catch { /* ignora */ } };

const brl = (v) => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/**
 * AS DATAS DOS EVENTOS FICAM ESCONDIDAS (29/10/2026).
 *
 * O cronograma de 14 das 15 turmas 75xx está com o Baile de Gala em 11/09/2029
 * — a data da 7508, gravada em todas por uma importação de 27/10. Daí nasceu,
 * em 19/10, um único evento de baile com 15 turmas penduradas.
 *
 * Enquanto o cadastro não é acertado, o portal não mostra data nenhuma de
 * evento: mostrar a errada é pior do que não mostrar, porque o formando
 * organiza a vida pelo que lê aqui. A data do CONTRATO (`dataEvento`) está
 * certa, mas some junto — duas datas na mesma tela, uma certa e uma errada, é
 * exatamente a confusão que isto evita.
 *
 * Para trazer tudo de volta: `false` nesta linha. Nada mais.
 */
const DATAS_EM_BREVE = true;

/** O que aparece no lugar de uma data de evento enquanto o cadastro não fecha. */
const EM_BREVE = 'Informações em breve';

const dataCurta = (iso) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
const dataLonga = (iso) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : '—';
/**
 * A DATA DE UM INSTANTE COMPLETO, no fuso de Brasília (22/10/2026).
 *
 * `dataCurta` espera `2026-10-29` e cola `T12:00:00` no fim — com um ISO
 * inteiro (`2026-10-31T02:59:59+00:00`) isso vira `...+00:00T12:00:00`, que
 * não é data nenhuma: a tela escrevia "Invalid Date" no prazo da compra.
 *
 * E o fuso importa aqui: esse instante é 30/10 às 23:59 em Brasília. Sem
 * converter, a tela prometeria um dia a mais do que o link dá.
 */
const dataDoInstante = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

/** A hora de um instante completo (ISO), para "o código vale até 14:35". */
const horaCurta = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const mesAno = (iso) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '—';
const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Tira o "(TESTE)" do nome do cadastro de teste na hora de mostrar na tela.
const semMarca = (n) => String(n || '').replace(/\s*\(TESTE\)\s*/i, '').trim();

const hoje = () => estado.config?.hojeSimulado || new Date().toISOString().slice(0, 10);
const diasAte = (iso) => Math.round((new Date(`${iso}T12:00:00`) - new Date(`${hoje()}T12:00:00`)) / 86400000);

// "agendado" e "nao_gerado" são diferentes na Vindi, mas para o formando são a
// mesma coisa: o boleto ainda não foi gerado.
const ROTULO_STATUS = {
  pago: 'Pago', em_aberto: 'Em aberto', em_atraso: 'Em atraso',
  agendado: 'Programada', nao_gerado: 'Programada',
  em_analise: 'Em análise', expirado: 'Expirado',
};

// Decisões da equipe (22/09/2026): a 2ª via vence em 5 dias; com mais de duas
// parcelas vencidas, a negociação vira um pedido para a equipe entrar em contato.
const DIAS_SEGUNDA_VIA = 5;
const MAX_VENCIDAS_SEM_EQUIPE = 2;

const nomeCobranca = (b) => b.nome || (b.unico ? 'Boleto único' : `Parcela ${b.parcela}`);
// O que aparece como "Referente a": o código do CRM (E08058 - PARC FORMATURA) não
// diz nada para o formando e fica só no PDF do boleto.
function descricaoAmigavel(b) {
  const turma = estado.eu?.turma?.codigo ? ` · turma ${estado.eu.turma.codigo}` : '';
  if (b.unico) return `Boleto único · ${rotuloParcelas(b.unico.parcelas)}${turma}`;
  const total = estado.financeiro?.resumo?.parcelas;
  return `Parcela ${b.parcela}${total ? ` de ${total}` : ''} da formatura${turma}`;
}

const rotuloParcelas = (ps) => (ps.length === 1 ? `parcela ${ps[0].parcela}` : `parcelas ${ps[0].parcela} a ${ps[ps.length - 1].parcela}`);
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// a linha de apoio de uma cobrança: "Parcela 6" ou, no boleto único, "Parcelas 6 a 8"
const apoioCobranca = (b) => (b.unico ? maiuscula(rotuloParcelas(b.unico.parcelas)) : nomeCobranca(b));
// o que se deve hoje: vencida já vem com os encargos, 2ª via com o valor novo
const arredondar = (n) => Math.round(n * 100) / 100;
const devido = (b) => b.valorDevido ?? b.valorAtualizado ?? b.valor;
// o que o banco cobra: o devido mais a taxa administrativa do contrato
const aPagar = (b) => b.totalBoleto ?? devido(b);

function avisar(texto) {
  toast.textContent = texto;
  toast.hidden = false;
  clearTimeout(avisar._t);
  avisar._t = setTimeout(() => { toast.hidden = true; }, 2600);
}

/**
 * A fonte de dados oferece esta ação?
 *
 * No protótipo tudo existe. Ligado ao CRM, algumas coisas ainda não foram
 * construídas (2ª via e boleto único escrevem cobrança na Vindi e entram uma a
 * uma) — e oferecer um botão que morre em erro é pior do que não oferecer.
 * `api-crm.js` declara o que falta em `window.API_RECURSOS`.
 */
function temRecurso(nome) {
  const r = window.API_RECURSOS;
  return !r || r[nome] !== false;
}

// Teto de códigos por hora (11/11/2026): a frase diz quando dá para pedir de novo.
function esperaDoTeto(err) {
  const m = Number(err?.corpo?.minutos) || null;
  return m
    ? `Por segurança, você já pediu vários códigos. Peça outro daqui a ${m} minuto${m === 1 ? '' : 's'}.`
    : 'Por segurança, você já pediu vários códigos. Peça outro daqui a pouco.';
}

async function chamar(caminho, opcoes = {}) {
  // Com `window.API_URL` apontando para o CRM, o portal lê dados REAIS — a
  // tradução dos caminhos e formatos mora em api-crm.js.
  if (window.API_CRM) {
    const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    return window.API_CRM(opcoes.method || 'GET', caminho, corpo, opcoes.token || estado.token || estado.tokenEscolha);
  }
  // Na versão publicada não há servidor: a mesma API roda no navegador.
  if (window.API_DEMO) {
    const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    return window.API_DEMO(opcoes.method || 'GET', caminho, corpo, opcoes.token || estado.token || estado.tokenEscolha);
  }
  const resposta = await fetch(API_BASE + caminho, {
    ...opcoes,
    headers: {
      'content-type': 'application/json',
      ...(opcoes.token || estado.token || estado.tokenEscolha ? { authorization: `Bearer ${opcoes.token || estado.token || estado.tokenEscolha}` } : {}),
      ...opcoes.headers,
    },
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw Object.assign(new Error(corpo.erro || 'falha'), { status: resposta.status, corpo });
  return corpo;
}

function abrirFolha(html, depois) {
  folha.querySelector('.folha-corpo').innerHTML = html;
  folha.hidden = false;
  if (depois) depois(folha.querySelector('.folha-corpo'));
}
const fecharFolha = () => { folha.hidden = true; };
folha.addEventListener('click', (e) => { if (e.target.hasAttribute('data-fechar-folha')) fecharFolha(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { fecharBaloes(); fecharFolha(); } });

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const campo = document.createElement('textarea');
    campo.value = texto; document.body.appendChild(campo); campo.select();
    document.execCommand('copy'); campo.remove();
  }
  avisar('Linha digitável copiada');
}

// ---------- tela: entrar -----------------------------------------------------
function mascaraCpf(v) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

const marca = () => `
  <div class="marca">
    <img src="/logo-formaturas.png" alt="Indaiá Formaturas" />
    <div class="assinatura">transformando histórias.</div>
  </div>`;

function telaEntrar(erro) {
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">Área do Formando</div>
        <h1>Acesse sua <span class="grifo">conta</span></h1>
        <p class="sub">Informe seu CPF para receber um código de acesso por WhatsApp ou e-mail.</p>
        <form id="form-cpf" novalidate>
          <div class="campo">
            <label for="cpf">CPF</label>
            <input id="cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" value="${escapar(mascaraCpf(estado.cpf))}" />
          </div>
          ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
          <button class="botao" type="submit">Receber código</button>
        </form>
        ${estado.config?.cpfExemplo ? `
          <div class="dev">
            Ambiente de teste: nenhum código é enviado por e-mail ou WhatsApp — ele aparece
            aqui na tela. Entre com <strong class="cpf">${escapar(mascaraCpf(estado.config.cpfExemplo))}</strong>
          </div>` : ''}
      </div>
      ${notaRodape()}
    </div>`;

  const campo = app.querySelector('#cpf');
  campo.addEventListener('input', () => { campo.value = mascaraCpf(campo.value); });
  app.querySelector('#form-cpf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cpf = campo.value.replace(/\D/g, '');
    if (cpf.length !== 11) return telaEntrar('Digite os 11 números do CPF.');
    estado.cpf = cpf;
    const botao = app.querySelector('button[type=submit]');
    botao.disabled = true; botao.textContent = 'Enviando…';
    try {
      const r = await chamar('/auth/otp/solicitar', { method: 'POST', body: JSON.stringify({ cpf }) });
      // Em produção a resposta é sempre a mesma, exista o CPF ou não. No protótipo,
      // onde nada é enviado, ficar na tela do código sem código só confunde.
      if (r.cadastrado === false) {
        const sugerido = estado.config?.cpfExemplo ? ` Use ${mascaraCpf(estado.config.cpfExemplo)}.` : '';
        return telaEntrar(`Esse CPF não está nos dados de exemplo.${sugerido}`);
      }

      // NÃO MANDA PARA A TELA DO CÓDIGO QUEM NÃO VAI RECEBER CÓDIGO
      // (29/10/2026). O servidor responde igual para CPF que não existe, para
      // cadastro sem e-mail nem WhatsApp e para turma que ainda não foi
      // liberada — é de propósito, para esta tela não virar um verificador de
      // CPF. Antes a pessoa caía na tela dos seis dígitos e esperava por um
      // código que nunca ia chegar; agora ela lê as duas possibilidades.
      if (r.enviado === false) {
        return telaEntrar(
          'Não consegui enviar o código. A Área do Formando está sendo liberada turma a turma — ' +
            'se a sua ainda não entrou, é por isso. Confere o CPF e, se estiver certo, fala com a gente.',
        );
      }

      telaCodigo(r);
    } catch (err) {
      const mensagens = {
        cpf_invalido: 'CPF inválido.',
        aguarde: `Aguarde ${err.corpo?.segundos || 60} segundos para pedir outro código.`,
        muitas_tentativas: esperaDoTeto(err),
      };
      telaEntrar(mensagens[err.message] || 'Não foi possível enviar o código agora.');
    }
  });
}

function telaCodigo(envio, erro) {
  app.className = 'entrar';
  const destinos = [envio.destinos?.whatsapp, envio.destinos?.email].filter(Boolean);
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">Código de acesso</div>
        <h1>Digite o código</h1>
        <p class="sub">${destinos.length ? escapar(`Enviado para ${destinos.join(' e ')}.`) : 'Se o CPF estiver cadastrado, o código já foi enviado.'}</p>
        <form id="form-codigo" novalidate>
          <div class="campo">
            <label for="codigo">6 dígitos</label>
            <input id="codigo" class="codigo" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" />
            <!-- CINCO minutos, que é o que o servidor faz. Dizia dez, e quem
                 confiava no texto digitava um código já expirado e via "código
                 incorreto" — a mensagem acusa a pessoa de um erro que é nosso. -->
            <div class="dica">Vale por 5 minutos.</div>
          </div>
          ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
          <button class="botao" type="submit">Entrar</button>
          <!-- Sem este botão, quem deixou o código expirar só tinha "Usar outro
               CPF": sair da tela, digitar o CPF de novo e torcer. -->
          <button class="botao fantasma" type="button" id="reenviar">Enviar outro código</button>
          <button class="botao fantasma" type="button" id="voltar">Usar outro CPF</button>
        </form>
        ${envio.codigoDev ? `<div class="dev">Ambiente de teste — o código é <strong>${escapar(envio.codigoDev)}</strong>. Em produção ele só chega por WhatsApp e e-mail.</div>` : ''}
      </div>
    </div>`;

  const campo = app.querySelector('#codigo');
  campo.focus();
  campo.addEventListener('input', () => { campo.value = campo.value.replace(/\D/g, ''); });
  app.querySelector('#voltar').addEventListener('click', () => telaEntrar());

  // Pedir outro código sem sair da tela. O servidor só aceita um por minuto, e
  // a recusa volta como `aguarde` — que aqui vira uma frase, não um erro.
  app.querySelector('#reenviar').addEventListener('click', async (e) => {
    const botao = e.currentTarget;
    botao.disabled = true; botao.textContent = 'Enviando…';
    try {
      const novo = await chamar('/auth/otp/solicitar', { method: 'POST', body: JSON.stringify({ cpf: estado.cpf }) });
      // Volta para a tela limpa, com os destinos atualizados do envio novo.
      telaCodigo(novo, null);
      avisar('Código novo enviado');
    } catch (err) {
      botao.disabled = false; botao.textContent = 'Enviar outro código';
      const mensagens = {
        aguarde: 'Espere um minuto para pedir outro código.',
        muitas_tentativas: esperaDoTeto(err),
      };
      telaCodigo(envio, mensagens[err.message] || 'Não foi possível enviar outro código agora.');
    }
  });

  app.querySelector('#form-codigo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const botao = app.querySelector('button[type=submit]');
    botao.disabled = true; botao.textContent = 'Verificando…';
    try {
      const r = await chamar('/auth/otp/verificar', { method: 'POST', body: JSON.stringify({ cpf: estado.cpf, codigo: campo.value }) });
      if (r.precisaEscolherTurma) { estado.tokenEscolha = r.tokenEscolha; return telaEscolherTurma(r.turmas); }
      estado.token = r.token; guardar(r.token);
      await entrar();
    } catch (err) {
      const mensagens = {
        // O servidor responde a mesma coisa para código errado e código
        // vencido, de propósito. Como vencer é o caso mais comum, a frase diz o
        // que fazer em vez de deixar a pessoa conferindo dígito por dígito.
        codigo_invalido: 'Código incorreto ou vencido. Se passaram mais de 5 minutos, peça outro código.',
        muitas_tentativas: 'Muitas tentativas. Peça um código novo.',
      };
      telaCodigo(envio, mensagens[err.message] || 'Não foi possível entrar agora.');
    }
  });
}

function telaEscolherTurma(turmas) {
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">Quase lá</div>
        <h1>Qual turma?</h1>
        <p class="sub">Seu CPF está em mais de uma formatura.</p>
        <div class="opcoes-turma">
          ${turmas.map((t) => `
            <button class="opcao-turma" data-adesao="${escapar(t.adesaoId)}">
              <strong>${escapar(t.turma)}</strong>
              <span>${escapar(t.curso)} · ${escapar(t.cidade)} · ${dataCurta(t.dataEvento)}</span>
            </button>`).join('')}
        </div>
        <button class="botao fantasma" type="button" id="voltar">Voltar</button>
      </div>
    </div>`;
  app.querySelector('#voltar').addEventListener('click', () => telaEntrar());
  app.querySelectorAll('.opcao-turma').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await chamar('/auth/escolher-turma', { method: 'POST', body: JSON.stringify({ adesaoId: b.dataset.adesao }) });
      estado.tokenEscolha = null;
      estado.token = r.token; guardar(r.token);
      await entrar();
    } catch { telaEntrar('Não foi possível abrir essa turma.'); }
  }));
}

function telaCancelada() {
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">Área do Formando</div>
        <h1>Sua adesão foi cancelada</h1>
        <p class="sub">${escapar(estado.eu?.canceladaEm ? `Cancelamento registrado em ${dataCurta(estado.eu.canceladaEm)}.` : '')}</p>
        <p style="margin:0 0 18px">Por isso o financeiro e os documentos não aparecem aqui. Se você acha que houve engano
        ou tem alguma dúvida sobre o cancelamento, abra um pedido: a equipe de formaturas responde por aqui e por e-mail.</p>
        <button class="botao" id="pedido-cancelada">Abrir um pedido sobre o cancelamento</button>
        <button class="botao secundario" id="pedidos-cancelada" style="margin-top:10px">Meus pedidos</button>
        <button class="botao fantasma" id="sair">Sair</button>
      </div>
    </div>`;
  app.querySelector('#pedido-cancelada').addEventListener('click', () => abrirMotivo(motivoPorId('adesao_cancelada')));
  app.querySelector('#pedidos-cancelada').addEventListener('click', telaMeusPedidos);
  app.querySelector('#sair').addEventListener('click', sair);
}

// ---------- moldura com menu lateral ----------------------------------------
const ICONES = {
  inicio: '<svg viewBox="0 0 24 24"><path d="M3.5 10.5 12 3.5l8.5 7M5.5 9.5v10h13v-10"/><path d="M10 19.5v-5.5h4v5.5"/></svg>',
  financeiro: '<svg viewBox="0 0 24 24"><rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M2.5 10h19M6 14.5h3"/></svg>',
  contrato: '<svg viewBox="0 0 24 24"><path d="M6 2.5h8l4.5 4.5v14a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5v-17A1.5 1.5 0 0 1 6 2.5Z"/><path d="M13.5 2.8V7.5h4.7M8 12.5h8M8 16.5h5"/></svg>',
  turma: '<svg viewBox="0 0 24 24"><path d="M12 3.5 22 8.5l-10 5-10-5 10-5Z"/><path d="M6 11v5.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V11M22 8.5v5"/></svg>',
  cronograma: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M7.5 14h3M7.5 17.5h7"/></svg>',
  zap: '<svg viewBox="0 0 24 24"><path d="M3.5 20.5 5 16.3a8 8 0 1 1 3.2 3.1l-4.7 1.1Z"/></svg>',
  sair: '<svg viewBox="0 0 24 24"><path d="M9.5 4.5h-4v15h4M14 8l4 4-4 4M18 12H9"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M3.5 7h17M3.5 12h17M3.5 17h17"/></svg>',
  tema: '<svg viewBox="0 0 24 24"><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.5 8.5 0 1 0 20 14.2Z"/></svg>',
  pessoa: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M4.8 20.5c0-3.6 3.2-6.2 7.2-6.2s7.2 2.6 7.2 6.2"/></svg>',
  pedidos: '<svg viewBox="0 0 24 24"><path d="M8 4.5h8a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M9.5 9h5M9.5 13h5M9.5 17h3M9 4.5V3.5h6v1"/></svg>',
  anexo: '<svg viewBox="0 0 24 24"><path d="M14 6.5 8 12.5a3 3 0 0 0 4.2 4.2l6.3-6.3a5 5 0 0 0-7-7L5 9.7a7 7 0 0 0 9.9 9.9l5-5"/></svg>',
  lixeira: '<svg viewBox="0 0 24 24"><path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7"/><path d="M6.5 7l.9 12.2A1.8 1.8 0 0 0 9.2 21h5.6a1.8 1.8 0 0 0 1.8-1.8L17.5 7"/><path d="M10.5 11v6M13.5 11v6"/></svg>',
  sino: '<svg viewBox="0 0 24 24"><path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 2 6.5H4c.5-1 2-2.5 2-6.5Z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>',
  recibo: '<svg viewBox="0 0 24 24"><path d="M5 3.5h14v17l-2.3-1.5-2.4 1.5-2.3-1.5-2.3 1.5L7.4 19 5 20.5Z"/><path d="M9 8.5h6M9 12.5h6"/></svg>',
  antecipar: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/></svg>',
  extrato: '<svg viewBox="0 0 24 24"><path d="M6 3.5h12v17H6Z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  informe: '<svg viewBox="0 0 24 24"><path d="M7 3.5h10v17H7Z"/><path d="M10 8h4M10 12h4M10 16h2"/><circle cx="17.5" cy="17.5" r="3.5"/></svg>',
  calendario: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  mapa: '<svg viewBox="0 0 24 24"><path d="M12 21s6.5-6 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15 12 21 12 21Z"/><circle cx="12" cy="10.5" r="2.4"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7"/></svg>',
  duvida: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.3 2.4c-.6.2-.9.8-.9 1.4v.5"/><path d="M12 17h.01"/></svg>',
  relogio: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3 1.8"/></svg>',
  celular: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
};

// ---------- tema claro/escuro ------------------------------------------------
// Sem escolha salva, vale o tema do sistema. A escolha fica no navegador.
const temaAtual = () => {
  try {
    const salvo = localStorage.getItem('formando_tema');
    if (salvo) return salvo;
  } catch { /* modo privado */ }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
};

function aplicarTema(tema) {
  document.documentElement.setAttribute('data-tema', tema);
  try { localStorage.setItem('formando_tema', tema); } catch { /* segue sem lembrar */ }
}

function alternarTema() {
  aplicarTema(temaAtual() === 'escuro' ? 'claro' : 'escuro');
  if (estado.eu) irPara(estado.aba);
}

// O título de cada aba leva um <em> em itálico violeta, como os títulos do site de formaturas.
const ABAS = [
  { id: 'inicio', rotulo: 'Início', titulo: 'Minha <em>formatura</em>' },
  { id: 'financeiro', rotulo: 'Financeiro', titulo: 'Meu <em>financeiro</em>' },
  { id: 'cronograma', rotulo: 'Cronograma', titulo: 'O <em>cronograma</em>' },
  { id: 'contrato', rotulo: 'Contrato', titulo: 'Contrato e <em>convites</em>' },
  { id: 'turma', rotulo: 'Minha turma', titulo: 'Minha <em>turma</em>' },
];

// ---------- cursos: símbolo e frase ------------------------------------------
// Cada curso tem o símbolo que o representa e uma frase escrita para ele.
// A busca é pelo nome do curso que vem da adesão; sem correspondência, cai no
// genérico (o capelo).
const CURSOS = [
  { re: /enfermagem/i, nome: 'Enfermagem', frase: 'Quem passou noites cuidando de gente merece uma noite {inteira sua}.',
    svg: '<path d="M12 3c-2.2 2.6-4 4.7-4 7.2a4 4 0 0 0 8 0C16 7.7 14.2 5.6 12 3Z"/><path d="M8.5 17.5h7M9.5 21h5"/>' },
  // Biomedicina vem ANTES de medicina: "biomedicina" contém "medicina" e cairia na regra errada.
  { re: /biomedicin/i, nome: 'Biomedicina', frase: 'Cada lâmina, cada análise, cada madrugada no laboratório levou você [até aqui].',
    svg: '<path d="M10 4.5h3.5v5H10zM11.8 9.5v3"/><path d="M8 20.5h9M7 17.5c0-3 2.2-5 4.8-5s4.8 2 4.8 5"/><path d="M5.5 12.5h3"/>' },
  { re: /medicina|m[eé]dic/i, nome: 'Medicina', frase: 'Anos de plantão e de entrega. Hoje a bata dá lugar ao {traje de gala}.',
    svg: '<path d="M12 3v18"/><path d="M12 5.5c3 0 3 2.6 0 2.6s-3 2.6 0 2.6 3 2.6 0 2.6-3 2.6 0 2.6"/><path d="M9.5 3h5"/>' },
  { re: /nutri[cç][aã]o/i, nome: 'Nutrição', frase: 'Você aprendeu a cuidar das pessoas pelo que elas comem. Hoje o jantar é [em sua homenagem].',
    svg: '<path d="M12 8c-3 0-5 2.2-5 5.4C7 17 9.5 21 12 21s5-4 5-7.6C17 10.2 15 8 12 8Z"/><path d="M12 8c0-2.2 1.4-4 3.5-4.5C15.5 6 14.2 7.7 12 8Z" class="cheio"/>' },
  { re: /fisioterap/i, nome: 'Fisioterapia', frase: 'Você devolveu movimento a tanta gente. Agora é a sua vez de {dançar}.',
    svg: '<circle cx="13.5" cy="5" r="2"/><path d="M14 8 10.5 11l3 2.5.5 5M10.5 11 6.5 12M13.5 13.5 18 15M14 18.5l-3.5 2.5"/>' },
  { re: /psicolog/i, nome: 'Psicologia', frase: 'Você escutou histórias demais para não ter [a sua celebrada].',
    svg: '<path d="M8 6v5a4 4 0 0 0 8 0V6M12 6v15M8.5 21h7"/>' },
  { re: /direito|jur[ií]dic/i, nome: 'Direito', frase: 'Cada código estudado, cada tese defendida — a sentença de hoje é {comemorar}.',
    svg: '<path d="M12 4v16M7 20.5h10M5 8h14M12 4.5 5 8M12 4.5 19 8"/><path d="M5 8 2.8 13h4.4L5 8ZM19 8l-2.2 5h4.4L19 8Z"/>' },
  { re: /arquitetur/i, nome: 'Arquitetura', frase: 'Você passou anos desenhando o espaço dos outros. Este aqui é [para você].',
    svg: '<path d="M12 3.5 4 20.5M12 3.5l8 17M7.5 14.5h9"/><path d="M12 3.5a1.6 1.6 0 1 0 0-.1Z" class="cheio"/>' },
  { re: /odontolog/i, nome: 'Odontologia', frase: 'Você devolveu o sorriso de muita gente. Hoje o sorriso é {o seu}.',
    svg: '<path d="M8 3.8c-2.4 0-3.8 1.9-3.8 4.6 0 4.3 1.7 12.6 3.6 12.6 1.4 0 1.3-5.3 4.2-5.3s2.8 5.3 4.2 5.3c1.9 0 3.6-8.3 3.6-12.6 0-2.7-1.4-4.6-3.8-4.6-1.9 0-2.6 1.1-4 1.1s-2.1-1.1-4-1.1Z"/>' },
  { re: /farm[aá]c/i, nome: 'Farmácia', frase: 'Da fórmula ao balcão, você cuidou de gente. Hoje [cuidamos de você].',
    svg: '<path d="M8 4h8M9.5 4c0 4-3 4.5-3 9.5a5.5 5.5 0 0 0 11 0c0-5-3-5.5-3-9.5"/><path d="M11 9.5c2.5 0 2.5 2.4 0 2.4s-2.5 2.4 0 2.4"/>' },
  { re: /veterin[aá]r/i, nome: 'Veterinária', frase: 'Você cuidou de quem não agradece com palavras. Hoje agradecemos com uma {festa}.',
    svg: '<circle cx="7" cy="9" r="1.8" class="cheio"/><circle cx="11" cy="6.5" r="1.8" class="cheio"/><circle cx="15.5" cy="7.5" r="1.8" class="cheio"/><circle cx="18" cy="11.5" r="1.8" class="cheio"/><path d="M12.5 11.5c-3 0-5.5 2.4-5.5 5 0 2 1.6 3 3.4 3 1.4 0 1.6-.7 2.6-.7s1.2.7 2.6.7c1.8 0 3.4-1 3.4-3 0-2.6-2.5-5-5.5-5Z"/>' },
  { re: /educa[cç][aã]o f[ií]sica/i, nome: 'Educação Física', frase: 'Você ensinou o corpo a ir além. A linha de chegada tem [música e brinde].',
    svg: '<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>' },
  { re: /engenhar/i, nome: 'Engenharia', frase: 'Cada cálculo, cada projeto, cada noite virada — a estrutura {ficou de pé}.',
    svg: '<circle cx="12" cy="12" r="3.4"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9 18 18M18 6l-2.1 2.1M8.1 15.9 6 18"/>' },
  { re: /pedagog|letras|hist[oó]ria|geografia/i, nome: 'Licenciatura', frase: 'Você formou gente antes de se formar. Hoje a turma é [a sua].',
    svg: '<path d="M12 6.5C10.3 5.2 8 4.5 4 4.5v13c4 0 6.3.7 8 2 1.7-1.3 4-2 8-2v-13c-4 0-6.3.7-8 2Z"/><path d="M12 6.5v13"/>' },
  { re: /administra[cç][aã]o|cont[aá]beis|economia|gest[aã]o/i, nome: 'Gestão', frase: 'Você aprendeu a fazer as contas fecharem. Esta noite é o {melhor investimento}.',
    svg: '<path d="M4 20h16M7 20v-6M12 20V8M17 20v-9"/><path d="m5.5 9 5-4.5 4 3 4.5-4"/>' },
  { re: /.*/, nome: 'sua turma', frase: 'Foram anos de estudo para chegar até aqui. A noite é [à altura da conquista].',
    svg: '<path d="M12 3.5 22 8l-10 4.5L2 8l10-4.5Z"/><path d="M6.5 10.2V15c0 1.5 2.5 2.7 5.5 2.7s5.5-1.2 5.5-2.7v-4.8"/><path d="M22 8v5.5M22 13.5a1 1 0 1 0 0 3.2"/>' },
];

const cursoDe = (nome) => CURSOS.find((c) => c.re.test(nome || '')) || CURSOS[CURSOS.length - 1];

// ---------- cláusulas do contrato --------------------------------------------
// Texto igual ao do termo de adesão (adesao-contrato.template.ts). Toda citação
// na tela vira um "?" que abre o trecho, para o formando conferir sem sair daqui.
const CLAUSULAS = {
  // 06/10/2026: a parcela passou a ter VALOR FIXO. As cláusulas 4.1, 4.2 e 4.4
  // tratavam do desconto de pontualidade e saíram da tela — citar ao formando
  // uma regra que a cobrança não cumpre é pior do que não citar nada. Fica a
  // 4.3, na parte que vale.
  '4.3': 'Não quitada a parcela até o vencimento, incidirão juros de mora de 1% (um por cento) ao mês, calculados pro rata die.',
  // Cláusulas Sexta e Sétima do Termo de Adesão (adesao-contrato.template.ts), para a tela do pedido de cancelamento.
  '6.1': 'A desistência dependerá de comunicação formal por escrito (e-mail ou WhatsApp) à CONTRATADA. O simples abandono do contrato, a ausência aos eventos, a interrupção dos pagamentos ou qualquer forma de silêncio não será considerada desistência válida, mantendo-se a vigência das obrigações contratuais assumidas.',
  '6.2': 'Comunicada a desistência, incidirá cláusula penal, a título de pena convencional (art. 416, caput, do Código Civil), calculada sobre o valor total da adesão conforme a antecedência da comunicação em relação à festa de formatura.',
  '6.4': 'Comunicada a desistência a 30 (trinta) dias ou menos da festa, ou após a confirmação definitiva do número de convidados, o preço torna-se integralmente exigível, deduzidos apenas os custos comprovadamente evitados pela CONTRATADA.',
  '6.5': 'Após o cálculo da pena, a CONTRATADA realizará o encontro de contas com os valores já pagos pelo CONTRATANTE: se houver pago mais do que o devido, a diferença lhe será restituída em até 30 (trinta) dias úteis da formalização da desistência; se houver pago menos, complementará a diferença em até 10 (dez) dias úteis da notificação.',
  '7': 'O projeto de formatura compreende entregas escalonadas ao longo de todo o período contratado. Em caso de desistência, os valores correspondentes aos serviços já prestados serão devidos na proporção do serviço executado e não integram a base de restituição.',
  '8.1': 'O CONTRATANTE que estiver inadimplente com quaisquer parcelas do contrato terá seus direitos suspensos, ficando impedido de participar de eventos, ensaios e cerimônias (incluindo festa de meio de curso, foto-convite, pré-eventos e formatura), bem como de retirar convites ou benefícios, até a regularização total do débito.',
  '8.2': 'A inscrição do CONTRATANTE em cadastro de proteção ao crédito será precedida de notificação por escrito, com prazo de 15 (quinze) dias para regularização.',
  '8.3': 'A parte que der causa à cobrança extrajudicial de valores devidos por força deste contrato arcará com honorários de cobrança de 10% (dez por cento) sobre o valor exigido, obrigação que se aplica reciprocamente a ambas as partes.',
  '17.1': 'Este contrato poderá ser rescindido: (a) por acordo entre as partes; (b) por inadimplência superior a 90 (noventa) dias; ou (c) por descumprimento comprovado de suas cláusulas.',
  '18.1': 'Este Termo tem natureza individual e vincula-se ao Contrato Coletivo firmado entre a CONTRATADA e a Comissão de Formatura, cujas disposições o complementam e integram. Havendo divergência entre os instrumentos, prevalece este Termo nas matérias relativas à relação individual do CONTRATANTE.',
  '17.3': 'Toda reprogramação da forma de pagamento acordada gera uma taxa de alteração fixa no valor de R$ 75,00 (setenta e cinco reais).',
};

// As regras do contrato DESTE formando (30/11/2026): o termo novo ou um antigo do ZapSign.
const contratoDoFormando = () => estado.config?.contrato || {};
const multaAtrasoPct = () => Number(contratoDoFormando().multaAtrasoPct || 0);
const taxaReprogramacao = () => Number(contratoDoFormando().taxaReprogramacao ?? 75);
const textoEncargosAtraso = () =>
  multaAtrasoPct() ? `multa de ${String(multaAtrasoPct()).replace('.', ',')}% e juros de 1% ao mês` : 'juros de 1% ao mês';
// O termo do formando tem essa regra? Termo novo: tem tudo. Termo antigo: `null` no mapa = não tem,
// e aí a tela não pode AFIRMAR a regra (ex.: suspensão por atraso, que o termo A não prevê).
const temNoContrato = (numero) => {
  const m = contratoDoFormando().clausulas;
  return !m || !Object.prototype.hasOwnProperty.call(m, numero) || !!m[numero];
};

// Citação com o "?" ao lado. O balão abre no hover e também no foco pelo
// teclado; no celular, o toque no "?" resolve.
function clausula(numero, prefixo = 'cláusula ') {
  // 30/11/2026 (regra da Dani: sempre o contrato do cliente): quem assinou um termo antigo
  // do ZapSign recebe do CRM as cláusulas DELE. `null` = o termo dele não tem essa regra,
  // e aí não se cita nada.
  const doTermo = estado.config?.contrato?.clausulas;
  if (doTermo && Object.prototype.hasOwnProperty.call(doTermo, numero)) {
    const c = doTermo[numero];
    if (!c) return '';
    const rotulo = /^cl[áa]usula/i.test(c.numero) ? c.numero : `${prefixo}${c.numero}`;
    return `<span class="cita">(${escapar(rotulo)})<button class="ajuda" type="button" aria-label="Ver a ${escapar(rotulo)}">?</button><span class="balao" role="tooltip"><b>${escapar(rotulo.charAt(0).toUpperCase() + rotulo.slice(1))}</b>${escapar(c.texto)}</span></span>`;
  }
  const texto = CLAUSULAS[numero];
  if (!texto) return `<small>(cláusula ${escapar(numero)})</small>`;
  return `<span class="cita">(${escapar(prefixo)}${escapar(numero)})<button class="ajuda" type="button" aria-label="Ver a cláusula ${escapar(numero)}">?</button><span class="balao" role="tooltip"><b>Cláusula ${escapar(numero)}</b>${escapar(texto)}</span></span>`;
}

// O balão da cláusula é posicionado na janela (position: fixed), porque quase
// sempre ele nasce dentro de algo que rola — a folha, uma lista — e ali seria
// cortado pela borda da caixa. Aqui a conta é: centralizado na citação, acima
// dela se couber, senão abaixo, sempre dentro da tela. A seta acompanha.
function abrirBalao(cita) {
  const balao = cita.querySelector('.balao');
  if (!balao) return;
  fecharBaloes();
  balao.classList.remove('abaixo');
  balao.classList.add('aberto');

  const margem = 12;
  const c = cita.getBoundingClientRect();
  const b = balao.getBoundingClientRect();
  const meio = c.left + c.width / 2;

  const esquerda = Math.max(margem, Math.min(meio - b.width / 2, innerWidth - b.width - margem));
  let topo = c.top - b.height - 10;
  if (topo < margem) { topo = c.bottom + 10; balao.classList.add('abaixo'); }

  balao.style.left = `${Math.round(esquerda)}px`;
  balao.style.top = `${Math.round(topo)}px`;
  balao.style.setProperty('--seta-x', `${Math.round(Math.max(14, Math.min(meio - esquerda, b.width - 14)))}px`);
}

const fecharBaloes = () => document.querySelectorAll('.balao.aberto').forEach((b) => b.classList.remove('aberto'));
const citaDe = (alvo) => (alvo instanceof Element ? alvo.closest('.cita') : null);

document.addEventListener('mouseover', (e) => { const c = citaDe(e.target); if (c) abrirBalao(c); });
document.addEventListener('mouseout', (e) => {
  const c = citaDe(e.target);
  if (c && !c.contains(e.relatedTarget)) fecharBaloes();
});
document.addEventListener('focusin', (e) => { const c = citaDe(e.target); if (c) abrirBalao(c); else fecharBaloes(); });
// No celular não há hover: quem abre é o toque no "?". O toque sempre abre (e
// nunca alterna), porque o navegador emula um mouseover antes do clique — se
// alternasse, o balão abriria no emulado e fecharia no clique. Para fechar,
// toca-se fora, rola a tela ou aperta Esc.
document.addEventListener('click', (e) => {
  const ajuda = e.target instanceof Element ? e.target.closest('.ajuda') : null;
  if (ajuda) {
    e.preventDefault();
    return abrirBalao(ajuda.closest('.cita'));
  }
  if (!citaDe(e.target)) fecharBaloes();
});
// rolou ou redimensionou, a âncora saiu do lugar: some
document.addEventListener('scroll', fecharBaloes, true);
addEventListener('resize', fecharBaloes);

// Rabisco de caneta em volta da palavra, como no hero do site de formaturas.
// Vai atrás do texto, esticado pelo tamanho do span.
const RABISCO = `<svg class="rabisco" viewBox="0 0 200 64" preserveAspectRatio="none" aria-hidden="true">
  <path d="M167 12C143 5 107 3 76 5 45 7 14 14 8 27c-6 13 20 25 55 30 35 5 79 4 108-3 22-5 32-13 24-21-6-6-22-11-41-14" />
</svg>`;

// A frase do curso vem marcada: [assim] ganha o rabisco, {assim} vem na manuscrita.
function frasePintada(texto) {
  return escapar(texto)
    .replace(/\[([^\]]+)\]/g, (_, p) => `<span class="dest-circulo">${p}${RABISCO}</span>`)
    .replace(/\{([^}]+)\}/g, (_, p) => `<span class="dest-manu">${p}</span>`);
}

function moldura(conteudo, sub) {
  const t = estado.eu?.turma;
  const aba = ABAS.find((a) => a.id === estado.aba);
  const atrasadas = estado.financeiro?.boletos.filter((b) => b.status === 'em_atraso').length || 0;
  const naoLidas = estado.avisos?.naoLidas || 0;

  app.className = `app${estado.menuAberto ? ' menu-aberto' : ''}`;
  app.innerHTML = `
    <aside class="lateral">
      <div class="lateral-marca"><img src="/logo-formaturas.png" alt="Indaiá Formaturas" /></div>
      <div class="lateral-pessoa">
        <div class="nome">${escapar(semMarca(estado.eu?.nome))}</div>
        <div class="turma">${escapar(t ? `Turma ${t.codigo} · ${t.cidade}` : '')}</div>
      </div>
      <nav>
        ${ABAS.map((a) => `
          <button data-aba="${a.id}" class="${estado.aba === a.id ? 'ativo' : ''}">
            ${ICONES[a.id]}<span>${a.rotulo}</span>
            ${a.id === 'financeiro' && atrasadas ? `<span class="aviso">${atrasadas}</span>` : ''}
          </button>`).join('')}
      </nav>
      <div class="lateral-assinatura">transformando histórias.</div>
      <div class="lateral-rodape">
        <button id="meus-pedidos">${ICONES.pedidos}<span>Meus pedidos</span></button>
        <button id="meus-dados">${ICONES.pessoa}<span>Meus dados</span></button>
        <button id="duvidas">${ICONES.duvida}<span>Dúvidas frequentes</span></button>
        ${instalado() ? '' : `<button id="instalar">${ICONES.celular}<span>Instalar no celular</span></button>`}
        <button id="tema">${ICONES.tema}<span>${temaAtual() === 'escuro' ? 'Tema claro' : 'Tema escuro'}</span></button>
        <button id="ajuda">${ICONES.duvida}<span>Preciso de ajuda</span></button>
        <button id="sair">${ICONES.sair}<span>Sair</span></button>
      </div>
    </aside>
    <div class="cortina" id="cortina"></div>
    <div class="conteudo">
     <div class="faixa-central">
      <header class="topo">
        <div class="topo-interno">
          <button class="abrir-menu" id="abrir-menu" aria-label="Abrir menu">${ICONES.menu}</button>
          <div>
            <h1>${aba?.titulo || ''}</h1>
            ${sub ? `<div class="sub">${escapar(sub)}</div>` : ''}
          </div>
          <div class="topo-nome">
            <span class="kicker">Formando</span>
            <strong>${escapar(semMarca(estado.eu?.nome))}</strong>
          </div>
          ${temRecurso('notificacoes') ? `
          <button class="sino" id="sino" aria-label="Avisos">
            ${ICONES.sino}
            ${naoLidas ? `<span class="contador">${naoLidas > 9 ? '9+' : naoLidas}</span>` : ''}
          </button>` : ''}
        </div>
      </header>
      <main>${conteudo}</main>
     </div>
    </div>`;

  app.querySelectorAll('[data-aba]').forEach((b) => b.addEventListener('click', () => { estado.menuAberto = false; irPara(b.dataset.aba); }));
  app.querySelector('#sino')?.addEventListener('click', telaAvisos);
  app.querySelector('#meus-pedidos').addEventListener('click', telaMeusPedidos);
  // `() => telaMeusDados()` e não `telaMeusDados`: o primeiro parâmetro dela é a
  // mensagem de erro, e passar o handler direto fazia o evento do clique virar
  // essa mensagem — a tela abria com "[object PointerEvent]" escrito em cima do
  // botão.
  app.querySelector('#meus-dados').addEventListener('click', () => telaMeusDados());
  app.querySelector('#duvidas').addEventListener('click', telaPerguntas);
  app.querySelector('#ajuda').addEventListener('click', telaAjuda);
  app.querySelector('#instalar')?.addEventListener('click', telaInstalar);
  app.querySelector('#tema').addEventListener('click', alternarTema);
  app.querySelector('#sair').addEventListener('click', sair);
  app.querySelector('#abrir-menu').addEventListener('click', () => { estado.menuAberto = true; app.classList.add('menu-aberto'); });
  app.querySelector('#cortina').addEventListener('click', () => { estado.menuAberto = false; app.classList.remove('menu-aberto'); });
}

function notaRodape() {
  if (!estado.config?.modoDev) return '';
  // Na página publicada não existe "ambiente local": é uma demonstração aberta.
  const onde = estado.config.demo ? 'Versão de demonstração.' : 'Ambiente de teste local.';
  return `<p class="rodape-nota">${onde} ${escapar(estado.config.avisoDados || '')} Data simulada: ${dataCurta(estado.config.hojeSimulado)}.</p>`;
}

// ---------- pedaços reaproveitados ------------------------------------------
// A próxima cobrança a pagar: vencida primeiro, depois o que já tem boleto,
// depois o que ainda vai ser gerado. Parcela que está num boleto único não conta
// — quem conta é o boleto único.
function proximaParaPagar() {
  const bs = estado.financeiro?.boletos || [];
  const ordem = { em_atraso: 0, em_analise: 1, em_aberto: 2, agendado: 3, nao_gerado: 3 };
  return bs.filter((b) => !b.unico && b.status in ordem)
    .sort((a, b) => (ordem[a.status] - ordem[b.status]) || a.vencimento.localeCompare(b.vencimento))[0];
}

function cartaoDestaque(b) {
  if (!b) return '';
  const atraso = b.status === 'em_atraso';
  const temBoleto = b.status === 'em_aberto' || atraso;
  return `
    <div class="cartao destaque">
      <div class="rotulo">${atraso ? `${nomeCobranca(b)} em atraso` : b.unico ? 'Boleto único' : 'Próxima parcela'}</div>
      <div class="valor-grande">${brl(aPagar(b))}</div>
      <div class="quando">${escapar(apoioCobranca(b))} · ${atraso ? `venceu em ${dataCurta(b.vencimento)}` : `vence em ${dataCurta(b.vencimento)}`}</div>
      <div class="acoes"><button class="botao" data-boleto="${escapar(b.id)}">${atraso ? 'Gerar 2ª via' : temBoleto ? 'Ver boleto' : 'Ver parcela'}</button></div>
    </div>`;
}

function itemBoleto(b) {
  const atraso = b.status === 'em_atraso';
  const faixa = b.unico ? `${maiuscula(rotuloParcelas(b.unico.parcelas))} · ` : '';
  // "PAGO EM —" (29/10/2026). A data do pagamento não existe no nosso banco:
  // `formatura_adesao_bills` guarda a fatura, e o `paid_at` fica na operadora.
  // O portal escrevia "Pago em —" em toda parcela quitada, e numa turma com
  // treze parcelas pagas isso parece erro de sistema. Sem a data, diz só
  // "Pago" — que é verdade inteira, e não promete o que não temos.
  const quando = b.status === 'pago'
    ? `${faixa}${b.unico ? 'pago' : 'Pago'}${b.pagoEm ? ` em ${dataCurta(b.pagoEm)}` : ''}`
    : b.status === 'em_analise' ? `Venceu em ${dataCurta(b.vencimento)} · comprovante em análise`
    : atraso ? `${faixa}${b.unico ? 'venceu' : 'Venceu'} em ${dataCurta(b.vencimento)}`
    : `${faixa}${b.unico ? 'vence' : 'Vence'} em ${dataCurta(b.vencimento)}`;
  return `
    <button class="item" data-boleto="${escapar(b.id)}">
      <div class="quando">
        <strong>${escapar(nomeCobranca(b))}${estado.visao === 'mes' ? '' : ` · ${mesAno(b.vencimento)}`}</strong>
        <span>${quando}</span>
        <br><span class="marca-status s-${b.status}">${ROTULO_STATUS[b.status]}</span>
        ${b.unicoAtivo ? '<span class="marca-status s-no_unico">No boleto único</span>' : ''}
        ${b.contestacao ? '<span class="marca-status s-contestada">Contestada</span>' : ''}
        ${b.qtdComprovantes ? '<span class="marca-status s-comprovante">Comprovante enviado</span>' : ''}
      </div>
      <div class="quanto">
        <b>${brl(aPagar(b))}</b>
        ${atraso && b.encargosHoje ? '<span class="economia">com juros e taxa</span>'
          : b.taxaBoleto ? `<span class="economia">inclui ${brl(b.taxaBoleto)} de taxa</span>` : ''}
      </div>
      <div class="seta">›</div>
    </button>`;
}

const ligarBoletos = () => app.querySelectorAll('[data-boleto]').forEach((b) => b.addEventListener('click', () => abrirBoleto(b.dataset.boleto)));


// Primeira coisa da tela inicial: o que precisa de você agora. Sai da mesma
// lista do sino, que já vem ordenada por urgência — aqui ficam os três
// primeiros, para a ação não morar embaixo da foto.
function painelAtencao() {
  const itens = (estado.avisos?.itens || []).slice(0, 3);
  const proxima = proximaParaPagar();

  if (!itens.length) {
    return `
      <div class="atencao">
        <div class="atencao-topo"><span class="kicker traco">Tudo em dia</span></div>
        <button class="atencao-item ok" data-ir="financeiro">
          <span class="selo">${ICONES.check}</span>
          <span class="texto">
            <strong>Nada pendente por aqui</strong>
            <span>${proxima ? `A próxima parcela vence em ${dataCurta(proxima.vencimento)}.` : 'Contrato quitado.'}</span>
          </span>
          <span class="seta">›</span>
        </button>
      </div>`;
  }

  return `
    <div class="atencao">
      <div class="atencao-topo">
        <span class="kicker traco">Importante</span>
        ${estado.avisos?.itens.length > 3 ? `<button class="botao fantasma" id="ver-todos-avisos" style="width:auto;padding:6px 10px">ver todos (${estado.avisos.itens.length})</button>` : ''}
      </div>
      ${itens.map((n) => `
        <button class="atencao-item ${n.tipo === 'atraso' ? 'urgente' : ''}" data-ir-aviso="${escapar(n.ir)}" ${n.billId ? `data-aviso-boleto="${escapar(n.billId)}"` : ''} ${n.pedidoId ? `data-aviso-pedido="${escapar(n.pedidoId)}"` : ''}>
          <span class="selo">${ICONE_AVISO[n.tipo] || ICONES.zap}</span>
          <span class="texto">
            <strong>${escapar(n.titulo)}</strong>
            <span>${escapar(n.texto)}</span>
          </span>
          <span class="seta">›</span>
        </button>`).join('')}
    </div>`;
}

function ligarPainelAtencao() {
  app.querySelector('#ver-todos-avisos')?.addEventListener('click', telaAvisos);
  app.querySelectorAll('[data-ir-aviso]').forEach((b) => b.addEventListener('click', async () => {
    const destino = b.dataset.irAviso;
    if (destino === 'pedidos') return b.dataset.avisoPedido ? telaPedido(b.dataset.avisoPedido) : telaMeusPedidos();
    await irPara(destino);
    if (b.dataset.avisoBoleto) abrirBoleto(b.dataset.avisoBoleto);
  }));
}

// ---------- aba: início ------------------------------------------------------
/**
 * ADESÃO CANCELADA (A7, Dani 13/11/2026): entra no portal, vê o que é dela, abre pedido e paga os boletos
 * que existirem (inclusive os de negociação) — mas não faz compra nova: convites, boleto único e
 * antecipação somem da tela (e a API recusa do mesmo jeito).
 */
const adesaoCancelada = () => estado.eu?.situacao === 'cancelada';
const MSG_SEM_COMPRA = 'Sua adesão foi cancelada, então compras novas não estão disponíveis.';

function faixaAdesaoCancelada() {
  if (!adesaoCancelada()) return '';
  const quando = estado.eu?.canceladaEm ? ` em ${dataCurta(String(estado.eu.canceladaEm).slice(0, 10))}` : '';
  return `<div class="faixa alerta"><div><b>Sua adesão foi cancelada${quando}.</b> Você continua vendo o seu
    financeiro e o seu contrato, pode abrir pedidos em <b>Preciso de ajuda</b> e pagar os boletos que estiverem em
    aberto. Compras novas (convites, boleto único e antecipação) não estão disponíveis.</div></div>`;
}

function abaInicio() {
  const t = estado.turma;
  const { resumo } = estado.financeiro;
  const proxima = proximaParaPagar();
  const dias = diasAte(t.dataEvento);
  const curso = cursoDe(estado.eu?.curso);

  moldura(`
    ${faixaAdesaoCancelada()}
    ${painelAtencao()}
    <div id="aviso-assinar"></div>
    <div id="aviso-cancelamento-parado"></div>

    <div class="frase">
      <div class="simbolo">
        <svg viewBox="0 0 24 24" aria-hidden="true">${curso.svg}</svg>
      </div>
      <div>
        <p>${frasePintada(curso.frase)}</p>
        <div class="kicker curso">${escapar(estado.eu?.curso || curso.nome)}</div>
      </div>
    </div>

    <div class="cartao">
      <div class="kicker traco">Baile de gala</div>
      <h2 class="serif" style="margin:6px 0 2px;font-size:32px">${DATAS_EM_BREVE ? EM_BREVE : dataLonga(t.dataEvento)}</h2>
      <p style="margin:0;color:var(--texto-suave)">${DATAS_EM_BREVE
        ? 'A equipe está fechando as datas com a comissão da turma. Assim que confirmar, aparece aqui.'
        : `${escapar(t.espaco || t.cidade)} · ${escapar(t.cidade)}`}</p>
      <div class="contagem">
        ${DATAS_EM_BREVE ? '' : `<div><b>${dias}</b><span>dias para o baile</span></div>`}
        <div><b>${t.formandos}</b><span>formandos na turma</span></div>
        <div><b>${resumo.parcelasPagas}/${resumo.parcelas}</b><span>parcelas pagas</span></div>
      </div>
    </div>

    <div class="colunas duas">
      ${cartaoDestaque(proxima)}
      <div class="cartao">
        <div class="kicker">Seu contrato</div>
        <div class="dado"><span>Total</span><b>${brl(resumo.contratado)}</b></div>
        <div class="dado"><span>Pago</span><b>${brl(resumo.pago)}</b></div>
        <div class="dado"><span>Em aberto</span><b>${brl(resumo.emAberto + resumo.emAtraso + (resumo.emAnalise || 0) + resumo.aEmitir)}</b></div>
        <div class="barra"><i style="width:${(resumo.contratado ? Math.min(100, (resumo.pago / resumo.contratado) * 100) : 0).toFixed(1)}%"></i></div>
        <button class="botao secundario" data-ir="financeiro">Ver financeiro</button>
      </div>
    </div>

    ${notaRodape()}
  `, estado.eu?.turma ? `Turma ${estado.eu.turma.codigo} · ${escapar(t.curso)}` : '');

  ligarBoletos();
  ligarPainelAtencao();
  carregarCancelamentoParado();
  app.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.ir)));
  carregarParaAssinar();
}

/**
 * "PARA ASSINAR" (D3, 16/11/2026 — mudou de lugar em 17/11/2026).
 *
 * Tudo o que falta assinar: o aditivo dos convites extras e o aditivo de
 * cancelamento, cada um com o botão que abre o documento.
 *
 * ━━ POR QUE SÃO DUAS TELAS (decisão do Dani, 17/11/2026) ━━
 *
 * Até aqui a lista inteira, com os botões, ficava no topo do Início. Mas o
 * Início é a tela de chegada, e o lugar onde o formando procura documento é
 * "Contrato e convites" — é lá que ele já vê o termo e os aditivos. Então:
 *
 *   · no INÍCIO fica só o AVISO de que há algo pendente, que leva para a aba;
 *   · na aba CONTRATO E CONVITES fica a LISTA com os botões de assinar.
 *
 * As duas saem da MESMA função e da mesma busca, e cada tela pega só a sua
 * metade: numa visita existe `#aviso-assinar` (Início) ou `#para-assinar`
 * (Contrato e convites), nunca os dois. A busca é refeita a cada visita de
 * propósito, e não guardada: a pessoa assina numa aba do DocuSeal e volta para
 * cá, e uma lista guardada continuaria cobrando um documento já assinado.
 * Custa pouco porque isto roda DEPOIS da tela — se falhar, nada aparece, nem o
 * aviso nem a lista, e o resto do portal segue de pé.
 */
// ---------- Fluxo N (21/12/2026): o cancelamento que ele começou e não terminou ----------
/** Anota no CRM a tela do caminho do cancelamento em que o formando está. Nunca atrapalha a tela. */
function anotarTelaDoCancelamento(tela, extra = {}) {
  chamar('/cancelamento/rascunho', { method: 'POST', body: JSON.stringify({ tela, ...extra }) }).catch(() => {});
}

/** No Início: "você começou um cancelamento e não terminou", com o prazo e as duas saídas. */
async function carregarCancelamentoParado() {
  const caixa = app.querySelector('#aviso-cancelamento-parado');
  if (!caixa) return;
  let r = null;
  try { r = await chamar('/cancelamento/rascunho'); } catch { return; }
  if (!r || r.status !== 'andamento' || !app.contains(caixa)) return;
  caixa.innerHTML = `
    <div class="atencao">
      <div class="atencao-topo"><span class="kicker traco">Pedido de cancelamento não concluído</span></div>
      <div class="faixa" style="margin:6px 0"><div>Você começou um pedido de cancelamento e não terminou.${r.prazo ? ` Se não for concluído até <b>${dataCurta(r.prazo)}</b>, ele é arquivado` : ' Se não for concluído, ele é arquivado'} e a sua contratação continua valendo.</div></div>
      <div class="acoes dupla">
        <button class="botao secundario" id="parado-continuar">Continuar de onde parei</button>
        <button class="botao" id="parado-manter">Quero manter a minha formatura</button>
      </div>
    </div>`;
  caixa.querySelector('#parado-continuar').addEventListener('click', () => telaCancelamentoAviso());
  caixa.querySelector('#parado-manter').addEventListener('click', async () => {
    await chamar('/cancelamento/rascunho/desistir', { method: 'POST', body: '{}' }).catch(() => {});
    caixa.innerHTML = '';
    folhaFormaturaMantida();
  });
}

async function carregarParaAssinar() {
  const aviso = app.querySelector('#aviso-assinar');
  const lista = app.querySelector('#para-assinar');
  if (!aviso && !lista) return;

  let docs = [];
  try { docs = (await chamar('/para-assinar')) || []; } catch { return; }
  if (!Array.isArray(docs) || !docs.length) return;

  const quantos = docs.length === 1 ? 'Falta 1 documento' : `Faltam ${docs.length} documentos`;

  // O aviso do Início: uma linha só, no mesmo formato dos outros avisos, que
  // leva para a aba onde se assina. Não repete os títulos dos documentos —
  // quem precisa deles abre a aba.
  if (aviso && app.contains(aviso)) {
    aviso.innerHTML = `
      <div class="atencao">
        <div class="atencao-topo"><span class="kicker traco">Para assinar</span></div>
        <button class="atencao-item urgente" data-ir="contrato">
          <span class="selo">${ICONES.zap}</span>
          <span class="texto">
            <strong>${quantos} com a sua assinatura</strong>
            <span>Abrir Contrato e convites para assinar</span>
          </span>
          <span class="seta">›</span>
        </button>
      </div>`;
    aviso.querySelector('[data-ir]')?.addEventListener('click', () => irPara('contrato'));
  }

  if (lista && app.contains(lista)) {
    lista.innerHTML = `
      <div class="cartao para-assinar">
        <div class="kicker">Para assinar</div>
        <p style="margin:4px 0 10px;color:var(--texto-suave)">${quantos} com a sua assinatura.</p>
        ${docs.map((d) => `
          <div class="para-assinar-item">
            <div>
              <b>${escapar(d.titulo)}</b>
              <span class="convite-sub">${escapar(d.descricao || '')}${d.desde ? ` · desde ${dataCurta(String(d.desde).slice(0, 10))}` : ''}</span>
            </div>
            <a class="botao" href="${escapar(d.url)}" target="_blank" rel="noopener">Assinar</a>
          </div>`).join('')}
      </div>`;
  }
}

// ---------- aba: financeiro --------------------------------------------------
// Mesmos recortes dos chips da Área do Cliente (Todas · Vencidas · Aguardando ·
// Pendentes · Pagas), com os nomes que valem para formatura.
const FILTROS = [
  { id: 'todas', rotulo: 'Todas', teste: () => true },
  { id: 'vencidas', rotulo: 'Vencidas', teste: (b) => b.status === 'em_atraso' || b.status === 'em_analise' },
  { id: 'aguardando', rotulo: 'Aguardando', teste: (b) => b.status === 'em_aberto' },
  { id: 'programadas', rotulo: 'Programadas', teste: (b) => b.status === 'agendado' || b.status === 'nao_gerado' },
  { id: 'pagas', rotulo: 'Pagas', teste: (b) => b.status === 'pago' },
];

function abaFinanceiro() {
  const { resumo, boletos } = estado.financeiro;
  // o boleto único mora numa seção própria; a lista é das parcelas do contrato
  const parcelas = boletos.filter((b) => !b.unico);
  // boleto único que expirou some daqui: as parcelas dele voltam para a lista
  const unicos = boletos.filter((b) => b.unico && b.status === 'em_aberto');
  const pct = resumo.contratado ? Math.min(100, (resumo.pago / resumo.contratado) * 100) : 0;
  const filtro = FILTROS.find((f) => f.id === estado.filtro) || FILTROS[0];
  const lista = parcelas.filter(filtro.teste).sort((a, b) => (filtro.id === 'pagas' ? -1 : 1) * a.vencimento.localeCompare(b.vencimento));
  const proxima = proximaParaPagar();
  const podeAntecipar = temRecurso('boletoUnico') && !adesaoCancelada()
    && parcelas.some((b) => !b.unicoAtivo && ['em_aberto', 'em_atraso', 'agendado', 'nao_gerado'].includes(b.status));

  const emAberto = resumo.emAberto + resumo.emAtraso + (resumo.emAnalise || 0) + resumo.aEmitir;
  // As parcelas que o valor "Em aberto" ao lado REALMENTE soma: as que existem
  // e não foram pagas. O contrato pode ter mais — a soma nunca inclui parcela
  // que ainda não virou boleto, porque ela não tem valor conhecido. Contar as do
  // contrato aqui fazia a tela dizer "R$ 825,37 · 12 parcelas" quando só três
  // existiam, sugerindo R$ 68 cada. Quem fala do contrato é a nota do rodapé.
  const aPagarAgora = parcelas.filter((b) => b.status !== 'pago').length;
  // Quanto do contrato ainda não virou boleto — a nota do rodapé só aparece se
  // houver diferença, para não poluir quem já tem tudo emitido.
  const porGerar = Math.max(0, (resumo.parcelas || parcelas.length) - parcelas.length);
  const atrasadas = boletos.filter((b) => b.status === 'em_atraso');
  const emAnalise = boletos.filter((b) => b.status === 'em_analise');
  const negociar = atrasadas.length > MAX_VENCIDAS_SEM_EQUIPE;
  const diasMaisAntiga = atrasadas.length
    ? Math.max(...atrasadas.map((b) => Math.abs(diasAte(b.vencimento))))
    : 0;
  // prazo de rescisão por inadimplência, do termo de adesão (cláusula 17.1)
  const { diasInadimplenciaRescisao = 90 } = estado.config?.contrato || {};

  moldura(`
    <div class="hero-financeiro">
      <div class="kicker">Total do contrato · turma ${escapar(estado.eu?.turma?.codigo || '')}</div>
      <div class="total">${brl(resumo.contratado)}</div>
      <div class="par">
        <div>
          <div class="rot">Pago</div>
          <b class="ok">${brl(resumo.pago)}</b>
          <small>${resumo.parcelasPagas} parcela${resumo.parcelasPagas === 1 ? '' : 's'}</small>
        </div>
        <div>
          <div class="rot">Em aberto</div>
          <b>${brl(emAberto)}</b>
          <small>${aPagarAgora} parcela${aPagarAgora === 1 ? '' : 's'}</small>
        </div>
      </div>
      <div class="trilho"><i style="width:${pct.toFixed(1)}%"></i></div>
      <div class="pct">${pct.toFixed(0)}% pago</div>
      ${atrasadas.length > 1 ? `
        <div class="atraso">
          <span>${atrasadas.length} parcela${atrasadas.length > 1 ? 's' : ''} em atraso</span>
          <b>${brl(resumo.emAtraso)}</b>
        </div>` : ''}
      ${proxima ? `
        <div class="proxima ${proxima.status === 'em_atraso' ? 'atrasada' : ''}">
          <div>
            <div class="rot" style="font-size:13px;color:rgba(242,233,218,.6)">${proxima.status === 'em_atraso' ? `${escapar(nomeCobranca(proxima))} em atraso` : proxima.unico ? 'Boleto único' : 'Próxima parcela'}</div>
            <div class="valor">${brl(aPagar(proxima))}</div>
            <div class="quando">${escapar(apoioCobranca(proxima))} · ${proxima.status === 'em_atraso' ? 'venceu' : 'vence'} em ${dataCurta(proxima.vencimento)}${proxima.status === 'em_atraso' && proxima.encargosHoje ? ' · valor com encargos até hoje' : ''}</div>
          </div>
          <button class="botao" data-boleto="${escapar(proxima.id)}">${proxima.status === 'em_atraso' && temRecurso('segundaVia') ? 'Gerar 2ª via' : proxima.status === 'em_aberto' ? 'Ver boleto' : 'Ver parcela'}</button>
        </div>` : ''}
    </div>

    <div id="acordo-proposto"></div>

    ${atrasadas.length ? `
      <div class="faixa alerta">
        <div>
          <b>${atrasadas.length === 1 ? 'Uma parcela vencida' : `${atrasadas.length} parcelas vencidas`}${diasMaisAntiga >= 30 ? ` — a mais antiga há ${diasMaisAntiga} dias` : ''}.</b>
          ${temNoContrato('8.1') ? `Enquanto houver parcela em aberto, a participação nos eventos, ensaios e a retirada de
          convites ficam suspensas ${clausula("8.1")}.` : ''}
          ${diasMaisAntiga >= 60 ? ` Acima de ${diasInadimplenciaRescisao} dias o contrato pode ser rescindido ${clausula("17.1", "")}.` : ''}
          <b>Já pagou?</b> Anexe o comprovante na parcela que a equipe confere.
        </div>
      </div>
      <div class="acoes ${negociar ? 'dupla' : ''}" style="margin-bottom:12px">
        ${negociar ? '<button class="botao secundario" id="negociar">Quero falar com a equipe e negociar</button>' : ''}
        <button class="botao secundario" data-boleto="${escapar(atrasadas[0].id)}">${atrasadas.length === 1 ? 'Ver a parcela vencida' : 'Ver a vencida mais antiga'}</button>
      </div>` : ''}

    ${emAnalise.length ? `
      <div class="faixa ouro">
        <div>${emAnalise.length === 1 ? 'Uma parcela vencida está' : `${emAnalise.length} parcelas vencidas estão`}
        <b>em análise</b>: você anexou o comprovante e a equipe está conferindo. Assim que a baixa sair, a
        situação muda sozinha.</div>
      </div>` : ''}

    <div class="acoes-financeiro">
      ${podeAntecipar ? `
        <button class="acao-financeira" id="antecipar">
          <span class="ico">${ICONES.antecipar}</span>
          <span><strong>Antecipar ou quitar</strong><span class="desc">Boleto único na hora</span></span>
        </button>` : ''}
      ${temRecurso('trocaVencimento') && !adesaoCancelada() ? `
        <button class="acao-financeira" id="trocar-vencimento">
          <span class="ico">${ICONES.calendario}</span>
          <span><strong>Mudar o dia do vencimento</strong><span class="desc">Escolha o dia do mês que combina com você</span></span>
        </button>` : ''}
      <button class="acao-financeira" id="ver-extrato">
        <span class="ico">${ICONES.extrato}</span>
        <span><strong>Extrato e comprovantes</strong><span class="desc">O que você pagou e o que anexou</span></span>
      </button>
      ${temRecurso('informeIr') ? `
      <button class="acao-financeira" id="informe-ir">
        <span class="ico">${ICONES.informe}</span>
        <span><strong>Informe de pagamentos</strong><span class="desc">Para a declaração anual</span></span>
      </button>` : ''}
    </div>

    ${unicos.length ? `
      <div class="secao-titulo">Boleto único</div>
      <div class="lista" style="margin-bottom:14px">${unicos.map(itemBoleto).join('')}</div>` : ''}

    <div class="titulo-linha">
      <div class="secao-titulo" style="margin:0">Minhas parcelas</div>
      <div class="visao">
        ${VISOES.map((v) => `<button data-visao="${v.id}" class="${v.id === estado.visao ? 'ativo' : ''}">${v.rotulo}</button>`).join('')}
      </div>
    </div>
    <div class="filtros">
      ${FILTROS.map((f) => {
        const n = parcelas.filter(f.teste).length;
        // chip com contagem zero só ocupa espaço para dizer que não há nada
        if (!n && f.id !== 'todas' && f.id !== estado.filtro) return '';
        return `<button data-filtro="${f.id}" class="${f.id === estado.filtro ? 'ativo' : ''}"><i class="ponto p-${f.id}"></i>${f.rotulo} · ${n}</button>`;
      }).join('')}
    </div>
    ${lista.length ? agruparParcelas(lista)
      : '<div class="cartao plano"><div class="vazio">Nenhuma parcela nesta situação.</div></div>'}

    ${boletos.some((b) => b.taxaBoleto) ? `<p class="rodape-nota">Cada boleto soma a <b>taxa administrativa de gestão de conta</b> prevista no seu contrato.</p>` : ''}
    ${porGerar ? `<p class="rodape-nota">Seu contrato tem <b>${resumo.parcelas} parcelas</b>. Aqui aparecem as <b>${parcelas.length}</b> já emitidas — as outras ${porGerar} entram na lista conforme os boletos forem gerados. Nada a fazer por enquanto.</p>` : ''}
    <p class="rodape-nota">As parcelas <b>programadas</b> ainda não têm boleto — ele é gerado alguns dias antes do vencimento. Para pagar antes, use <b>Antecipar ou quitar</b>: o boleto único sai na hora.</p>
    ${notaRodape()}
  `, `${resumo.parcelasPagas} de ${resumo.parcelas} parcelas pagas`);

  app.querySelectorAll('[data-filtro]').forEach((b) => b.addEventListener('click', () => { estado.filtro = b.dataset.filtro; abaFinanceiro(); }));
  app.querySelectorAll('[data-visao]').forEach((b) => b.addEventListener('click', () => { guardarVisao(b.dataset.visao); abaFinanceiro(); }));
  app.querySelector('#antecipar')?.addEventListener('click', simulacaoAntecipacao);
  app.querySelector('#negociar')?.addEventListener('click', formularioNegociacao);
  app.querySelector('#trocar-vencimento')?.addEventListener('click', telaTrocarVencimento);
  app.querySelector('#ver-extrato')?.addEventListener('click', telaExtrato);
  app.querySelector('#informe-ir')?.addEventListener('click', telaInformeIr);
  ligarBoletos();
  carregarAcordoProposto();
}

// ---------- acordo proposto pela equipe (21/12/2026) -------------------------
/**
 * ACORDO (B6 da renegociação). A equipe monta a proposta no CRM; aqui o
 * formando vê o que entra, o que paga e quando, e aceita. Aceitar emite os
 * boletos do acordo na hora e cancela as parcelas que entraram nele — por isso
 * a confirmação diz isso com todas as letras antes. Roda DEPOIS da tela: se
 * falhar, nada aparece e o resto do Financeiro segue de pé.
 */
async function carregarAcordoProposto() {
  const caixa = app.querySelector('#acordo-proposto');
  if (!caixa || !temRecurso('acordo') || adesaoCancelada()) return;
  let r = null;
  try { r = await chamar('/acordo'); } catch { return; }
  const a = r?.acordo;
  if (!a || !app.contains(caixa)) return;
  const n = a.plano?.boletos?.length || 1;
  caixa.innerHTML = `
    <div class="atencao" style="margin-bottom:14px">
      <div class="atencao-topo"><span class="kicker traco">Proposta de acordo da equipe</span></div>
      <div class="faixa ouro" style="margin:6px 0">
        <div>
          ${(a.resumo || []).map((l) => `<div>${escapar(l)}</div>`).join('')}
          ${a.aceitarAte ? `<div style="margin-top:6px">Aceite até <b>${dataCurta(a.aceitarAte)}</b>. Até lá, nada muda nas suas parcelas.</div>` : ''}
        </div>
      </div>
      <div class="acoes"><button class="botao" id="aceitar-acordo">Aceitar o acordo</button></div>
    </div>`;
  caixa.querySelector('#aceitar-acordo').addEventListener('click', () => confirmarAcordo(a, n));
}

function confirmarAcordo(a, n) {
  abrirFolha(`
    <h2>Aceitar o <em>acordo</em></h2>
    <div class="sub">${(a.resumo || []).map((l) => escapar(l)).join('<br>')}</div>
    <div class="faixa alerta"><div>Ao aceitar, ${n === 1 ? 'o boleto do acordo é gerado' : `os ${n} boletos do acordo são gerados`} agora e as parcelas
    que entraram nele são canceladas: depois disso, pague só ${n === 1 ? 'o boleto' : 'os boletos'} do acordo.</div></div>
    <div class="acoes dupla">
      <button class="botao" id="sim-acordo">Aceitar e gerar ${n === 1 ? 'o boleto' : 'os boletos'}</button>
      <button class="botao fantasma" data-fechar-folha>Agora não</button>
    </div>`, (el) => {
    el.querySelector('#sim-acordo').addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true; b.textContent = 'Gerando…';
      try {
        await chamar(`/acordo/${encodeURIComponent(a.id)}/aceitar`, { method: 'POST', body: '{}' });
        estado.financeiro = await chamar('/financeiro').catch(() => estado.financeiro);
        abrirFolha(`<h2>Acordo <em>feito</em></h2>
          <div class="sub">${n === 1 ? 'O boleto do acordo já está' : 'Os boletos do acordo já estão'} no seu Financeiro e também vão por e-mail.
          As parcelas que entraram no acordo foram canceladas.</div>
          <div class="acoes"><button class="botao" data-fechar-folha>Ver o Financeiro</button></div>`);
        abaFinanceiro();
      } catch (err) {
        abrirFolha(`<h2>Não deu para <em>aceitar</em></h2>
          <div class="faixa alerta"><div>${escapar(motivoDoErroDaTroca(err))}</div></div>
          <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>`);
      }
    });
  });
}

// ---------- mudar o dia do vencimento ---------------------------------------
/**
 * TROCA DO DIA DO VENCIMENTO (14/12/2026).
 *
 * Nasceu do pedido SOL-2026-0041 ("quero alterar o vencimento das parcelas do
 * dia 10 para o dia 29"), que caiu em "Outro assunto" por não ter onde
 * encaixar.
 *
 * Quem decide é o servidor, sempre: quais dias oferecer, se este formando pode,
 * e o que cada parcela passa a ter. A tela não recalcula nada — se ela chutasse
 * as datas, a prévia e o resultado discordariam no primeiro feriado.
 *
 * Trocar o dia NÃO cancela boleto e NÃO cria boleto novo: as cobranças que
 * ainda não foram emitidas mudam de data na operadora. Por isso o valor não
 * muda e não entra taxa nenhuma.
 */
async function telaTrocarVencimento() {
  if (adesaoCancelada()) return avisar(MSG_SEM_COMPRA);
  const emitidas = (estado.financeiro?.boletos || [])
    .filter((b) => !b.unico && ['em_aberto', 'em_atraso'].includes(b.status));
  if (!emitidas.length) return escolherDiaVencimento();
  perguntarSeJaPagou(emitidas, {
    naoPagou: escolherDiaVencimento,
    // A troca não mexe em boleto já emitido: quem pagou um que ainda ia vencer
    // segue adiante. Com vencida no meio, espera o banco confirmar, porque o
    // servidor não troca o dia de quem tem parcela vencida.
    jaPagou: emitidas.some((b) => b.status === 'em_atraso') ? null : escolherDiaVencimento,
  });
}

async function escolherDiaVencimento() {
  abrirFolha('<div class="vazio">Conferindo as suas parcelas…</div>');
  let s;
  try {
    s = await chamar('/vencimento');
  } catch (err) {
    return abrirFolha(`<h2>Mudar o dia do <em>vencimento</em></h2>
      <div class="faixa alerta"><div>${escapar(motivoDoErroDaTroca(err))}</div></div>
      <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>`);
  }

  // Não pode: diz o motivo exato e o caminho de saída — nunca "não é possível".
  if (!s.pode) {
    const vencida = estado.financeiro?.boletos?.find((b) => b.status === 'em_atraso');
    return abrirFolha(`
      <h2>Mudar o dia do <em>vencimento</em></h2>
      <div class="faixa alerta"><div>${escapar(s.bloqueio?.mensagem || 'Não dá para trocar o dia agora.')}</div></div>
      <div class="acoes ${vencida ? 'dupla' : ''}">
        ${vencida ? `<button class="botao" data-boleto="${escapar(vencida.id)}">Ver a parcela vencida</button>` : ''}
        <button class="botao fantasma" data-fechar-folha>Fechar</button>
      </div>`, (el) => {
      el.querySelectorAll('[data-boleto]').forEach((b) => b.addEventListener('click', () => {
        abrirBoleto(b.dataset.boleto);
      }));
    });
  }

  // H (21/12/2026): já pediu e falta assinar? Mostra o aditivo aberto antes da grade.
  if (s.aguardando && !s._escolherOutro) {
    const a = s.aguardando;
    return abrirFolha(`
      <h2>Falta <em>assinar</em></h2>
      <div class="sub">Você pediu para as suas parcelas vencerem <b>todo dia ${a.diaNovo}</b>. Para valer, assine o aditivo
      ${a.assinarAte ? `até <b>${dataCurta(a.assinarAte)}</b>` : ''}. Até lá, nada muda nas suas parcelas.</div>
      <div class="acoes dupla">
        ${a.url ? `<a class="botao" href="${escapar(a.url)}" target="_blank" rel="noopener">Assinar o aditivo</a>` : ''}
        <button class="botao secundario" id="outro-dia">Escolher outro dia</button>
      </div>
      <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
      <p class="rodape-nota">O link também está no seu e-mail e em "Para assinar", no início. Escolher outro dia troca este aditivo por um novo.</p>
    `, (el) => {
      el.querySelector('#outro-dia')?.addEventListener('click', () => { s._escolherOutro = true; escolherDiaDaGrade(s); });
    });
  }
  return escolherDiaDaGrade(s);
}

/** A grade dos dias 1 a 31 (separada para o "Escolher outro dia" do aditivo aberto). */
function escolherDiaDaGrade(s) {
  const dias = s.diasOferecidos || [];
  abrirFolha(`
    <h2>Mudar o dia do <em>vencimento</em></h2>
    <div class="sub">
      ${s.diaAtual ? `Hoje as suas parcelas vencem <b>todo dia ${s.diaAtual}</b>. ` : ''}
      Escolha o dia do mês que combina com você. O valor das parcelas não muda, e as próximas — inclusive
      as que ainda não têm boleto — já nascem no dia novo.
    </div>
    ${s.proxima && s.proxima.emitida ? `
      <div class="faixa ouro"><div>O boleto da parcela de <b>${dataCurta(s.proxima.vencimento)}</b> já foi emitido e está
      com você. A troca começa a valer na parcela seguinte.</div></div>` : ''}
    ${s.taxa > 0 ? `<div class="faixa alerta"><div>O seu contrato prevê uma taxa de <b>${brl(s.taxa)}</b> pela
      reprogramação, somada à primeira parcela que muda de data. Ela aparece no resumo antes de você confirmar.</div></div>` : ''}
    <div class="grade-dias">
      ${dias.map((d) => `<button class="dia-venc ${d === s.diaAtual ? 'atual' : ''}" data-dia="${d}" ${d === s.diaAtual ? 'disabled' : ''}>${d}</button>`).join('')}
    </div>
    <p class="rodape-nota">Nos meses que não têm o dia escolhido (29, 30 ou 31), a parcela vence no último dia do mês — em fevereiro, no dia 28.</p>
    <p class="rodape-nota">A troca é feita por um aditivo ao seu contrato: depois de escolher, você assina pelo celular e as datas mudam na hora.</p>
    <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
  `, (el) => {
    el.querySelectorAll('[data-dia]').forEach((b) => b.addEventListener('click', () => previaTrocaVencimento(Number(b.dataset.dia), s)));
  });
}

/**
 * O porquê de a troca não ter dado certo, numa frase (Dani, 21/12/2026: nunca um
 * "não foi possível" sem motivo). Com resposta do servidor, a frase dele, que já
 * traduz a Vindi. Sem resposta, é a conexão.
 */
function motivoDoErroDaTroca(err) {
  return err?.corpo?.message || err?.detalhe || (err?.status ? err?.message : null)
    || 'Não conseguimos falar com o servidor agora. Confira a sua internet e tente de novo.';
}

/** A prévia: parcela por parcela, a data de antes e a de depois. Vem do servidor. */
async function previaTrocaVencimento(dia, situacao) {
  abrirFolha('<div class="vazio">Calculando as datas novas…</div>');
  let p;
  try {
    p = await chamar('/vencimento/simular', { method: 'POST', body: JSON.stringify({ dia }) });
  } catch (err) {
    return abrirFolha(`
      <h2>Mudar o dia do <em>vencimento</em></h2>
      <div class="faixa alerta"><div>${escapar(motivoDoErroDaTroca(err))}</div></div>
      <div class="acoes dupla">
        <button class="botao secundario" id="voltar-dias">Escolher outro dia</button>
        <button class="botao fantasma" data-fechar-folha>Fechar</button>
      </div>`, (el) => {
      el.querySelector('#voltar-dias')?.addEventListener('click', telaTrocarVencimento);
    });
  }

  const linhas = (p.mudancas || []).map((m) => `
    <div class="dado">
      <span>${m.numero ? `Parcela ${m.numero}` : 'Parcela'}</span>
      <b>${dataCurta(m.de)} → ${dataCurta(m.para)}</b>
    </div>`).join('');

  abrirFolha(`
    <h2>Confirmar o dia <em>${dia}</em></h2>
    <div class="sub">${p.primeira
      ? `A sua próxima parcela passa de <b>${dataCurta(p.primeira.de)}</b> para <b>${dataCurta(p.primeira.para)}</b>.`
      : ''} ${p.mudancas.length === 1 ? 'Uma parcela muda de data.' : `${p.mudancas.length} parcelas mudam de data.`}</div>

    <div class="cartao resumo-compra">${linhas}</div>
    <div class="faixa info"><div>Para valer, você assina um <b>aditivo</b> ao seu contrato com estas datas. As parcelas só mudam depois da assinatura.</div></div>

    ${p.taxa > 0 ? `<div class="faixa alerta"><div>Taxa de reprogramação prevista no contrato: <b>${brl(p.taxa)}</b>, somada à parcela de <b>${dataCurta(p.primeira?.para)}</b>.</div></div>` : ''}
    ${p.aproximacao ? `
      <div class="faixa ouro"><div>Com a troca, a cobrança de <b>${dataCurta(p.aproximacao.de)}</b> e a de
      <b>${dataCurta(p.aproximacao.para)}</b> ficam a ${p.aproximacao.dias} dia${p.aproximacao.dias === 1 ? '' : 's'} uma da outra.
      Isso acontece uma vez só — depois o ritmo volta a ser mensal.</div></div>` : ''}
    ${(p.explicacoes || []).filter((f) => !f.startsWith('Atenção:') && !f.startsWith('O seu contrato prevê')).map((f) => `<p class="rodape-nota">${escapar(f)}</p>`).join('')}

    <div class="acoes dupla">
      <button class="botao" id="confirmar-venc">${p.precisaAprovacao ? 'Enviar para a equipe' : 'Continuar para assinar'}</button>
      <button class="botao fantasma" id="voltar-dias">Escolher outro dia</button>
    </div>
  `, (el) => {
    el.querySelector('#voltar-dias')?.addEventListener('click', telaTrocarVencimento);
    el.querySelector('#confirmar-venc')?.addEventListener('click', () => aplicarTrocaVencimento(dia, el.querySelector('#confirmar-venc'), situacao));
  });
}

/** Executa. O botão trava no clique: duas chamadas mexeriam duas vezes nas mesmas cobranças. */
async function aplicarTrocaVencimento(dia, botao, situacao) {
  if (botao) { botao.disabled = true; botao.textContent = 'Preparando o aditivo…'; }
  let r;
  try {
    r = await chamar('/vencimento', { method: 'POST', body: JSON.stringify({ dia }) });
  } catch (err) {
    // Sempre o PORQUÊ (Dani, 21/12/2026): a frase vem do servidor, que traduz o erro
    // da Vindi. Sem resposta dele, é a conexão — e isso também se diz.
    return abrirFolha(`
      <h2>Não deu para preparar a <em>troca</em></h2>
      <div class="faixa alerta"><div>${escapar(motivoDoErroDaTroca(err))}</div></div>
      <div class="acoes dupla">
        <button class="botao" id="tentar-de-novo">Tentar de novo</button>
        <button class="botao secundario" id="pedir-ajuda">Preciso de ajuda</button>
      </div>
      <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>`, (el) => {
      el.querySelector('#tentar-de-novo').addEventListener('click', () => previaTrocaVencimento(dia, situacao));
      el.querySelector('#pedir-ajuda').addEventListener('click', () => telaAjuda());
    });
  }

  // H (21/12/2026): nada mudou ainda — falta assinar. O "Para assinar" do início
  // passa a mostrar o aditivo; as datas mudam quando ele assinar.
  if (typeof carregarParaAssinar === 'function') carregarParaAssinar();
  abrirFolha(`
    <h2>Falta só <em>assinar</em></h2>
    <div class="sub">Preparamos o aditivo com as suas parcelas no <b>dia ${dia}</b>. Assine até
    <b>${dataCurta(r.assinarAte)}</b> e as datas mudam na hora. Se não assinar até lá, nada muda.</div>
    <div class="dados">
      ${(r.mudancas || []).map((m) => `
        <div class="dado"><span>${m.numero ? `Parcela ${m.numero}` : 'Parcela'}</span><b>${dataCurta(m.de)} → ${dataCurta(m.para)}</b></div>`).join('')}
    </div>
    ${r.taxa > 0 ? `<div class="faixa alerta"><div>A taxa de reprogramação de <b>${brl(r.taxa)}</b> entra somada à primeira parcela com a data nova.</div></div>` : ''}
    ${r.substituiu ? '<div class="faixa ouro"><div>O aditivo que você tinha pedido antes deixou de valer: vale este.</div></div>' : ''}
    <div class="acoes ${r.url ? 'dupla' : ''}">
      ${r.url ? `<a class="botao" href="${escapar(r.url)}" target="_blank" rel="noopener">Assinar agora</a>` : ''}
      <button class="botao ${r.url ? 'fantasma' : ''}" data-fechar-folha>${r.url ? 'Depois' : 'Fechar'}</button>
    </div>
    <p class="rodape-nota">${r.emailEnviado ? 'Mandamos o link também para o e-mail cadastrado no seu contrato. ' : ''}Ele fica em "Para assinar", no início, até ${dataCurta(r.assinarAte)}.</p>
  `);
}

// ---------- antecipar / quitar ----------------------------------------------
// Decisão da equipe: o portal emite o boleto único na hora, sem aprovação caso a
// caso. A conta vem do servidor (/financeiro/antecipar/simular) — é a mesma que
// gera o boleto, então o valor da simulação é o valor do boleto. Parcela em dia
// entra pelo valor de face; vencida, com o juro de mora corrido até o
// vencimento do boleto único.
async function simulacaoAntecipacao() {
  if (adesaoCancelada()) return avisar(MSG_SEM_COMPRA);
  const abertas = estado.financeiro.boletos
    .filter((b) => !b.unico && !b.unicoAtivo && ['em_aberto', 'em_atraso', 'agendado', 'nao_gerado'].includes(b.status))
    .sort((a, b) => a.parcela - b.parcela);
  const vencidas = abertas.filter((b) => b.status === 'em_atraso');

  // O contrato inteiro está na lista? Desde 10/11/2026 o CRM manda também as
  // parcelas que ainda não têm boleto (o bloco de 12 só emite o atual). Quando
  // não consegue contar (boleto extra no mesmo mês), a lista fica curta, e aí
  // "Quitar o contrato" seria mentira: a cliente leria duas parcelas como o
  // contrato todo (Bruna 7510, R$ 515,94 de um contrato de 22 parcelas).
  const totalDoTermo = Number(estado.financeiro.resumo?.parcelas) || 0;
  const noCronograma = estado.financeiro.boletos.filter((b) => !b.unico).length;
  const faltamNoCronograma = totalDoTermo > noCronograma ? totalDoTermo - noCronograma : 0;
  const rotuloTudo = faltamNoCronograma ? 'Pagar os boletos já emitidos' : 'Quitar o contrato';

  const opcoes = [
    { id: '3', rotulo: 'Próximas 3 parcelas', lista: abertas.slice(0, 3) },
    { id: '6', rotulo: 'Próximas 6 parcelas', lista: abertas.slice(0, 6) },
    { id: '12', rotulo: 'Próximas 12 parcelas', lista: abertas.slice(0, 12) },
    { id: 'tudo', rotulo: rotuloTudo, lista: abertas },
  ]
    // sem opção repetida: com 5 parcelas em aberto, "6" e "12" seriam o mesmo que quitar
    .filter((o) => o.lista.length && (o.id === 'tudo' || o.lista.length < abertas.length));

  if (!opcoes.length) return avisar('Suas parcelas em aberto já estão num boleto único');

  abrirFolha('<div class="vazio">Calculando…</div>');
  let sims;
  try {
    sims = await Promise.all(opcoes.map((o) => chamar('/financeiro/antecipar/simular', {
      method: 'POST', body: JSON.stringify({ billIds: o.lista.map((b) => b.id) }),
    })));
  } catch { return abrirFolha('<div class="vazio">Não foi possível simular agora.</div>'); }

  abrirFolha(`
    <h2>Antecipar ou <em>quitar</em></h2>
    <div class="sub">Escolha o que pagar e o boleto único sai na hora, com vencimento em ${sims[0].unico.diasParaVencer} dias.
    A taxa de boleto é cobrada uma vez, e não em cada parcela.</div>

    ${vencidas.length ? `<div class="faixa alerta"><div>${vencidas.length === 1 ? 'A parcela vencida entra' : 'As parcelas vencidas entram'}
      com os juros de mora corridos até o vencimento do boleto único ${clausula("4.3")}.</div></div>` : ''}

    <div class="lista-antecipa">
      ${opcoes.map((o, i) => `
        <button class="opcao-antecipa" data-opcao="${i}">
          <div class="quando">
            <strong>${o.rotulo}</strong>
            <span>${maiuscula(rotuloParcelas(sims[i].unico.parcelas))}${o.id === 'tudo' && !faltamNoCronograma ? ' · todas as que faltam' : ''}</span>
          </div>
          <div class="quanto">
            <b>${brl(sims[i].totalBoleto ?? sims[i].valor)}</b>
            ${sims[i].economiaTaxa > 0 ? `<span class="economia">${brl(sims[i].economiaTaxa)} menos de taxa</span>` : ''}
          </div>
        </button>`).join('')}
    </div>

    ${faltamNoCronograma ? `<p class="rodape-nota">${faltamNoCronograma === 1 ? 'Uma parcela do seu contrato ainda não tem boleto e não entra' : `${faltamNoCronograma} parcelas do seu contrato ainda não têm boleto e não entram`}
      nestas opções. Para quitar o contrato inteiro, fale com a equipe em <b>Preciso de ajuda</b>.</p>` : ''}

    <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
  `, (el) => {
    el.querySelectorAll('[data-opcao]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.opcao);
      const seguir = () => confirmarAntecipacao(opcoes[i], sims[i]);
      // Só as que já têm boleto na mão dele: das outras não há o que ter pago.
      const emitidas = opcoes[i].lista.filter((p) => ['em_aberto', 'em_atraso'].includes(p.status));
      if (!emitidas.length) return seguir();
      perguntarSeJaPagou(emitidas, { naoPagou: seguir, voltar: simulacaoAntecipacao });
    }));
  });
}

function confirmarAntecipacao(opcao, sim) {
  const ps = sim.unico.parcelas;
  const linhaParcela = (p) => `
    <div class="dado">
      <span>Parcela ${p.parcela}${p.vencida ? ' <small>(vencida · com juros)</small>' : p.encargos ? ' <small>(valor da 2ª via)</small>' : ''}</span>
      <b>${brl(p.valor)}</b>
    </div>`;
  // quitar o contrato tem dezenas de parcelas: as primeiras à vista, o resto recolhido
  const visiveis = ps.slice(0, 6);
  const resto = ps.slice(6);

  abrirFolha(`
    <h2>${escapar(opcao.rotulo)}</h2>
    <div class="sub">${maiuscula(rotuloParcelas(ps))} num boleto só</div>

    <div class="secao-titulo">O que entra no boleto</div>
    ${visiveis.map(linhaParcela).join('')}
    ${resto.length ? `
      <details class="faq-item" style="margin-top:8px">
        <summary>e mais ${resto.length} parcela${resto.length > 1 ? 's' : ''}</summary>
        <div style="padding:0 16px 8px">${resto.map(linhaParcela).join('')}</div>
      </details>` : ''}

    <div class="secao-titulo">Boleto único</div>
    ${sim.taxaBoleto ? `<div class="dado"><span>Taxa administrativa <small>(uma só, em vez de ${ps.length})</small></span><b>+ ${brl(sim.taxaBoleto)}${sim.economiaTaxa > 0 ? ` <small class="verde">poupa ${brl(sim.economiaTaxa)}</small>` : ''}</b></div>` : ''}
    <div class="dado"><span>Vencimento</span><b>${dataCurta(sim.vencimento)}</b></div>
    <div class="dado"><span>Total do boleto</span><b class="destaque-valor">${brl(sim.totalBoleto ?? sim.valor)}</b></div>

    <p class="rodape-nota">As parcelas continuam com os boletos delas. Pagando o boleto único, elas são
    quitadas de uma vez; se ele não for pago até o vencimento, é cancelado e nada muda nas parcelas.${ps.some((p) => String(p.id).startsWith('futura-')) ? `
    As parcelas que ainda não têm boleto entram pelo valor de hoje.` : ''}</p>
    <div class="acoes dupla">
      <button class="botao" id="gerar-unico">Gerar boleto único</button>
      <button class="botao secundario" id="voltar-antecipa">Ver outras opções</button>
    </div>
  `, (el) => {
    el.querySelector('#voltar-antecipa').addEventListener('click', simulacaoAntecipacao);
    el.querySelector('#gerar-unico').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Gerando…';
      try {
        const novo = await chamar('/financeiro/antecipar', {
          method: 'POST', body: JSON.stringify({ billIds: ps.map((p) => p.id) }),
        });
        estado.financeiro = await chamar('/financeiro');
        estado.avisos = await chamar('/notificacoes').catch(() => estado.avisos);
        abaFinanceiro();
        avisar('Boleto único gerado');
        abrirBoleto(novo.id);
      } catch (err) {
        e.target.disabled = false; e.target.textContent = 'Gerar boleto único';
        // Igual à 2ª via: endereço que falta não é erro, é um passo que ficou
        // para trás. Nada foi gerado, e as parcelas seguem como estavam.
        if (codigoDoErro(err) === 'endereco_incompleto') {
          return telaEndereco({
            aviso: err.detalhe || err?.corpo?.message || 'Para emitir o boleto, falta o seu endereço.',
            depois: simulacaoAntecipacao,
          });
        }
        avisar('Não foi possível gerar o boleto agora');
      }
    });
  });
}

// Como a lista é mostrada: corrida, agrupada por mês ou por ano. A escolha fica
// no navegador, como o tema.
const VISOES = [
  { id: 'lista', rotulo: 'Lista' },
  { id: 'mes', rotulo: 'Mês' },
  { id: 'ano', rotulo: 'Ano' },
];

const visaoGuardada = () => {
  try {
    const salva = localStorage.getItem('formando_visao');
    if (VISOES.some((v) => v.id === salva)) return salva;
  } catch { /* modo privado */ }
  return 'ano';
};

function guardarVisao(v) {
  estado.visao = v;
  try { localStorage.setItem('formando_visao', v); } catch { /* segue sem lembrar */ }
}

const agruparParcelas = (lista) => (estado.visao === 'lista'
  ? `<div class="lista">${lista.map(itemBoleto).join('')}</div>`
  : estado.visao === 'mes' ? listaPorMes(lista) : listaPorAno(lista));

// Por mês: abre o mês corrente e todo mês com parcela vencida.
function listaPorMes(boletos) {
  const meses = [...new Set(boletos.map((b) => b.vencimento.slice(0, 7)))];
  const mesCorrente = hoje().slice(0, 7);
  return meses.map((mes) => {
    const doMes = boletos.filter((b) => b.vencimento.startsWith(mes));
    const total = doMes.reduce((a, b) => a + aPagar(b), 0);
    const atrasadas = doMes.filter((b) => b.status === 'em_atraso').length;
    return `
      <details class="grupo-ano" ${mes === mesCorrente || atrasadas ? 'open' : ''}>
        <summary>
          <span class="ano mes">${maiuscula(mesAno(`${mes}-01`))}</span>
          <span class="qtd">${doMes.length} parcela${doMes.length === 1 ? '' : 's'}${atrasadas ? ` · <b class="atrasada">${atrasadas} em atraso</b>` : ''}</span>
          <span class="soma">${brl(total)}</span>
        </summary>
        <div class="lista">${doMes.map(itemBoleto).join('')}</div>
      </details>`;
  }).join('');
}

// Com 30+ parcelas a lista vira um paredão: agrupa por ano e abre o ano
// corrente e o que tiver parcela em atraso.
function listaPorAno(boletos) {
  const anos = [...new Set(boletos.map((b) => b.vencimento.slice(0, 4)))];
  if (anos.length === 1) return corpoDoAno(boletos);

  const anoAtual = hoje().slice(0, 4);
  return anos.map((ano) => {
    const doAno = boletos.filter((b) => b.vencimento.startsWith(ano));
    const total = doAno.reduce((a, b) => a + aPagar(b), 0);
    const atrasadas = doAno.filter((b) => b.status === 'em_atraso').length;
    const aberto = ano === anoAtual || atrasadas > 0;
    return `
      <details class="grupo-ano" ${aberto ? 'open' : ''}>
        <summary>
          <span class="ano">${ano}</span>
          <span class="qtd">${doAno.length} parcela${doAno.length === 1 ? '' : 's'}${atrasadas ? ` · <b class="atrasada">${atrasadas} em atraso</b>` : ''}</span>
          <span class="soma">${brl(total)}</span>
        </summary>
        ${corpoDoAno(doAno)}
      </details>`;
  }).join('');
}

// Dentro do ano, o que já foi pago fica recolhido: quem abre o financeiro quer
// ver o que falta, não a lista do que acabou.
function corpoDoAno(doAno) {
  const pagas = doAno.filter((b) => b.status === 'pago');
  const resto = doAno.filter((b) => b.status !== 'pago');
  if (pagas.length < 3 || !resto.length) return `<div class="lista">${doAno.map(itemBoleto).join('')}</div>`;

  const somaPagas = pagas.reduce((a, b) => a + (b.valorPago || b.valor), 0);
  return `
    <details class="grupo-ano">
      <summary>
        <span class="qtd"><b>${pagas.length} parcelas pagas</b> · parcela ${pagas[0].parcela} a ${pagas[pagas.length - 1].parcela}</span>
        <span class="soma">${brl(somaPagas)}</span>
      </summary>
      <div class="lista">${pagas.map(itemBoleto).join('')}</div>
    </details>
    <div class="lista">${resto.map(itemBoleto).join('')}</div>`;
}

// Onde o valor mudou por atraso, a tela explica a conta: o valor da parcela,
// o juro de mora que correu e o total. A conta aparece no momento de pagar uma
// cobrança vencida ou com valor atualizado, não como aviso solto pelo site.
function composicaoAtraso(e, rotuloTotal, taxa = 0) {
  return `
    <div class="dado"><span>Valor da parcela</span><b>${brl(e.valorParcela)}</b></div>
    ${e.multa > 0 ? `<div class="dado"><span>Multa por atraso <small>(${String(e.multaPct).replace('.', ',')}%)</small></span><b>+ ${brl(e.multa)}</b></div>` : ''}
    <div class="dado"><span>Juros de mora <small>(1% ao mês, ${e.diasAtraso} dia${e.diasAtraso === 1 ? '' : 's'})</small></span><b>+ ${brl(e.juros)}</b></div>
    ${taxa ? `<div class="dado"><span>${rotuloTotal}</span><b>${brl(e.total)}</b></div>
    <div class="dado"><span>Taxa administrativa de gestão de conta</span><b>+ ${brl(taxa)}</b></div>
    <div class="dado"><span>Total do boleto</span><b class="destaque-valor">${brl(arredondar(e.total + taxa))}</b></div>`
      : `<div class="dado"><span>${rotuloTotal}</span><b class="destaque-valor">${brl(e.total)}</b></div>`}
    <p class="rodape-nota" style="margin-top:8px">O valor da parcela é fixo. Depois do vencimento
    entram ${e.multa > 0 ? `multa de ${String(e.multaPct).replace('.', ',')}% e ` : ''}juros de mora de 1% ao mês, calculados por dia de atraso${e.multa > 0 ? ', a mesma regra que o banco aplica no boleto' : ` ${clausula("4.3")}`}.</p>`;
}

// \`individual\`: a pessoa já disse que quer pagar esta parcela sozinha, mesmo ela
// estando num boleto único.
async function abrirBoleto(id, { individual = false } = {}) {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let b;
  try { b = await chamar(`/financeiro/${id}`); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir esta cobrança.</div>'); }

  const atraso = b.status === 'em_atraso';
  const semBoleto = b.status === 'agendado' || b.status === 'nao_gerado';
  // Pagável = dá para pagar agora. O protótipo só conhecia a linha digitável;
  // o CRM devolve o LINK da fatura na operadora, que abre o boleto com código
  // de barras. Sem isto o formando via a parcela e não tinha como pagar.
  const pagavel = b.status === 'em_aberto' && (b.linhaDigitavel || b.urlPagamento);
  // Não dá para impedir o pagamento de um boleto que já existe (ele pode estar
  // salvo, impresso ou no app do banco). O que dá é segurar a linha digitável
  // e a 2ª via desta parcela atrás de um aviso quando ela está num boleto único.
  const noUnicoPagavel = Boolean(b.unicoAtivo) && (b.status === 'em_aberto' || atraso);
  const segurarIndividual = noUnicoPagavel && !individual;

  // o que se deve e por quê
  let valores;
  if (b.unico) {
    valores = `
      <div class="secao-titulo" style="margin-top:4px">Parcelas neste boleto</div>
      ${b.unico.parcelas.map((p) => `
        <div class="dado">
          <span>Parcela ${p.parcela}${p.vencida ? ` <small>(vencida · com juros até ${dataCurta(b.vencimento)})</small>` : p.encargos ? ' <small>(valor da 2ª via)</small>' : ''}</span>
          <b>${brl(p.valor)}</b>
        </div>`).join('')}
      ${b.taxaBoleto ? `<div class="dado"><span>Taxa administrativa <small>(uma só, em vez de ${b.unico.parcelas.length})</small></span><b>+ ${brl(b.taxaBoleto)}</b></div>` : ''}
      <div class="dado"><span>Total do boleto único</span><b class="destaque-valor">${brl(aPagar(b))}</b></div>
      ${b.status === 'em_aberto' ? `<p class="rodape-nota" style="margin-top:8px">As parcelas continuam com os boletos delas.
      Pagando este, elas são quitadas de uma vez; se ele não for pago até ${dataCurta(b.vencimento)}, é
      cancelado e nada muda nas parcelas.</p>` : ''}`;
  } else if (b.encargos) {
    // já tem 2ª via: a conta é a da data nova
    valores = composicaoAtraso(b.encargos, 'Valor da 2ª via', b.taxaBoleto);
  } else if (b.encargosHoje) {
    // Vale também para "em análise": a parcela continua vencida e o valor
    // continua com o juro corrido — esconder a composição deixava o formando
    // olhando para R$ 319,57 numa parcela de R$ 250 sem explicação.
    valores = composicaoAtraso(b.encargosHoje, 'Valor hoje', b.taxaBoleto);
  } else if (b.status === 'pago') {
    valores = `<div class="dado"><span>Valor pago</span><b class="destaque-valor">${brl(b.valorPago || b.valor)}</b></div>`;
  } else {
    valores = `
      <div class="dado"><span>Valor da parcela</span><b>${brl(b.valor)}</b></div>
      ${b.taxaBoleto ? `<div class="dado"><span>Taxa administrativa de gestão de conta</span><b>+ ${brl(b.taxaBoleto)}</b></div>` : ''}
      <div class="dado"><span>Total do boleto</span><b class="destaque-valor">${brl(aPagar(b))}</b></div>`;
  }

  // o que dá para fazer com ela
  let acoes = '';
  // D15e (03/12/2026): a multa do cancelamento combinada por Pix ou cartão se paga aqui mesmo.
  const linkDoCartao = b.urlPagamento || b.url;
  if (b.pagarCom && (b.status === 'em_aberto' || atraso)) {
    acoes = b.pagarCom === 'pix'
      ? `
      <div class="faixa info" style="margin-top:14px"><div>O acordo do seu cancelamento foi combinado <b>por Pix, à vista</b>.
      Gere o código e pague pelo aplicativo do seu banco. A baixa é automática.</div></div>
      <div id="pix-acordo"></div>
      <div class="acoes"><button class="botao" id="pagar-pix">Pagar com Pix</button></div>`
      : linkDoCartao ? `
      <div class="faixa info" style="margin-top:14px"><div>O acordo do seu cancelamento foi combinado <b>no cartão de crédito</b>.
      O pagamento abre em outra aba, já com as parcelas combinadas. A baixa é automática.</div></div>
      <div class="acoes"><a class="botao" href="${escapar(linkDoCartao)}" target="_blank" rel="noopener noreferrer">Pagar no cartão</a></div>`
      : '<div class="faixa alerta" style="margin-top:14px"><div>O link do cartão ainda não está disponível. Fale com a equipe.</div></div>';
  } else if (b.status === 'em_analise') {
    const c = (b.comprovantes || []).find((x) => x.status === 'em_analise');
    acoes = `
      <div class="faixa ouro" style="margin-top:16px">
        <div><b>Comprovante em análise.</b> Você anexou ${c ? escapar(c.arquivo) : 'o comprovante'} em
        ${c ? dataCurta(c.enviadoEm.slice(0, 10)) : 'dias atrás'} e a equipe está conferindo. Quando a baixa sair,
        a parcela muda sozinha.${temRecurso('segundaVia') ? ' Se o pagamento não for confirmado, você ainda pode gerar a 2ª via.' : ''}</div>
      </div>
      ${temRecurso('segundaVia') ? '<div class="acoes"><button class="botao secundario" id="segunda-via">Gerar 2ª via mesmo assim</button></div>' : ''}`;
  } else if (atraso && !b.unico) {
    acoes = `
      ${temRecurso('segundaVia') ? `
        <div class="faixa alerta" style="margin-top:14px">
          <div><b>O boleto vencido não é aceito pelo banco.</b> Gere a 2ª via com uma data nova — ela
          já sai com o valor acima atualizado até o dia escolhido.</div>
        </div>
        <div class="acoes"><button class="botao" id="segunda-via">Gerar 2ª via</button></div>` : `
        <div class="faixa alerta" style="margin-top:14px">
          <div><b>O boleto vencido não é aceito pelo banco.</b> Peça a 2ª via à equipe: ela chega com o valor
          atualizado — o mesmo mostrado acima, até a data do pagamento — e a resposta vem em Meus pedidos.</div>
        </div>
        <div class="acoes"><button class="botao secundario" id="falar-equipe">Pedir a 2ª via à equipe</button></div>`}`;
  } else if (pagavel) {
    acoes = b.linhaDigitavel
      ? `
      <div class="secao-titulo">Linha digitável</div>
      <div class="linha-digitavel" id="linha">${escapar(b.linhaDigitavel)}</div>
      <div class="acoes ${window.API_RECURSOS?.pdfDoBoleto === false ? '' : 'dupla'}">
        <button class="botao" id="copiar">Copiar linha</button>
        ${window.API_RECURSOS?.pdfDoBoleto === false ? '' : '<button class="botao secundario" id="pdf">Abrir PDF</button>'}
      </div>
      <div class="acoes"><button class="botao secundario" id="compartilhar">Compartilhar</button></div>`
      // Só o link: é a fatura na operadora, com o código de barras e o PDF.
      // Abre em aba nova para o formando não perder o portal. A casa NÃO
      // trabalha com Pix — não prometer aqui o que a cobrança não aceita.
      : `
      <div class="acoes"><a class="botao" id="abrir-boleto" href="${escapar(b.urlPagamento)}" target="_blank" rel="noopener">Abrir boleto para pagar</a></div>
      <p class="rodape-nota">O boleto abre em outra aba, com o código de barras para pagar no
      aplicativo do seu banco e a opção de salvar em PDF.</p>`;
  } else if (semBoleto) {
    // Decisão da equipe: só se paga o que já tem boleto gerado. Para adiantar,
    // o caminho é o boleto único.
    acoes = `
      <div class="faixa info" style="margin-top:16px"><div>O boleto desta parcela ainda não foi gerado —
      ele fica disponível alguns dias antes do vencimento. Se quiser pagar antes, inclua esta
      parcela num boleto único.</div></div>
      <div class="acoes"><button class="botao secundario" id="ir-antecipar">Antecipar parcelas</button></div>`;
  } else if (b.status === 'expirado') {
    acoes = `
      <div class="faixa info" style="margin-top:16px"><div>Este boleto único venceu sem pagamento e foi cancelado.
      As parcelas dele continuam com os boletos delas, como estavam.</div></div>`;
  } else if (b.status === 'pago') {
    acoes = `
      <div class="faixa info" style="margin-top:16px">${b.unico ? 'Boleto quitado.' : 'Parcela quitada.'}</div>
      ${b.unico || !temRecurso('recibo') ? '' : '<div class="acoes"><button class="botao secundario" id="recibo">Baixar recibo desta parcela</button></div>'}`;
  }

  const comprovantesDaCobranca = (b.comprovantes || []);
  const corpo = `
    <h2>${escapar(nomeCobranca(b))}</h2>
    <div class="sub">${escapar(ROTULO_STATUS[b.status])} · ${atraso ? 'venceu' : b.status === 'pago' ? 'venceu' : 'vence'} em ${dataLonga(b.vencimento)}${b.pagoEm ? ` · pago em ${dataCurta(b.pagoEm)}` : ''}</div>

    ${valores}
    <div class="dado"><span>Referente a</span><b>${escapar(descricaoAmigavel(b))}</b></div>

    ${segurarIndividual ? `
      <div class="faixa ouro" style="margin-top:16px"><div><b>Esta parcela já está num boleto único</b> que vence em
      ${dataCurta(b.unicoAtivo.vencimento)}. Pague só um dos dois — pagando o boleto único, ela é quitada junto.
      Se pagar esta parcela sozinha, não pague mais o boleto único.</div></div>
      <div class="acoes dupla">
        <button class="botao" id="ver-unico">Pagar pelo boleto único</button>
        <button class="botao secundario" id="so-esta">Pagar só esta parcela</button>
      </div>` : b.unicoAtivo ? `
      <div class="faixa ouro" style="margin-top:16px"><div>Você escolheu pagar só esta parcela. Ela continua no
      boleto único de ${dataCurta(b.unicoAtivo.vencimento)}: <b>não pague os dois</b>.</div></div>` : b.unicoAtivo && !noUnicoPagavel ? `
      <div class="faixa info" style="margin-top:16px"><div>Esta parcela está no boleto único que vence em
      ${dataCurta(b.unicoAtivo.vencimento)}. Pagando ele, ela é quitada junto.</div></div>
      <div class="acoes"><button class="botao secundario" id="ver-unico">Ver o boleto único</button></div>` : ''}

    ${segurarIndividual || (b.unicoAtivo && !noUnicoPagavel) ? '' : acoes}

    ${semBoleto ? '' : `
      <div class="secao-titulo">Comprovante</div>
      ${comprovantesDaCobranca.length ? `
        <div class="lista-comprovantes">
          ${comprovantesDaCobranca.map((c) => `
            <div class="comprovante">
              <span class="ico">${ICONES.anexo}</span>
              <div class="quando">
                <strong>${escapar(c.arquivo)}</strong>
                <span>Enviado em ${dataCurta(c.enviadoEm.slice(0, 10))} · ${Math.max(1, Math.round(c.tamanho / 1024))} KB</span>
              </div>
              <span class="marca-status s-em_aberto">${c.status === 'em_analise' ? 'Em análise' : escapar(c.status)}</span>
            </div>`).join('')}
        </div>` : `
        <p class="rodape-nota" style="margin-top:0">Pagou e ainda não baixou? Anexe o comprovante que a equipe confere.</p>`}
      <div class="acoes"><button class="botao secundario" id="enviar-comprovante">Enviar comprovante</button></div>
    `}

    ${(b.historico || []).length ? `
      <div class="secao-titulo">O que já aconteceu ${b.unico ? 'com este boleto' : 'com esta parcela'}</div>
      ${b.historico.map((h) => `
        <div class="historico-item">
          <div class="quando">${dataCurta(h.quando.slice(0, 10))}</div>
          <div class="oque">
            <strong>${escapar(h.oQue)}</strong>
            ${h.detalhe ? `<span>${escapar(h.detalhe)}</span>` : ''}
          </div>
        </div>`).join('')}` : ''}

    ${b.contestacao ? `
      <div class="faixa ouro" style="margin-top:16px">
        <div><b>Você contestou esta cobrança</b> em ${dataCurta(b.contestacao.criadoEm.slice(0, 10))}${b.contestacao.motivo ? `: ${escapar(b.contestacao.motivo.toLowerCase())}` : ''}.
        Protocolo ${escapar(b.contestacao.protocolo)}. A equipe está analisando; até lá a cobrança continua valendo.</div>
      </div>
      <div class="acoes"><button class="botao fantasma" id="ver-contestacao">Ver minha contestação</button></div>`
      : ''}

    ${b.unico || b.status === 'expirado' ? '' : `
      <div class="acoes"><button class="botao secundario" id="ajuda-parcela">${ICONES.duvida}<span>Tenho um problema com esta parcela</span></button></div>`}

    <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>`;

  abrirFolha(corpo, (el) => {
    el.querySelector('#recibo')?.addEventListener('click', () => abrirRecibo(id));
    el.querySelector('#segunda-via')?.addEventListener('click', () => perguntarSeJaPagou([b], {
      naoPagou: () => formularioSegundaVia(id, b),
      voltar: () => abrirBoleto(id, { individual: true }),
    }));
    // Só aparece quando a 2ª via ainda não existe do outro lado: a conversa é a
    // saída, e já vai com a parcela escrita para ninguém ter de explicar qual é.
    el.querySelector('#falar-equipe')?.addEventListener('click', () =>
      formularioAjuda(motivoPorId('boleto'), null, { billId: b.id, voltar: () => abrirBoleto(b.id) },
        { valores: { parcela: b.id, problema: 'Preciso da 2ª via' }, texto: '', anexos: [] }));
    el.querySelector('#contestar')?.addEventListener('click', () => formularioContestacao(id, b));
    el.querySelector('#ajuda-parcela')?.addEventListener('click', () => telaAjudaDaParcela(b));
    el.querySelector('#ver-contestacao')?.addEventListener('click', telaMeusPedidos);
    el.querySelector('#enviar-comprovante')?.addEventListener('click', () => formularioComprovante(id, b));
    el.querySelector('#copiar')?.addEventListener('click', () => copiar(b.linhaDigitavel));
    // D15e: Pix do acordo de cancelamento — o código nasce na hora, pelo módulo do Sicredi.
    el.querySelector('#pagar-pix')?.addEventListener('click', async (ev) => {
      const botao = ev.currentTarget;
      const caixa = el.querySelector('#pix-acordo');
      botao.disabled = true;
      botao.textContent = 'Gerando o código…';
      try {
        const pix = await chamar(`/financeiro/${b.id}/pix`, { method: 'POST', body: '{}' });
        caixa.innerHTML = pix.copiaECola ? `
          <div class="campo" style="margin-top:12px">
            <label for="pix-acordo-cc">Pix copia e cola · ${brl(pix.valor)}</label>
            <textarea id="pix-acordo-cc" rows="4" readonly>${escapar(pix.copiaECola)}</textarea>
          </div>
          <p class="rodape-nota">O código vale por pouco tempo. Se vencer, toque de novo em "Pagar com Pix".</p>`
          : '<p class="erro">O código do Pix não veio. Tente de novo em instantes.</p>';
        botao.textContent = 'Copiar o código';
        botao.disabled = false;
        botao.onclick = () => { if (pix.copiaECola) copiar(pix.copiaECola); };
        botao.id = 'copiar-pix-acordo';
      } catch (e) {
        caixa.innerHTML = `<p class="erro">${escapar(e.message || 'Não foi possível gerar o Pix agora.')}</p>`;
        botao.textContent = 'Tente de novo: feche e abra a cobrança';
      }
    }, { once: true });
    el.querySelector('#pdf')?.addEventListener('click', () => abrirPdf(id, b));
    el.querySelector('#compartilhar')?.addEventListener('click', () => compartilharBoleto(id, b));
    el.querySelector('#ir-antecipar')?.addEventListener('click', simulacaoAntecipacao);
    el.querySelector('#ver-unico')?.addEventListener('click', () => abrirBoleto(b.unicoAtivo.id));
    el.querySelector('#so-esta')?.addEventListener('click', () => abrirBoleto(id, { individual: true }));
  });
}

// O PDF sai de /financeiro/:id/pdf, que exige o token — por isso vem por fetch e
// não por link direto. O blob é aberto numa aba nova.
async function baixarPdf(id) {
  const resposta = await fetch(urlDoArquivo(`/financeiro/${id}/pdf`), {
    headers: { authorization: `Bearer ${estado.token}` },
  });
  if (!resposta.ok) throw new Error('falha');
  return resposta.blob();
}

// Prévia do boleto na própria tela. É o que a versão publicada mostra no lugar
// do PDF: o visualizador de páginas publicadas não deixa a página iniciar um
// download. No ambiente local, o botão baixa o PDF de verdade.
function previaBoleto(d) {
  abrirFolha(`
    <div class="boleto-papel">
      <div class="boleto-marca">INDAIÁ EVENTOS · FORMATURAS</div>
      <div class="boleto-sub">${d.unico ? 'Boleto único de antecipação' : 'Boleto de parcela do termo de adesão'}</div>
      <h2>${d.unico ? 'Boleto único' : `Parcela ${d.parcela} de ${d.totalParcelas}`}</h2>
      <div class="sub">${escapar(d.turma)}</div>
      <div class="dado"><span>Formando</span><b>${escapar(semMarca(d.formando))}</b></div>
      <div class="dado"><span>CPF</span><b>${escapar(d.cpf)}</b></div>
      <div class="dado"><span>Evento</span><b>${escapar(d.evento)}</b></div>
      <div class="dado"><span>Descrição</span><b>${escapar(d.descricao)}</b></div>
      <div class="dado"><span>Vencimento</span><b>${dataCurta(d.vencimento)}</b></div>
      <div class="dado"><span>Valor</span><b>${brl(d.valor)}</b></div>
      <div class="dado"><span>Situação</span><b>${ROTULO_STATUS[d.status] || d.status}</b></div>
      ${d.pagoEm ? `<div class="dado"><span>Pago em</span><b>${dataCurta(d.pagoEm)}</b></div>` : ''}
      ${d.linhaDigitavel ? `
        <div class="secao-titulo">Linha digitável</div>
        <div class="linha-digitavel">${escapar(d.linhaDigitavel)}</div>` : ''}
    </div>
    <p class="rodape-nota">No app de verdade este botão baixa o PDF do boleto. Aqui, na página
    publicada, o navegador não deixa a página iniciar downloads — então o boleto aparece na tela.</p>
    <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
  `);
}

async function abrirPdf(id, b) {
  if (estado.config?.demo) {
    try { return previaBoleto(await chamar(`/financeiro/${id}/pdf`)); }
    catch { return avisar('Não foi possível abrir o boleto agora'); }
  }
  avisar('Gerando o PDF…');
  try {
    const blob = await baixarPdf(id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.download = `${b.unico ? 'boleto-unico' : `parcela-${b.parcela}`}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { avisar('Não foi possível abrir o PDF agora'); }
}

// Compartilhar: no celular abre a folha nativa (WhatsApp, e-mail, arquivos) com o
// PDF anexado; sem suporte a arquivo, manda só o texto; sem Web Share, cai no
// WhatsApp Web.
async function compartilharBoleto(id, b) {
  const texto = [
    `${nomeCobranca(b)} · ${escapar(estado.eu?.turma?.rotulo || '')}`.replace(/&[a-z]+;/g, ' '),
    `Vencimento: ${dataCurta(b.vencimento)}`,
    `Valor: ${brl(devido(b))}`,
    b.linhaDigitavel ? `Linha digitável: ${b.linhaDigitavel}` : '',
  ].filter(Boolean).join('\n');

  try {
    if (estado.config?.demo) throw new Error('sem arquivo na demonstração');
    const blob = await baixarPdf(id);
    const arquivo = new File([blob], `${b.unico ? 'boleto-unico' : `parcela-${b.parcela}`}.pdf`, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [arquivo] })) {
      await navigator.share({ title: nomeCobranca(b), text: texto, files: [arquivo] });
      return;
    }
  } catch (err) {
    if (err?.name === 'AbortError') return; // a pessoa fechou a folha de compartilhamento
  }

  try {
    if (navigator.share) { await navigator.share({ title: nomeCobranca(b), text: texto }); return; }
  } catch (err) {
    if (err?.name === 'AbortError') return;
  }

  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
}

// ---------- extrato de pagamentos --------------------------------------------
// O que responde a "estão me cobrando de novo" e serve de comprovação.
async function telaExtrato() {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let e, qtdComprovantes = 0;
  try {
    const [extrato, comps] = await Promise.all([chamar('/extrato'), chamar('/comprovantes').catch(() => ({ comprovantes: [] }))]);
    e = extrato; qtdComprovantes = comps.comprovantes.length;
  }
  catch { return abrirFolha('<div class="vazio">Não foi possível montar o extrato agora.</div>'); }

  abrirFolha(`
    <h2>Extrato de <em>pagamentos</em></h2>
    <div class="sub">Emitido em ${dataCurta(e.emitidoEm.slice(0, 10))}</div>

    <button class="comprovante" id="ver-comprovantes" style="margin-bottom:14px">
      <span class="ico">${ICONES.anexo}</span>
      <span class="quando">
        <strong>Meus comprovantes</strong>
        <span>${qtdComprovantes ? `${qtdComprovantes} anexado${qtdComprovantes > 1 ? 's' : ''} por você` : 'Os comprovantes que você anexar ficam aqui'}</span>
      </span>
      <span class="seta">›</span>
    </button>

    <div class="dado"><span>Contrato</span><b>${brl(e.contrato.total)} em ${e.contrato.parcelas}×</b></div>
    <div class="dado"><span>Assinado em</span><b>${dataCurta(e.contrato.assinadoEm)}</b></div>
    <div class="dado"><span>Parcelas pagas</span><b>${e.totais.parcelasPagas} de ${e.contrato.parcelas}</b></div>
    <div class="dado"><span>Total pago</span><b class="verde">${brl(e.totais.pago)}</b></div>
    <div class="dado"><span>Em aberto</span><b>${brl(e.totais.emAberto)}</b></div>
    <div class="dado"><span>Parcela contratada</span><b>${brl(e.contrato.mensalidade)}</b></div>

    <div class="secao-titulo">Pagamentos</div>
    ${e.pagamentos.length ? `
      <div class="lista">
        ${e.pagamentos.map((pg) => `
          <div class="item inerte">
            <div class="quando">
              <strong>Parcela ${pg.parcela}</strong>
              <span>Vencia em ${dataCurta(pg.vencimento)} · pago em ${dataCurta(pg.pagoEm)} · ${escapar(pg.forma)}</span>
            </div>
            <div class="quanto"><b>${brl(pg.valorPago)}</b></div>
          </div>`).join('')}
      </div>` : '<div class="cartao plano"><div class="vazio">Nenhuma parcela paga ainda.</div></div>'}

    <div class="acoes dupla">
      <button class="botao secundario" id="extrato-pdf">Abrir em PDF</button>
      ${e.totais.quitado
        ? '<button class="botao" id="pedir-quitacao">Pedir declaração de quitação</button>'
        : '<button class="botao secundario" data-fechar-folha>Fechar</button>'}
    </div>
    ${e.totais.quitado ? '' : `
      <p class="rodape-nota">A declaração de quitação fica disponível quando a última parcela for paga.</p>`}
  `, (el) => {
    el.querySelector('#extrato-pdf').addEventListener('click', abrirExtratoPdf);
    el.querySelector('#ver-comprovantes').addEventListener('click', telaComprovantes);
    el.querySelector('#pedir-quitacao')?.addEventListener('click', async (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Enviando…';
      try {
        const s = await chamar('/solicitacoes', {
          method: 'POST',
          body: JSON.stringify({ tipo: 'quitacao', mensagem: 'Pedido de declaração de quitação do contrato.' }),
        });
        fecharFolha();
        avisar(`Pedido enviado — protocolo ${s.protocolo}`);
      } catch { avisar('Não foi possível pedir agora'); }
    });
  });
}

async function abrirExtratoPdf() {
  if (estado.config?.demo) return avisar('No app de verdade, este botão baixa o extrato em PDF');
  avisar('Gerando o PDF…');
  try {
    const resposta = await fetch(urlDoArquivo(`/extrato/pdf`), { headers: { authorization: `Bearer ${estado.token}` } });
    if (!resposta.ok) throw new Error('falha');
    const url = URL.createObjectURL(await resposta.blob());
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.download = 'extrato.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { avisar('Não foi possível abrir o PDF agora'); }
}

// ---------- meus comprovantes ------------------------------------------------
// Tudo o que o formando anexou, num lugar só — é o que responde ao "mandei o
// comprovante e ninguém viu". Daqui também dá para mandar um novo.
// "Conferido" e "Não conferido" saíram em 25/09: o comprovante não passa por
// aprovação de ninguém — fica guardado, e o que resolve a parcela é a baixa.
// Enquanto ela não sai, o que o formando precisa saber é que está em análise.
const STATUS_COMPROVANTE = { em_analise: 'Em análise' };

async function telaComprovantes() {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let r;
  try { r = await chamar('/comprovantes'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir seus comprovantes agora.</div>'); }

  // só faz sentido mandar comprovante do que tem boleto e ainda não baixou
  const cobrancas = (estado.financeiro?.boletos || [])
    .filter((b) => b.status === 'em_aberto' || b.status === 'em_atraso')
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));

  abrirFolha(`
    <h2>Meus <em>comprovantes</em></h2>
    <div class="sub">Tudo o que você anexou por aqui. O comprovante fica em análise até a equipe conferir e dar a baixa.</div>

    ${r.comprovantes.length ? `
      <div class="lista-comprovantes">
        ${r.comprovantes.map((c) => `
          <button class="comprovante" data-ver="${escapar(c.id)}" ${c.temArquivo ? '' : 'disabled'}>
            <span class="ico">${ICONES.anexo}</span>
            <span class="quando">
              <strong>${escapar(c.arquivo)}</strong>
              <span>${escapar(c.cobranca)} · enviado em ${dataCurta(c.enviadoEm.slice(0, 10))} · ${Math.max(1, Math.round(c.tamanho / 1024))} KB</span>
              ${c.protocolo ? `<br><span class="protocolo">${escapar(c.protocolo)}</span>` : ''}
            </span>
            <span class="marca-status s-em_aberto">${STATUS_COMPROVANTE[c.status] || 'Em análise'}</span>
          </button>`).join('')}
      </div>` : '<div class="cartao plano"><div class="vazio">Você ainda não enviou nenhum comprovante.</div></div>'}

    ${cobrancas.length ? `
      <div class="secao-titulo">Enviar um novo</div>
      <div class="campo">
        <label for="qual-cobranca">De qual cobrança</label>
        <select id="qual-cobranca">
          ${cobrancas.map((b) => `<option value="${escapar(b.id)}">${escapar(nomeCobranca(b))} · ${brl(devido(b))} · vence ${dataCurta(b.vencimento)}</option>`).join('')}
        </select>
      </div>
      <div class="acoes"><button class="botao" id="novo-comprovante">Anexar comprovante</button></div>` : ''}

    <div class="acoes dupla">
      <button class="botao secundario" id="voltar-extrato">Voltar ao extrato</button>
      <button class="botao fantasma" data-fechar-folha>Fechar</button>
    </div>
  `, (el) => {
    el.querySelector('#voltar-extrato').addEventListener('click', telaExtrato);
    el.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => verComprovante(b.dataset.ver)));
    el.querySelector('#novo-comprovante')?.addEventListener('click', async () => {
      const id = el.querySelector('#qual-cobranca').value;
      try { formularioComprovante(id, await chamar(`/financeiro/${id}`), null, 'comprovantes'); }
      catch { avisar('Não foi possível abrir esta cobrança'); }
    });
  });
}

// Imagem abre na própria folha; PDF abre numa aba nova.
async function verComprovante(id) {
  let c;
  try { c = await chamar(`/comprovantes/${id}`); }
  catch { return avisar('Não foi possível abrir o comprovante'); }
  if (!c.conteudo) return avisar('O arquivo deste comprovante não está disponível');

  if (c.tipo.startsWith('image/')) {
    return abrirFolha(`
      <h2>${escapar(c.arquivo)}</h2>
      <img class="previa-comprovante" style="max-height:66vh" src="${escapar(c.conteudo)}" alt="Comprovante enviado" />
      <div class="acoes dupla">
        <button class="botao secundario" id="voltar-comprovantes">Voltar aos comprovantes</button>
        <button class="botao fantasma" data-fechar-folha>Fechar</button>
      </div>
    `, (el) => el.querySelector('#voltar-comprovantes').addEventListener('click', telaComprovantes));
  }

  // data URL → blob, para o navegador abrir o PDF (ele não abre data: numa aba)
  const [cabeca, base64] = c.conteudo.split(',');
  const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: cabeca.match(/data:([^;]+)/)?.[1] || c.tipo }));
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- preciso de ajuda -------------------------------------------------
// 11/11/2026 — o "Preciso de ajuda" por TEMA, com autoatendimento antes do
// pedido. Três ideias guiam a tela:
//
// 1. Primeiro o tema (Pagamentos, Convites, Eventos, Contrato, Meus dados,
//    Outro), depois o motivo. Sete motivos de pagamento numa lista só deixavam
//    de fora convite, evento e contrato.
// 2. Antes de abrir o pedido, mostrar o que o próprio portal já resolve (2ª via,
//    boleto único, nomear convites, corrigir e-mail). O pedido continua a um
//    clique ("Ainda preciso falar com a equipe"), nunca escondido.
// 3. O formulário pergunta o que a equipe vai precisar: a parcela, a data do
//    pagamento, o documento. Pedido que chega sem isso volta com uma pergunta
//    e atrasa a resposta.
//
// O pedido vira DEMANDA no CRM com protocolo, como antes (decisão de 30/09), e
// a resposta da equipe chega numa CONVERSA em "Meus pedidos".
//
// A declaração de quitação NÃO sai sozinha daqui, de propósito: em 10/11 a
// base tinha boletos de R$ 0 que faziam o contrato parecer quitado sem estar.
// O portal mostra a situação e o pedido sai pronto; quem confere e anexa a
// declaração é a equipe.

const TEMAS_DE_AJUDA = [
  { id: 'pagamentos', titulo: 'Pagamentos', desc: 'Boleto, 2ª via, comprovante, negociação e quitação' },
  { id: 'convites', titulo: 'Convites', desc: 'Convites extras, nomes da portaria, compra que não apareceu' },
  { id: 'eventos', titulo: 'Eventos e cronograma', desc: 'Data, local, presença, beca e fotos' },
  { id: 'contrato', titulo: 'Contrato', desc: 'Cópia do termo, cláusulas e troca de turma' },
  { id: 'dados', titulo: 'Meus dados', desc: 'Nome, CPF, e-mail, telefone e endereço' },
  { id: 'outro', titulo: 'Outro assunto', desc: 'Conte com as suas palavras' },
];

const PEDIDO_ABERTO = (s) => ['aberta', 'pendente', 'em_atendimento', 'aguardando_formando'].includes(s.status);

// --- de onde o formulário tira as opções ---
const parcelasDoFormando = (filtro) => (estado.financeiro?.boletos || [])
  .filter((b) => !b.unico && filtro(b))
  .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
const NAO_PAGAS = (b) => b.status !== 'pago';
const PAGAS = (b) => b.status === 'pago';
// Só dá para ter pago o que já teve boleto: as "a gerar" ficam fora do "paguei".
const EMITIDAS_NAO_PAGAS = (b) => ['em_aberto', 'em_atraso', 'em_analise'].includes(b.status);
const ROTULO_SITUACAO = { pago: 'paga', em_aberto: 'em aberto', em_atraso: 'vencida', em_analise: 'em análise', agendado: 'boleto ainda não gerado', nao_gerado: 'boleto ainda não gerado' };
const rotuloParcela = (b) => `${nomeCobranca(b)} · ${dataCurta(b.vencimento)} · ${brl(aPagar(b))} · ${ROTULO_SITUACAO[b.status] || b.status}`;

function etapasDaTurma() {
  const vistas = new Set();
  return (estado.turma?.cronograma || [])
    .filter((e) => (vistas.has(e.etapa) ? false : vistas.add(e.etapa)))
    // Enquanto as datas não fecham (DATAS_EM_BREVE), só o nome da etapa.
    .map((e) => (DATAS_EM_BREVE ? e.etapa : `${e.etapa} · ${dataCurta(e.data)}`));
}

async function garantirDadosDaAjuda() {
  const pendentes = [];
  if (!estado.financeiro) pendentes.push(chamar('/financeiro').then((r) => { estado.financeiro = r; }).catch(() => {}));
  if (!estado.turma) pendentes.push(chamar('/turma').then((r) => { estado.turma = r; }).catch(() => {}));
  await Promise.all(pendentes);
}

// --- os motivos ---------------------------------------------------------------
// `campos`: o que a equipe precisa. Tipos: parcela, chips, data, dinheiro,
// numero, curto (uma linha), etapa. `mostrarSe` liga um campo à escolha de outro.
// `anexo`: 'obrigatorio' | 'opcional' | false. `texto`: 'obrigatorio' | 'opcional'.
// `resolver`: o autoatendimento que aparece ANTES do formulário.
const MOTIVOS_DE_AJUDA = [
  // ===== pagamentos =====
  {
    id: 'boleto', tema: 'pagamentos', tipo: 'boleto',
    titulo: 'Preciso do boleto ou da 2ª via', desc: 'O boleto não abre, sumiu ou venceu',
    resolver: resolverBoleto,
    campos: [
      { id: 'parcela', tipo: 'parcela', rotulo: 'Qual parcela', filtro: EMITIDAS_NAO_PAGAS, obrigatorio: true },
      { id: 'problema', tipo: 'chips', rotulo: 'O que acontece', opcoes: ['Preciso da 2ª via', 'O boleto não abre', 'O banco recusa o código', 'Não encontro o boleto', 'Outro'], obrigatorio: true },
    ],
    anexo: 'opcional', anexoDica: 'Um print da mensagem de erro ajuda muito.',
    texto: 'opcional',
  },
  {
    id: 'renegociacao', tema: 'pagamentos', tipo: 'renegociacao',
    titulo: 'Não estou conseguindo pagar', desc: 'Quero combinar uma forma de colocar em dia',
    resolver: resolverNegociacao,
    campos: [
      { id: 'valorMes', tipo: 'dinheiro', rotulo: 'Quanto você consegue pagar por mês', obrigatorio: true },
      { id: 'dia', tipo: 'chips', rotulo: 'Melhor dia para pagar', opcoes: ['Dia 5', 'Dia 10', 'Dia 15', 'Dia 20', 'Dia 25'] },
    ],
    anexo: false, texto: 'obrigatorio', textoRotulo: 'Conte a sua situação',
  },
  {
    id: 'contestacao', tema: 'pagamentos', tipo: 'contestacao', motivoTecnico: 'Já paguei esta parcela',
    titulo: 'Paguei e continua aparecendo em aberto', desc: 'A baixa não saiu',
    campos: [
      { id: 'parcela', tipo: 'parcela', rotulo: 'Qual parcela você pagou', filtro: EMITIDAS_NAO_PAGAS, obrigatorio: true },
      { id: 'dataPagamento', tipo: 'data', rotulo: 'Data do pagamento', obrigatorio: true },
      { id: 'onde', tipo: 'chips', rotulo: 'Onde pagou', opcoes: ['App ou internet banking', 'Lotérica', 'Agência ou caixa eletrônico', 'Outro'], obrigatorio: true },
    ],
    anexo: 'obrigatorio', anexoRotulo: 'Comprovante do pagamento',
    anexoDica: 'Com o comprovante, a parcela fica "em análise" na hora e a equipe confere.',
    texto: 'opcional',
  },
  {
    id: 'valor_diferente', tema: 'pagamentos', tipo: 'contestacao', motivoTecnico: 'O valor está diferente do contratado',
    titulo: 'O valor está diferente', desc: 'A parcela não bate com o contrato',
    campos: [
      { id: 'parcela', tipo: 'parcela', rotulo: 'Qual parcela', filtro: NAO_PAGAS, obrigatorio: true },
      { id: 'valorEsperado', tipo: 'dinheiro', rotulo: 'Valor que você esperava' },
    ],
    anexo: 'opcional', anexoDica: 'Se tiver um print ou documento com o valor combinado, anexe.',
    texto: 'obrigatorio', textoRotulo: 'Explique a diferença',
  },
  {
    id: 'pagamento_duplicado', tema: 'pagamentos', tipo: 'pagamento_duplicado',
    titulo: 'Paguei a mesma parcela duas vezes', desc: 'Preciso de devolução ou abatimento',
    campos: [
      { id: 'parcela', tipo: 'parcela', rotulo: 'Qual parcela', filtro: () => true, obrigatorio: true },
      { id: 'datas', tipo: 'curto', rotulo: 'Datas dos dois pagamentos', placeholder: 'Ex.: 10/10 e 12/10', obrigatorio: true },
      { id: 'como', tipo: 'chips', rotulo: 'Como prefere resolver', opcoes: ['Abater na próxima parcela', 'Devolução na minha conta'], obrigatorio: true },
      { id: 'conta', tipo: 'curto', rotulo: 'Conta para a devolução', placeholder: 'Banco, agência e conta no seu nome', obrigatorio: true, mostrarSe: { campo: 'como', valor: 'Devolução na minha conta' } },
    ],
    anexo: 'obrigatorio', anexoRotulo: 'Os dois comprovantes', texto: 'opcional',
  },
  {
    id: 'antecipacao', tema: 'pagamentos', tipo: 'antecipacao',
    titulo: 'Quero adiantar parcelas', desc: 'Pagar antes, em um boleto só',
    resolver: resolverAntecipacao,
    campos: [], anexo: false, texto: 'obrigatorio', textoRotulo: 'O que você precisa',
  },
  {
    id: 'quitacao', tema: 'pagamentos', tipo: 'quitacao',
    titulo: 'Preciso da declaração de quitação', desc: 'Comprovante de que está tudo pago',
    resolver: resolverQuitacao,
    campos: [
      { id: 'finalidade', tipo: 'chips', rotulo: 'Para que vai usar', opcoes: ['Banco ou financiamento', 'Faculdade', 'Imposto de renda', 'Outro'] },
    ],
    anexo: false, texto: 'opcional',
  },

  // ===== convites =====
  {
    id: 'convites_extras', tema: 'convites', tipo: 'convites_extras',
    titulo: 'Quero convites extras', desc: 'Comprar convite além dos do pacote',
    resolver: resolverIrPara('Os convites extras são comprados no próprio portal, em <b>Contrato e convites</b>: você escolhe a festa, a quantidade e paga na hora.', 'Comprar convites', () => { fecharFolha(); irPara('contrato'); }),
    campos: [
      { id: 'etapa', tipo: 'etapa', rotulo: 'Para qual evento', obrigatorio: true },
      { id: 'quantidade', tipo: 'numero', rotulo: 'Quantos convites', obrigatorio: true },
    ],
    anexo: false, texto: 'opcional',
  },
  {
    id: 'nomear', tema: 'convites', tipo: 'convites',
    titulo: 'Nomes dos convidados e lista da portaria', desc: 'Nomear, trocar um nome, conferir a lista',
    resolver: resolverIrPara('Você mesmo nomeia e troca os nomes dos seus convites. A lista da portaria sai desses nomes.', 'Nomear convites', () => telaNomearConvites()),
    campos: [
      { id: 'problema', tipo: 'chips', rotulo: 'O que aconteceu', opcoes: ['Não consigo nomear', 'Errei um nome e não consigo trocar', 'Um convidado não está na lista', 'Outro'], obrigatorio: true },
    ],
    anexo: 'opcional', anexoDica: 'Um print da tela ajuda.', texto: 'obrigatorio',
  },
  {
    id: 'convite_compra', tema: 'convites', tipo: 'convite_compra',
    titulo: 'Comprei e o convite não apareceu', desc: 'Pagamento feito, convite não liberado',
    campos: [
      { id: 'etapa', tipo: 'etapa', rotulo: 'Para qual evento' },
      { id: 'dataCompra', tipo: 'data', rotulo: 'Data da compra', obrigatorio: true },
      { id: 'forma', tipo: 'chips', rotulo: 'Como pagou', opcoes: ['Pix', 'Cartão'], obrigatorio: true },
    ],
    anexo: 'obrigatorio', anexoRotulo: 'Comprovante do pagamento', texto: 'opcional',
  },

  // ===== eventos =====
  {
    id: 'data_local', tema: 'eventos', tipo: 'evento',
    titulo: 'Data, horário ou local de um evento', desc: 'Quando e onde vai ser',
    resolver: resolverCronograma,
    campos: [{ id: 'etapa', tipo: 'etapa', rotulo: 'Qual evento', obrigatorio: true }],
    anexo: false, texto: 'obrigatorio', textoRotulo: 'Sua dúvida',
  },
  {
    id: 'presenca', tema: 'eventos', tipo: 'presenca',
    titulo: 'Confirmar ou desmarcar presença', desc: 'Vou, não vou, mudou o plano',
    resolver: resolverCronograma,
    campos: [
      { id: 'etapa', tipo: 'etapa', rotulo: 'Qual evento', obrigatorio: true },
      { id: 'resposta', tipo: 'chips', rotulo: 'Sua resposta', opcoes: ['Vou', 'Não vou', 'Ainda não sei'], obrigatorio: true },
    ],
    anexo: false, texto: 'opcional',
  },
  {
    id: 'evento_outro', tema: 'eventos', tipo: 'evento',
    titulo: 'Beca, fotos, ensaio e outros', desc: 'Qualquer assunto sobre os eventos',
    campos: [
      { id: 'assunto', tipo: 'chips', rotulo: 'Assunto', opcoes: ['Beca', 'Fotos e vídeo', 'Ensaio', 'Acessibilidade', 'Outro'], obrigatorio: true },
      { id: 'etapa', tipo: 'etapa', rotulo: 'Qual evento' },
    ],
    anexo: 'opcional', texto: 'obrigatorio',
  },

  // ===== contrato =====
  {
    id: 'termo_copia', tema: 'contrato', tipo: 'contrato',
    titulo: 'Quero a cópia do meu contrato', desc: 'Termo de adesão assinado',
    resolver: resolverIrPara('O seu termo de adesão fica em <b>Contrato e convites</b>, pronto para baixar. Se ele aparecer apagado, peça à equipe abaixo.', 'Abrir Contrato e convites', () => { fecharFolha(); irPara('contrato'); }),
    campos: [], anexo: false, texto: 'opcional',
  },
  {
    id: 'contrato_duvida', tema: 'contrato', tipo: 'contrato',
    titulo: 'Dúvida sobre o contrato', desc: 'Uma cláusula, o reajuste, o que está incluso',
    campos: [
      { id: 'assunto', tipo: 'chips', rotulo: 'Sobre o quê', opcoes: ['Valores e parcelas', 'Reajuste', 'Multa e cancelamento', 'O que está incluso', 'Outro'], obrigatorio: true },
    ],
    anexo: false, texto: 'obrigatorio', textoRotulo: 'Sua dúvida',
  },
  {
    id: 'troca_turma', tema: 'contrato', tipo: 'troca_turma',
    titulo: 'Trocar de turma ou de curso', desc: 'Mudei de turma, de curso ou de semestre',
    campos: [{ id: 'destino', tipo: 'curto', rotulo: 'Para qual turma ou curso', obrigatorio: true }],
    anexo: 'opcional', anexoDica: 'Se tiver, anexe o comprovante de matrícula.', texto: 'obrigatorio',
  },
  {
    // 02/12/2026: troca de pacote (só para cima). Pacote diferente é outra turma, porque as
    // festas mudam — a equipe responde com a turma, a data do baile e a parcela nova.
    id: 'troca_pacote', tema: 'contrato', tipo: 'troca_pacote',
    titulo: 'Mudar de pacote', desc: 'Ir para um pacote com mais benefícios',
    campos: [
      { id: 'pacote', tipo: 'chips', rotulo: 'Para qual pacote', opcoes: ['Masterclass', 'Diamond', 'Quero conhecer as opções'], obrigatorio: true },
    ],
    anexo: false, texto: 'opcional', textoRotulo: 'Quer contar algo para a equipe?',
  },

  // ===== meus dados =====
  {
    id: 'contato', tema: 'dados', tipo: 'dados_contato',
    titulo: 'E-mail, telefone ou endereço', desc: 'Você mesmo atualiza',
    resolver: resolverIrPara('E-mail, telefone e endereço você corrige sozinho em <b>Meus dados</b>, e a mudança vale na hora.', 'Abrir Meus dados', () => telaMeusDados()),
    campos: [], anexo: false, texto: 'obrigatorio', textoRotulo: 'O que não deu certo',
  },
  {
    id: 'dados_cadastro', tema: 'dados', tipo: 'dados_cadastro',
    titulo: 'Nome, CPF ou outro dado errado', desc: 'Só a equipe corrige, com documento',
    campos: [
      { id: 'campo', tipo: 'chips', rotulo: 'O que está errado', opcoes: ['Nome', 'CPF', 'Data de nascimento', 'Curso', 'Outro'], obrigatorio: true },
      { id: 'correto', tipo: 'curto', rotulo: 'Como deveria estar', obrigatorio: true },
    ],
    anexo: 'obrigatorio', anexoRotulo: 'Documento com foto', anexoDica: 'RG ou CNH em que o dado certo apareça.',
    texto: 'opcional',
  },

  // ===== adesão cancelada (só pela tela de adesão cancelada; tema 'contrato') =====
  {
    id: 'adesao_cancelada', tema: 'contrato', tipo: 'cancelamento_duvida', fora: true,
    titulo: 'Minha adesão foi cancelada', desc: 'Dúvida ou engano no cancelamento',
    campos: [
      { id: 'assunto', tipo: 'chips', rotulo: 'O que você precisa', opcoes: ['Acho que houve engano', 'Entender os valores do cancelamento', 'Quero voltar para a turma', 'Outro'], obrigatorio: true },
    ],
    anexo: 'opcional', anexoDica: 'Se tiver algum documento ou print que ajude, anexe.', texto: 'obrigatorio', textoRotulo: 'Conte o que aconteceu',
  },

  // ===== outro =====
  {
    id: 'outro', tema: 'outro', tipo: 'outro',
    titulo: 'Outro assunto', desc: 'Conte o que você precisa',
    campos: [], anexo: 'opcional', texto: 'obrigatorio', textoRotulo: 'O que você precisa',
  },
];
const motivoPorId = (id) => MOTIVOS_DE_AJUDA.find((m) => m.id === id);
// O cronograma "em breve" é desenhado pela moldura: o link de dúvida sobre data
// é ligado aqui, uma vez, por delegação.
document.addEventListener('click', (e) => { if (e.target.closest?.('#duvida-data')) telaTemaDeAjuda('eventos'); });

// --- telas --------------------------------------------------------------------
async function telaAjuda(ctx = {}) {
  const mudando = ctx.mudarDe;
  abrirFolha(`
    ${mudando
      ? `<div class="olho-ajuda">Mudar de assunto · ${escapar(mudando.protocolo)}</div>
    <h2>Qual é o <em>novo assunto</em>?</h2>
    <div class="sub">O pedido ${escapar(mudando.protocolo)} (${escapar(mudando.assunto)}) continua o mesmo, com a conversa junto: só o assunto muda.</div>`
      : `<h2>Preciso de <em>ajuda</em></h2>
    <div class="sub">Escolha o assunto. Muita coisa você resolve na hora; o que precisar da equipe vira um
    pedido com número de protocolo, e a conversa continua em <b>Meus pedidos</b>.</div>
    <div data-pedido-aberto></div>`}

    <div class="lista-antecipa">
      ${TEMAS_DE_AJUDA.map((t) => `
        <button class="opcao-antecipa" data-tema="${t.id}">
          <div class="quando"><strong>${escapar(t.titulo)}</strong><span>${escapar(t.desc)}</span></div>
          <div class="quanto"><span class="seta">›</span></div>
        </button>`).join('')}
    </div>

    ${mudando ? '<div class="ainda-preciso"><span>Quer sair da formatura?</span><button class="link-inline" id="mudar-para-cancelamento">Cancelar a minha adesão</button></div>' : ''}
    <div class="acoes"><button class="botao fantasma" ${mudando ? 'id="voltar-ao-pedido"' : 'data-fechar-folha'}>${mudando ? 'Voltar ao pedido' : 'Fechar'}</button></div>
  `, (el) => {
    el.querySelectorAll('[data-tema]').forEach((b) => b.addEventListener('click', () => telaTemaDeAjuda(b.dataset.tema, ctx)));
    el.querySelector('#voltar-ao-pedido')?.addEventListener('click', () => telaPedido(mudando.id));
    el.querySelector('#mudar-para-cancelamento')?.addEventListener('click', () => telaCancelamentoAviso(mudando));
    // A10 (19/11/2026): um pedido aberto por vez — avisa antes de ele preencher tudo.
    const lugar = el.querySelector('[data-pedido-aberto]');
    if (lugar) {
      chamar('/solicitacoes/aberto').then((r) => {
        const p = r.pedidoAberto;
        if (!p || !lugar.isConnected) return;
        lugar.innerHTML = `<div class="faixa" style="margin-bottom:12px"><div>Você tem o pedido <b>${escapar(p.protocolo)}</b> (${escapar(p.assunto)}) aberto.
          Cada formando tem um pedido por vez: para outro assunto, use <b>Mudar de assunto</b> nele.
          <button class="link-inline" id="abrir-pedido-aberto">Abrir o pedido</button></div></div>`;
        lugar.querySelector('#abrir-pedido-aberto').addEventListener('click', () => telaPedido(p.id));
      }).catch(() => {});
    }
  });
  garantirDadosDaAjuda();
}

function telaTemaDeAjuda(temaId, ctx = {}) {
  const tema = TEMAS_DE_AJUDA.find((t) => t.id === temaId);
  const motivos = MOTIVOS_DE_AJUDA.filter((m) => m.tema === temaId && !m.fora);
  if (motivos.length === 1) return abrirMotivo(motivos[0], ctx);
  abrirFolha(`
    <div class="olho-ajuda">Preciso de ajuda · ${escapar(tema.titulo)}</div>
    <h2>${escapar(tema.titulo)}</h2>
    <div class="sub">O que está acontecendo?</div>
    <div class="lista-antecipa">
      ${motivos.map((m) => `
        <button class="opcao-antecipa" data-motivo="${m.id}">
          <div class="quando"><strong>${escapar(m.titulo)}</strong><span>${escapar(m.desc)}</span></div>
          <div class="quanto"><span class="seta">›</span></div>
        </button>`).join('')}
    </div>
    <div class="acoes"><button class="botao secundario" id="voltar-ajuda">Voltar</button></div>
  `, (el) => {
    el.querySelector('#voltar-ajuda').addEventListener('click', () => telaAjuda(ctx));
    el.querySelectorAll('[data-motivo]').forEach((b) => b.addEventListener('click', () => abrirMotivo(motivoPorId(b.dataset.motivo), ctx)));
  });
}

/** O botão "Tenho um problema com esta parcela", na ficha da parcela. */
function telaAjudaDaParcela(b) {
  const ctx = { billId: b.id, voltar: () => abrirBoleto(b.id) };
  const opcoes = b.status === 'pago'
    ? [
      { id: 'pagamento_duplicado' },
      temRecurso('recibo') ? { titulo: 'Preciso do recibo desta parcela', desc: 'Sai na hora, em PDF', acao: () => abrirRecibo(b.id) } : null,
      { id: 'valor_diferente', titulo: 'Paguei um valor diferente', desc: 'O valor pago não bate com o contrato' },
    ]
    : [
      { id: 'contestacao' },
      { id: 'boleto', titulo: 'O boleto não abre ou o banco recusa', desc: 'Problema para pagar este boleto' },
      { id: 'valor_diferente' },
      { titulo: 'Não reconheço esta cobrança', desc: 'Não sei de onde ela veio', acao: () => formularioContestacao(b.id, b) },
      { id: 'renegociacao' },
    ];
  const itens = opcoes.filter(Boolean).map((o) => {
    const m = o.id ? motivoPorId(o.id) : null;
    return { titulo: o.titulo || m.titulo, desc: o.desc || m.desc, acao: o.acao || (() => abrirMotivo(m, ctx, { pularResolver: m.id !== 'renegociacao' })) };
  });
  abrirFolha(`
    <div class="olho-ajuda">${escapar(nomeCobranca(b))} · ${dataCurta(b.vencimento)} · ${brl(aPagar(b))}</div>
    <h2>Problema com esta <em>parcela</em></h2>
    <div class="sub">Escolha o que está acontecendo. O pedido já vai com a parcela, sem precisar explicar qual é.</div>
    <div class="lista-antecipa">
      ${itens.map((o, i) => `
        <button class="opcao-antecipa" data-i="${i}">
          <div class="quando"><strong>${escapar(o.titulo)}</strong><span>${escapar(o.desc)}</span></div>
          <div class="quanto"><span class="seta">›</span></div>
        </button>`).join('')}
    </div>
    <div class="acoes"><button class="botao secundario" id="voltar-parcela">Voltar para a parcela</button></div>
  `, (el) => {
    el.querySelector('#voltar-parcela').addEventListener('click', () => abrirBoleto(b.id));
    el.querySelectorAll('[data-i]').forEach((x) => x.addEventListener('click', () => itens[Number(x.dataset.i)].acao()));
  });
}

async function abrirMotivo(motivo, ctx = {}, { pularResolver = false } = {}) {
  await garantirDadosDaAjuda();
  if (motivo.resolver && !pularResolver) {
    const r = motivo.resolver(motivo, ctx);
    if (r) return folhaDeAutoatendimento(motivo, ctx, r);
  }
  return formularioAjuda(motivo, null, ctx);
}

/**
 * O autoatendimento: o que dá para resolver agora, e o pedido logo abaixo.
 * `r` = { html, botoes: [{ texto, acao, principal }] }.
 */
function folhaDeAutoatendimento(motivo, ctx, r) {
  abrirFolha(`
    <div class="olho-ajuda">Resolva agora</div>
    <h2>${escapar(motivo.titulo)}</h2>
    ${r.html}
    ${r.botoes?.length ? `<div class="acoes-empilhadas">
      ${r.botoes.map((b, i) => `<button class="botao${b.principal ? '' : ' secundario'}" data-auto="${i}">${escapar(b.texto)}</button>`).join('')}
    </div>` : ''}
    <div class="ainda-preciso">
      <span>Não resolveu?</span>
      <button class="link-inline" id="falar-equipe-ajuda">Ainda preciso falar com a equipe</button>
    </div>
    <div class="acoes"><button class="botao fantasma" id="voltar-ajuda">Voltar</button></div>
  `, (el) => {
    el.querySelectorAll('[data-abrir-boleto]').forEach((b) => b.addEventListener('click', () => abrirBoleto(b.dataset.abrirBoleto)));
    el.querySelectorAll('[data-auto]').forEach((b) => b.addEventListener('click', () => r.botoes[Number(b.dataset.auto)].acao()));
    el.querySelector('#falar-equipe-ajuda').addEventListener('click', () => formularioAjuda(motivo, null, ctx));
    el.querySelector('#voltar-ajuda').addEventListener('click', () => (ctx.voltar ? ctx.voltar() : telaTemaDeAjuda(motivo.tema)));
  });
}

// --- autoatendimento de cada motivo ---
function resolverIrPara(texto, botao, acao) {
  return () => ({ html: `<div class="faixa info"><div>${texto}</div></div>`, botoes: [{ texto: botao, acao, principal: true }] });
}

function resolverBoleto() {
  const abertas = parcelasDoFormando((b) => ['em_aberto', 'em_atraso', 'em_analise'].includes(b.status));
  if (!abertas.length) {
    return { html: '<div class="faixa info"><div>Você não tem nenhum boleto em aberto agora. As próximas parcelas ganham boleto alguns dias antes do vencimento.</div></div>', botoes: [] };
  }
  return {
    html: `
      <div class="sub">Cada boleto abre direto na parcela. Se estiver vencido, lá mesmo você gera a 2ª via com o valor atualizado.</div>
      <div class="lista">
        ${abertas.slice(0, 6).map((b) => `
          <button class="item" data-abrir-boleto="${escapar(b.id)}">
            <div class="quando"><strong>${escapar(nomeCobranca(b))}</strong><span>${dataCurta(b.vencimento)} · ${escapar(ROTULO_SITUACAO[b.status] || '')}</span></div>
            <div class="quanto"><b>${brl(aPagar(b))}</b></div>
          </button>`).join('')}
      </div>`,
    botoes: [],
    depois: true,
  };
}

function resolverNegociacao() {
  const vencidas = parcelasDoFormando((b) => b.status === 'em_atraso');
  if (!vencidas.length) {
    return {
      html: '<div class="faixa info"><div>Você está em dia: nenhuma parcela vencida. Se as próximas vão apertar, conte para a equipe abaixo que a gente combina antes de vencer.</div></div>',
      botoes: [],
    };
  }
  const total = vencidas.reduce((n, b) => n + Number(aPagar(b) || 0), 0);
  const botoes = [];
  if (temRecurso('boletoUnico')) botoes.push({ texto: 'Juntar as vencidas num boleto só', acao: simulacaoAntecipacao, principal: true });
  if (temRecurso('segundaVia')) botoes.push({ texto: `Gerar a 2ª via da ${nomeCobranca(vencidas[0]).toLowerCase()}`, acao: () => abrirBoleto(vencidas[0].id) });
  return {
    html: `
      <div class="faixa alerta"><div><b>${vencidas.length === 1 ? 'Uma parcela vencida' : `${vencidas.length} parcelas vencidas`}</b>, ${brl(total)} hoje, com os juros do atraso.</div></div>
      <div class="sub">Dá para colocar em dia agora, sem esperar a equipe: junte as vencidas num boleto único ou pague uma de cada vez pela 2ª via.
      Se nenhuma das duas cabe no seu bolso, conte para a equipe o que você consegue pagar.</div>`,
    botoes,
  };
}

function resolverAntecipacao() {
  return {
    html: '<div class="faixa info"><div>Você escolhe as parcelas e o portal monta um boleto único com elas, na hora. Pagando, elas são quitadas de uma vez.</div></div>',
    botoes: temRecurso('boletoUnico') && !adesaoCancelada() ? [{ texto: 'Escolher parcelas para adiantar', acao: simulacaoAntecipacao, principal: true }] : [],
  };
}

function resolverQuitacao() {
  const todas = parcelasDoFormando(() => true);
  const total = Number(estado.financeiro?.resumo?.parcelas) || todas.length;
  const pagas = todas.filter(PAGAS).length;
  const faltam = todas.filter(NAO_PAGAS);
  const quitado = total > 0 && pagas >= total && !faltam.length;
  if (quitado) {
    return {
      html: `<div class="faixa info"><div><b>Todas as ${total} parcelas aparecem pagas.</b> Peça a declaração abaixo: a equipe confere
      e anexa a declaração assinada aqui na conversa do pedido.</div></div>`,
      botoes: [{ texto: 'Pedir a declaração de quitação', acao: () => formularioAjuda(motivoPorId('quitacao')), principal: true }],
    };
  }
  const devendo = faltam.reduce((n, b) => n + Number(aPagar(b) || 0), 0);
  return {
    html: `<div class="faixa ouro"><div>Você pagou <b>${pagas} de ${total}</b> parcelas. Ainda faltam ${faltam.length}
      (${brl(devendo)} pelos boletos de hoje). A declaração sai quando todas estiverem pagas.</div></div>
      <div class="sub">Quer quitar de uma vez? Junte as parcelas que faltam num boleto único.
      Acha que já pagou tudo? Conte para a equipe abaixo.</div>`,
    botoes: temRecurso('boletoUnico') ? [{ texto: 'Quitar com um boleto único', acao: simulacaoAntecipacao, principal: true }] : [],
  };
}

function resolverCronograma() {
  if (DATAS_EM_BREVE) {
    return {
      html: `<div class="faixa info"><div>A equipe está fechando com a comissão da turma as datas e os locais de cada etapa.
      Assim que cada uma for confirmada, ela aparece no <b>Cronograma</b> e você recebe o aviso.</div></div>`,
      botoes: [{ texto: 'Abrir o Cronograma', acao: () => { fecharFolha(); irPara('cronograma'); } }],
    };
  }
  return {
    html: '<div class="faixa info"><div>Datas, locais e a confirmação de presença ficam no <b>Cronograma</b>.</div></div>',
    botoes: [{ texto: 'Abrir o Cronograma', acao: () => { fecharFolha(); irPara('cronograma'); }, principal: true }],
  };
}

// --- o formulário ---------------------------------------------------------------
const MAX_ANEXOS_PEDIDO = 5;

/**
 * Pedidos que o CRM só aceita com a parcela (contestação, pagamento em dobro): sem parcela na lista,
 * não há o que mandar — a tela explica em vez de travar no "Preencha".
 */
const PEDIDO_EXIGE_PARCELA = new Set(['contestacao', 'pagamento_duplicado']);

/** O campo de parcela sem nenhuma parcela para escolher (12/11/2026: travava o envio). */
const parcelaSemOpcao = (c) => c.tipo === 'parcela' && !parcelasDoFormando(c.filtro || (() => true)).length;

/**
 * O campo é exigido NESTE formando? A parcela obrigatória deixa de ser quando a lista vem vazia
 * (ninguém com boleto em aberto conseguia pedir o boleto) — o formando conta na mensagem.
 */
function campoExigido(c, motivo) {
  if (!c.obrigatorio) return false;
  if (parcelaSemOpcao(c) && !PEDIDO_EXIGE_PARCELA.has(motivo?.tipo)) return false;
  return true;
}

function campoHtml(c, valores, ctx, motivo) {
  const v = valores[c.id] ?? '';
  const obrig = campoExigido(c, motivo) ? '' : ' <small>(opcional)</small>';
  const oculto = c.mostrarSe && valores[c.mostrarSe.campo] !== c.mostrarSe.valor ? ' hidden' : '';
  if (c.tipo === 'chips') {
    return `<div class="campo" data-campo="${c.id}"${oculto}>
      <label>${escapar(c.rotulo)}${obrig}</label>
      <div class="chips-ajuda">${c.opcoes.map((o) => `<button type="button" class="chip-ajuda${v === o ? ' marcado' : ''}" data-chip="${c.id}" data-valor="${escapar(o)}">${escapar(o)}</button>`).join('')}</div>
    </div>`;
  }
  if (c.tipo === 'parcela') {
    const lista = parcelasDoFormando(c.filtro || (() => true));
    const escolhida = v || ctx.billId || '';
    return `<div class="campo" data-campo="${c.id}"${oculto}>
      <label for="c-${c.id}">${escapar(c.rotulo)}${obrig}</label>
      <select id="c-${c.id}" data-entrada="${c.id}">
        <option value="">Escolha a parcela…</option>
        ${lista.map((b) => `<option value="${escapar(b.id)}"${escolhida === b.id ? ' selected' : ''}>${escapar(rotuloParcela(b))}</option>`).join('')}
      </select>
      ${lista.length ? '' : PEDIDO_EXIGE_PARCELA.has(motivo?.tipo)
    ? '<div class="dica">Nenhuma parcela em aberto com boleto. Se o pagamento foi de outra coisa, volte e escolha <b>Outro assunto</b>.</div>'
    : '<div class="dica">Nenhuma parcela em aberto com boleto agora. Pode enviar assim mesmo: conte na mensagem qual é.</div>'}
    </div>`;
  }
  if (c.tipo === 'etapa') {
    const etapas = etapasDaTurma();
    return `<div class="campo" data-campo="${c.id}"${oculto}>
      <label for="c-${c.id}">${escapar(c.rotulo)}${obrig}</label>
      <select id="c-${c.id}" data-entrada="${c.id}">
        <option value="">Escolha o evento…</option>
        ${etapas.map((e) => `<option${v === e ? ' selected' : ''}>${escapar(e)}</option>`).join('')}
        <option${v === 'Outro ou não sei' ? ' selected' : ''}>Outro ou não sei</option>
      </select>
    </div>`;
  }
  const tipoInput = { data: 'date', numero: 'number', dinheiro: 'text', curto: 'text' }[c.tipo] || 'text';
  const extra = c.tipo === 'dinheiro' ? ' inputmode="decimal" placeholder="R$ 0,00"' : c.tipo === 'numero' ? ' min="1" max="50" inputmode="numeric"' : c.placeholder ? ` placeholder="${escapar(c.placeholder)}"` : '';
  const max = c.tipo === 'data' ? ` max="${hoje()}"` : '';
  return `<div class="campo" data-campo="${c.id}"${oculto}>
    <label for="c-${c.id}">${escapar(c.rotulo)}${obrig}</label>
    <input id="c-${c.id}" type="${tipoInput}" data-entrada="${c.id}" value="${escapar(v)}"${extra}${max} maxlength="300" />
  </div>`;
}

function valorLegivel(c, valor) {
  if (!valor) return '';
  if (c.tipo === 'parcela') {
    const b = (estado.financeiro?.boletos || []).find((x) => x.id === valor);
    return b ? rotuloParcela(b) : valor;
  }
  if (c.tipo === 'data') return dataCurta(valor);
  if (c.tipo === 'dinheiro') {
    const n = Number(String(valor).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? brl(n) : valor;
  }
  return String(valor);
}

/** A área de anexos: vários arquivos, foto ou PDF, até 8 MB cada. */
function ligarAnexos(el, anexos, aoMudar) {
  const campo = el.querySelector('#anexos-input');
  const lista = el.querySelector('#anexos-lista');
  if (!campo) return;
  const desenhar = () => {
    lista.innerHTML = anexos.map((f, i) => `
      <div class="anexo-escolhido">
        ${f.type.startsWith('image/') ? `<img src="${f.__url}" alt="" />` : `<span class="ico">${ICONES.anexo}</span>`}
        <span class="nome">${escapar(f.name)}<small>${Math.max(1, Math.round(f.size / 1024))} KB</small></span>
        <button type="button" class="link-inline" data-tirar="${i}" aria-label="Remover ${escapar(f.name)}">Remover</button>
      </div>`).join('');
    lista.querySelectorAll('[data-tirar]').forEach((b) => b.addEventListener('click', () => {
      const [fora] = anexos.splice(Number(b.dataset.tirar), 1);
      if (fora?.__url) URL.revokeObjectURL(fora.__url);
      desenhar(); aoMudar?.();
    }));
    el.querySelector('#anexos-botao').hidden = anexos.length >= MAX_ANEXOS_PEDIDO;
  };
  el.querySelector('#anexos-botao').addEventListener('click', () => campo.click());
  campo.addEventListener('change', () => {
    for (const f of Array.from(campo.files || [])) {
      if (anexos.length >= MAX_ANEXOS_PEDIDO) { avisar(`Até ${MAX_ANEXOS_PEDIDO} arquivos por mensagem`); break; }
      if (!TIPOS_COMPROVANTE.includes(f.type)) { avisar('Aceita foto (JPG, PNG, WebP) ou PDF'); continue; }
      if (f.size > LIMITE_COMPROVANTE) { avisar(`${f.name}: maior que 8 MB`); continue; }
      if (f.type.startsWith('image/')) f.__url = URL.createObjectURL(f);
      anexos.push(f);
    }
    campo.value = '';
    desenhar(); aoMudar?.();
  });
  desenhar();
}

const blocoDeAnexos = (rotulo, dica, obrigatorio) => `
  <div class="campo">
    <label>${escapar(rotulo || 'Anexos')}${obrigatorio ? '' : ' <small>(opcional)</small>'}</label>
    <div id="anexos-lista" class="anexos-lista"></div>
    <button type="button" class="botao secundario botao-anexar" id="anexos-botao">${ICONES.anexo}<span>Anexar foto, print ou PDF</span></button>
    <input id="anexos-input" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden />
    <div class="dica">${dica ? `${escapar(dica)} ` : ''}Até ${MAX_ANEXOS_PEDIDO} arquivos, 8 MB cada.</div>
  </div>`;

const lerComoDataUrl = (f) => new Promise((resolve, reject) => {
  const leitor = new FileReader();
  leitor.onload = () => resolve(leitor.result);
  leitor.onerror = () => reject(leitor.error);
  leitor.readAsDataURL(f);
});
const anexosParaEnvio = (anexos) => Promise.all(anexos.map(async (f) => ({ arquivo: f.name, tipo: f.type, tamanho: f.size, conteudo: await lerComoDataUrl(f) })));

/**
 * O formulário do motivo. `estadoForm` guarda o que já foi preenchido, para um
 * erro de validação não apagar o que a pessoa escreveu (nem os anexos).
 */
function formularioAjuda(motivo, erro, ctx = {}, estadoForm = null) {
  const f = estadoForm || { valores: {}, texto: '', anexos: [] };
  if (ctx.billId && !f.valores.parcela) f.valores.parcela = ctx.billId;
  const tema = TEMAS_DE_AJUDA.find((t) => t.id === motivo.tema);
  const textoObrig = motivo.texto === 'obrigatorio';

  abrirFolha(`
    <div class="olho-ajuda">Preciso de ajuda · ${escapar(tema?.titulo || '')}</div>
    <h2>${escapar(motivo.titulo)}</h2>
    <div class="sub">Preencha o que a equipe precisa para resolver de primeira.</div>

    ${motivo.campos.map((c) => campoHtml(c, f.valores, ctx, motivo)).join('')}

    <div class="campo">
      <label for="ajuda-texto">${escapar(motivo.textoRotulo || (textoObrig ? 'O que você precisa' : 'Quer acrescentar algo?'))}${textoObrig ? '' : ' <small>(opcional)</small>'}</label>
      <textarea id="ajuda-texto" rows="4" maxlength="4000" placeholder="Escreva com as suas palavras">${escapar(f.texto)}</textarea>
    </div>

    ${motivo.anexo ? blocoDeAnexos(motivo.anexoRotulo, motivo.anexoDica, motivo.anexo === 'obrigatorio') : ''}

    ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}

    <div class="acoes dupla">
      <button class="botao" id="enviar-ajuda">Enviar pedido</button>
      <button class="botao secundario" id="voltar-ajuda">Voltar</button>
    </div>
    <p class="rodape-nota">Você recebe um número de protocolo. A resposta da equipe chega em <b>Meus pedidos</b>
    e por e-mail, e você pode responder por lá.</p>
  `, (el) => {
    // chips: um clique marca, outro desmarca; mostra/esconde campos dependentes
    el.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.chip;
      f.valores[id] = f.valores[id] === b.dataset.valor ? '' : b.dataset.valor;
      el.querySelectorAll(`[data-chip="${id}"]`).forEach((x) => x.classList.toggle('marcado', x.dataset.valor === f.valores[id]));
      for (const c of motivo.campos.filter((c) => c.mostrarSe?.campo === id)) {
        el.querySelector(`[data-campo="${c.id}"]`).hidden = f.valores[id] !== c.mostrarSe.valor;
      }
    }));
    el.querySelectorAll('[data-entrada]').forEach((x) => x.addEventListener('input', () => { f.valores[x.dataset.entrada] = x.value; }));
    el.querySelector('#ajuda-texto').addEventListener('input', (e) => { f.texto = e.target.value; });
    ligarAnexos(el, f.anexos);

    el.querySelector('#voltar-ajuda').addEventListener('click', () => {
      if (ctx.voltar) return ctx.voltar();
      if (motivo.fora) return fecharFolha();
      return motivo.resolver ? abrirMotivo(motivo, ctx) : telaTemaDeAjuda(motivo.tema, ctx);
    });

    el.querySelector('#enviar-ajuda').addEventListener('click', async (e) => {
      f.texto = el.querySelector('#ajuda-texto').value.trim();
      // validação: os campos que estão à vista e são obrigatórios
      const visiveis = motivo.campos.filter((c) => !c.mostrarSe || f.valores[c.mostrarSe.campo] === c.mostrarSe.valor);
      const faltando = visiveis.find((c) => campoExigido(c, motivo) && !String(f.valores[c.id] || '').trim());
      if (faltando && parcelaSemOpcao(faltando)) {
        return formularioAjuda(motivo, 'Você não tem parcela em aberto com boleto para este pedido. Se o pagamento foi de outra coisa, volte e escolha Outro assunto.', ctx, f);
      }
      if (faltando) return formularioAjuda(motivo, `Preencha: ${faltando.rotulo.toLowerCase()}.`, ctx, f);
      if (textoObrig && f.texto.length < 10) return formularioAjuda(motivo, 'Conte um pouco mais (pelo menos uma frase) para a equipe poder ajudar.', ctx, f);
      if (motivo.anexo === 'obrigatorio' && !f.anexos.length) return formularioAjuda(motivo, `Anexe ${(motivo.anexoRotulo || 'o arquivo').toLowerCase()}.`, ctx, f);
      if (motivo.id === 'outro' && !f.naoEhCancelamento && !adesaoCancelada() && falaEmCancelar(f.texto)) {
        return perguntarSeEhCancelamento(motivo, ctx, f);
      }

      e.target.disabled = true; e.target.textContent = 'Enviando…';
      try {
        const campos = visiveis.map((c) => ({ rotulo: c.rotulo, valor: valorLegivel(c, f.valores[c.id]) })).filter((c) => c.valor);
        const billId = visiveis.some((c) => c.tipo === 'parcela') ? f.valores.parcela || null : null;
        // A11: vindo de "Mudar de assunto", o mesmo pedido troca de assunto em vez de nascer outro.
        const caminho = ctx.mudarDe ? `/solicitacoes/${ctx.mudarDe.id}/assunto` : '/solicitacoes';
        const r = await chamar(caminho, {
          method: 'POST',
          body: JSON.stringify({
            tipo: motivo.tipo,
            tema: motivo.tema,
            assunto: motivo.titulo,
            motivo: motivo.motivoTecnico || motivo.titulo,
            billId,
            campos,
            mensagem: f.texto,
            anexos: await anexosParaEnvio(f.anexos),
          }),
        });
        f.anexos.forEach((x) => x.__url && URL.revokeObjectURL(x.__url));
        if (billId || motivo.tipo === 'contestacao') {
          estado.financeiro = await chamar('/financeiro').catch(() => estado.financeiro);
          if (estado.aba === 'financeiro') abaFinanceiro();
        }
        folhaPedidoEnviado({
          titulo: ctx.mudarDe ? 'Assunto <em>mudado</em>' : 'Pedido <em>registrado</em>',
          sub: escapar(motivo.titulo),
          protocolo: r.protocolo,
          pedidoId: r.id,
        });
      } catch (err) {
        if (err.codigo === 'PEDIDO_ABERTO' && err.dados?.pedidoAberto) return folhaPedidoAberto(err.dados.pedidoAberto, motivo, ctx, f);
        const mensagens = {
          tipo_nao_aceito: 'Algum arquivo não é foto nem PDF.',
          arquivo_grande: 'Algum arquivo passa de 8 MB.',
          anexos_demais: `Até ${MAX_ANEXOS_PEDIDO} arquivos por pedido.`,
          contestacao_ja_aberta: 'Você já tem um pedido aberto sobre esta parcela. Acompanhe e responda em Meus pedidos.',
        };
        formularioAjuda(motivo, mensagens[err.message] || err.detalhe || 'Não foi possível enviar agora. Tente de novo.', ctx, f);
      }
    });
  });
}

/**
 * A10 (decisão de 19/11/2026): um pedido aberto por vez. Em vez de abrir outro,
 * o formando muda o assunto do que já está aberto — ou vai ver o pedido.
 */
function folhaPedidoAberto(aberto, motivo, ctx, f) {
  abrirFolha(`
    <h2>Você já tem um pedido <em>aberto</em></h2>
    <div class="sub">Cada formando tem um pedido por vez. O seu pedido <b>${escapar(aberto.protocolo)}</b>
    (${escapar(aberto.assunto)}) ainda está aberto.</div>
    <div class="acoes" style="flex-direction:column;gap:10px">
      ${aberto.tipo === 'cancelamento' ? '' : `<button class="botao" id="mudar-para-este">Mudar o assunto dele para "${escapar(motivo.titulo)}"</button>`}
      <button class="botao secundario" id="ver-aberto">Ver o pedido aberto</button>
      <button class="botao fantasma" id="voltar-form">Voltar</button>
    </div>
  `, (el) => {
    el.querySelector('#mudar-para-este')?.addEventListener('click', () => {
      formularioAjuda(motivo, null, { ...ctx, mudarDe: aberto }, f);
      setTimeout(() => document.querySelector('#enviar-ajuda')?.click(), 0);
    });
    el.querySelector('#ver-aberto').addEventListener('click', () => telaPedido(aberto.id));
    el.querySelector('#voltar-form').addEventListener('click', () => formularioAjuda(motivo, null, ctx, f));
  });
}

// ---------- pedido de cancelamento -------------------------------------------
// Decisão do dono (05/10/2026): o portal TEM o pedido, mas sem chamar atenção —
// um link pequeno no fim de "Contrato e convites", fora do menu e fora da lista
// do "Preciso de ajuda". Quanto mais o formando vê a opção, mais ele pensa nela.
//
// O caminho, na ordem decidida em 19/11/2026 (organograma "Cancelamento de
// formandos", Fluxo R e textos T0–T14):
//   T7   ciência — só a quebra do contrato e a multa em %; "quer prosseguir?";
//   T0   o motivo e uma mensagem complementar OBRIGATÓRIA;
//   T1–T6 a resposta de cada motivo. Insatisfação vai direto para a equipe; luto
//        ou doença na mensagem também, sem resposta automática (R2b);
//   T7c  a multa em REAIS, com os dias e a faixa da 6.2, antes de confirmar;
//   T8   pedido registrado, com a frase dos 7 dias (T14).
// Troca de turma e cessão de vaga NUNCA aparecem aqui (decisão de 19/11): só a
// equipe oferece, na conversa. O pedido NÃO cancela nada: é a comunicação por
// escrito da cláusula 6.1, e a equipe formaliza o cancelamento num aditivo.
//
// Um pedido aberto por vez (A10): se o formando já tem outro pedido aberto, a
// confirmação MUDA O ASSUNTO dele para cancelamento, em vez de abrir outro.

// Os mesmos motivos do CRM (formatura-cancelamento.regras) — a equipe filtra por eles.
const MOTIVOS_CANCELAMENTO = [
  'Financeiro',
  'Saiu do curso ou trocou de turma',
  'Mudança de cidade',
  'Insatisfação',
  'Divergências com a turma',
  'Outros',
];

// A11 (16/11/2026): "Cancelar contrato." escrito em Outro assunto caía na fila errada e não valia como
// aviso de cancelamento. A palavra sozinha não diz o que é (contrato, fatura, ingresso, convite), então
// quem decide é o formando: se for a adesão, vai para o caminho do cancelamento; se não, envia como estava.
const semAcento = (texto) => String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const falaEmCancelar = (texto) => /\b(cancel|desist)/.test(semAcento(texto));

// R2b: luto ou doença grave. Lista fixa de palavras, sem IA — a mesma do CRM
// (area-formando-pedido.regras.ts). A conta, nessa hora, soa como cobrança.
const falaDeLutoOuDoenca = (texto) =>
  /\b(falec|faleceu|obito|luto|morte|morreu|doenca|doente|cancer|tumor|internad|internacao|uti\b|gravidez de risco|gestacao de risco|quimioterapia|hospital)/.test(semAcento(texto));

// S2b (04/12/2026): queixa escrita — a MESMA lista do CRM (formatura-cancelamento-autoatendimento.regras.ts).
const falaDeQueixa = (texto) =>
  /\b(insatisf|mal atendid|descaso|nao gostei|nao me agradou|decepcion|pessimo|horrivel|reclama|desrespeit|falta de respeito|enganad|propaganda enganosa)/.test(semAcento(texto));

// T14 (decisão de 17/11/2026): embaixo de todo pedido.
const FRASE_SETE_DIAS = 'Acompanhe a sua solicitação por aqui. Se a equipe pedir alguma informação e você não der retorno em até 7 dias, a solicitação será encerrada e arquivada.';
const FRASE_SETE_DIAS_CANCELAMENTO = 'Com a solicitação arquivada, o cancelamento não acontece: a sua adesão e os boletos continuam valendo.';

const primeiroNome = () => escapar(estado.eu?.primeiroNome || String(estado.eu?.nome || '').split(' ')[0] || '');

/** O que o formando já escolheu no caminho do cancelamento. */
let caminhoCancelamento = null;

function perguntarSeEhCancelamento(motivo, ctx, f) {
  abrirFolha(`
    <h2>Você quer cancelar a sua <em>adesão</em>?</h2>
    <div class="sub">Vimos que o seu pedido fala em cancelar. Se for sair da formatura, o pedido tem um
      caminho próprio: ele mostra as condições, registra o seu aviso por escrito e vai direto para a equipe
      de cancelamentos.</div>
    <div class="acoes" style="flex-direction:column;gap:10px">
      <button class="botao" id="eh-cancelamento">Sim, quero cancelar a minha adesão</button>
      <button class="botao secundario" id="nao-eh-cancelamento">Não, é outra coisa — enviar o pedido</button>
      <button class="botao fantasma" id="editar-pedido">Voltar e editar</button>
    </div>
  `, (el) => {
    el.querySelector('#eh-cancelamento').addEventListener('click', () => telaCancelamentoAviso(ctx.mudarDe || null));
    el.querySelector('#editar-pedido').addEventListener('click', () => formularioAjuda(motivo, null, ctx, f));
    el.querySelector('#nao-eh-cancelamento').addEventListener('click', () => {
      f.naoEhCancelamento = true;
      formularioAjuda(motivo, null, ctx, f);
      setTimeout(() => document.querySelector('#enviar-ajuda')?.click(), 0);
    });
  });
}

/**
 * A porta do caminho. `mudarDe` = o pedido aberto que vai virar cancelamento
 * (A11, vindo do "Mudar de assunto"); sem ele, o portal pergunta se há um.
 */
async function telaCancelamentoAviso(mudarDe = null) {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let c;
  try { c = await chamar('/cancelamento/condicoes'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir agora. Tente de novo em instantes.</div><div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>'); }

  if (c.pedidoAberto) {
    return abrirFolha(`
      <h2>Pedido em <em>análise</em></h2>
      <div class="sub">Você já pediu o cancelamento em ${dataCurta(String(c.pedidoAberto.criadoEm).slice(0, 10))}. Acompanhe e responda em Meus pedidos.</div>
      <div class="dado"><span>Protocolo</span><b>${escapar(c.pedidoAberto.protocolo)}</b></div>
      <div class="acoes dupla"><button class="botao" data-fechar-folha>Entendi</button><button class="botao secundario" id="ver-pedidos">Meus pedidos</button></div>`,
    (el) => el.querySelector('#ver-pedidos').addEventListener('click', telaMeusPedidos));
  }

  // A10: outro pedido aberto? A confirmação muda o assunto dele (falha calada: segue sem).
  const aberto = mudarDe || await chamar('/solicitacoes/aberto').then((r) => r.pedidoAberto || null).catch(() => null);
  await garantirDadosDaAjuda().catch(() => {});
  caminhoCancelamento = { condicoes: c, pedidoAberto: aberto && aberto.tipo !== 'cancelamento' ? aberto : null, motivo: '', mensagem: '' };
  telaCienciaCancelamento();
}

/** A multa de hoje, como frase: "15% do valor total da adesão" ou "o valor integral da adesão". */
function multaDeHoje(c) {
  if (c.faixa?.pct == null) return null;
  return c.faixa.integral ? 'o valor integral da adesão' : `${c.faixa.pct}% do valor total da adesão`;
}

// T7 — a ciência: só a quebra do contrato e a multa (decisão de 17/11/2026), em % (19/11).
function telaCienciaCancelamento() {
  anotarTelaDoCancelamento('regras');
  const c = caminhoCancelamento.condicoes;
  const e = c.escada;
  // Termo antigo do ZapSign (30/11/2026): a tabela DELE, não a do termo novo.
  const faixas = c.termo?.faixas
    ? c.termo.faixas.map((f) => [f.rotulo, `${f.pct}%`, f.rotulo])
    : [
      ['Mais de 360 dias antes da festa', `${e.mais360}%`, 'Mais de 360'],
      ['De 360 a 181 dias antes', `${e.de360a181}%`, 'De 360 a 181'],
      ['De 180 a 121 dias antes', `${e.de180a121}%`, 'De 180 a 121'],
      ['De 120 a 31 dias antes', `${e.de120a31}%`, 'De 120 a 31'],
      ['30 dias ou menos', 'valor integral', '30 dias ou menos'],
    ];
  const atual = (rotulo) => (c.faixa?.rotulo || '').startsWith(rotulo);
  const hojeTexto = c.faixa?.pct == null
    ? 'A data da festa ainda não está definida: a equipe confirma a multa com você.'
    : c.faixa.integral
      ? `Faltam <b>${c.diasAteFesta} dias</b> para a sua festa (${dataCurta(c.dataFesta)}). Pela cláusula 6.4, a esta altura a multa é o <b>valor integral da adesão</b>: cancelar agora não gera devolução nem desconto, e o valor total continua devido.`
      : `Faltam <b>${c.diasAteFesta} dias</b> para a sua festa (${dataCurta(c.dataFesta)}). Hoje, a sua multa é de <b>${c.faixa.pct}% do valor total da adesão</b>.`;
  const outro = caminhoCancelamento.pedidoAberto;

  abrirFolha(`
    <h2>Cancelar é quebrar o <em>contrato</em></h2>
    <div class="sub">${primeiroNome() ? `${primeiroNome()}, ao` : 'Ao'} pedir o cancelamento você está desistindo do Termo de Adesão que assinou
    com a Indaiá, antes da formatura. É uma quebra de contrato, e o contrato prevê multa para ela.</div>

    <div class="secao-titulo">Multa por desistência ${clausula('6.2')}</div>
    <div class="sub" style="margin-top:0">A multa é calculada sobre o valor total da sua adesão e depende de quanto falta para a festa:</div>
    <div class="cartao">
      ${faixas.map(([rot, val, chave]) => `
        <div class="dado${atual(chave) ? ' destaque-faixa' : ''}"><span>${rot}</span><b>${val}</b></div>`).join('')}
    </div>

    <div class="faixa info" style="margin-top:14px"><div>${hojeTexto}</div></div>

    <ul class="lista-simples" style="margin-top:14px">
      <li>O pedido de cancelamento é a sua comunicação por escrito ${clausula('6.1')}: a data em que ele for registrado é a que vale para a multa.</li>
      <li>Até o cancelamento ser formalizado num termo assinado, o contrato e os boletos continuam valendo.</li>
    </ul>
    ${outro ? `<div class="faixa" style="margin-top:14px"><div>Você tem o pedido <b>${escapar(outro.protocolo)}</b> (${escapar(outro.assunto)}) aberto. Se seguir, ele passa a ser o seu pedido de cancelamento: cada formando tem um pedido por vez.</div></div>` : ''}

    <div class="sub" style="margin-top:14px"><b>Você quer prosseguir?</b></div>
    <div class="acoes" style="flex-direction:column;gap:10px">
      <button class="botao" id="cancel-manter">Não, quero manter a minha formatura</button>
      <button class="botao secundario" id="cancel-ciente">Li, estou ciente e quero prosseguir</button>
    </div>
  `, (el) => {
    el.querySelector('#cancel-manter').addEventListener('click', folhaFormaturaMantida);
    el.querySelector('#cancel-ciente').addEventListener('click', () => telaMotivoCancelamento());
  });
}

// "Quero manter" antes de existir pedido: nada a encerrar, só a confirmação (T9).
function folhaFormaturaMantida() {
  // Fluxo N: "Quero manter" no meio do caminho conta como retido (sai do quadro da equipe).
  if (caminhoCancelamento) chamar('/cancelamento/rascunho/desistir', { method: 'POST', body: '{}' }).catch(() => {});
  caminhoCancelamento = null;
  abrirFolha(`
    <h2>Que bom${primeiroNome() ? `, <em>${primeiroNome()}</em>` : ''}!</h2>
    <div class="sub">A sua formatura continua exatamente como estava, sem custo nenhum. Nos vemos na festa! 🎓</div>
    <div class="acoes"><button class="botao" data-fechar-folha>Fechar</button></div>`);
}

// T0 — o motivo e a mensagem complementar, obrigatória (decisão de 19/11/2026).
function telaMotivoCancelamento(erro) {
  const cc = caminhoCancelamento;
  anotarTelaDoCancelamento('motivo');
  abrirFolha(`
    <div class="olho-ajuda">Pedido de cancelamento</div>
    <h2>Qual é o <em>motivo</em>?</h2>
    <div class="sub">Sentimos muito que você esteja pensando em sair da formatura${primeiroNome() ? `, ${primeiroNome()}` : ''}.
    A nossa vontade é que você comemore essa conquista com a sua turma. Escolha o principal motivo e conte um
    pouco mais: é com a sua mensagem que entendemos o seu caso.</div>

    <div class="campo">
      <label>Motivo</label>
      <div class="chips-ajuda">${MOTIVOS_CANCELAMENTO.map((m) => `<button type="button" class="chip-ajuda${cc.motivo === m ? ' marcado' : ''}" data-motivo-cancel="${escapar(m)}">${escapar(m === 'Outros' ? 'Outro motivo' : m)}</button>`).join('')}</div>
    </div>
    <div class="campo">
      <label for="cancel-msg">Conte o que aconteceu</label>
      <textarea id="cancel-msg" rows="5" maxlength="2000" placeholder="Escreva com as suas palavras">${escapar(cc.mensagem)}</textarea>
      <small class="dica" id="cancel-falta">Escreva a mensagem para continuar.</small>
    </div>
    ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}

    <div class="acoes dupla">
      <button class="botao" id="cancel-continuar" disabled>Continuar</button>
      <button class="botao secundario" id="cancel-voltar">Voltar</button>
    </div>
  `, (el) => {
    const continuar = el.querySelector('#cancel-continuar');
    const msg = el.querySelector('#cancel-msg');
    const falta = el.querySelector('#cancel-falta');
    const conferir = () => {
      cc.mensagem = msg.value;
      const okMsg = msg.value.trim().length >= 10;
      continuar.disabled = !(cc.motivo && okMsg);
      falta.textContent = !cc.motivo ? 'Escolha o motivo e escreva a mensagem para continuar.' : okMsg ? '' : 'Escreva a mensagem para continuar (pelo menos uma frase).';
    };
    el.querySelectorAll('[data-motivo-cancel]').forEach((b) => b.addEventListener('click', () => {
      cc.motivo = b.dataset.motivoCancel;
      el.querySelectorAll('[data-motivo-cancel]').forEach((x) => x.classList.toggle('marcado', x === b));
      conferir();
    }));
    msg.addEventListener('input', conferir);
    conferir();
    el.querySelector('#cancel-voltar').addEventListener('click', telaCienciaCancelamento);
    continuar.addEventListener('click', () => {
      cc.mensagem = msg.value.trim();
      if (falaDeLutoOuDoenca(cc.mensagem)) return enviarPedidoDeCancelamento({ sensivel: true });
      // S2b (04/12/2026): queixa escrita em qualquer motivo também vai para a equipe conversar.
      if (cc.motivo === 'Insatisfação' || falaDeQueixa(cc.mensagem)) return enviarPedidoDeCancelamento();
      return telaRespostaDoMotivo();
    });
  });
}

// T1, T2, T3, T5, T6 — a resposta de cada motivo (Insatisfação, T4, vai direto para a equipe).
function telaRespostaDoMotivo() {
  const cc = caminhoCancelamento;
  anotarTelaDoCancelamento('resposta', { motivo: cc.motivo });
  const nome = primeiroNome();
  const multa = multaDeHoje(cc.condicoes);
  const lembrete = multa
    ? `Lembrando: cancelar é quebrar o contrato e, pelo seu contrato ${clausula('6.2')}, hoje a multa é de <b>${multa}</b>.`
    : `Lembrando: cancelar é quebrar o contrato, e o seu contrato prevê multa ${clausula('6.2')}.`;
  const pergunta = '<b>Você quer manter a sua formatura ou seguir com o cancelamento?</b>';
  const manterOuCancelar = [
    { texto: 'Quero manter a minha formatura', acao: folhaFormaturaMantida, principal: true },
    { texto: 'Quero cancelar', acao: telaContaDoCancelamento },
  ];
  const vencidas = typeof parcelasDoFormando === 'function' ? parcelasDoFormando((b) => b.status === 'em_atraso') : [];

  const respostas = {
    Financeiro: {
      titulo: 'Dá para resolver <em>sem cancelar</em>',
      texto: `<p>Imprevistos acontecem, e muitas vezes dá para resolver sem cancelar.
        ${vencidas.length ? 'Você pode colocar tudo em dia agora pela 2ª via ou juntar as atrasadas num boleto único.' : ''}
        Também dá para reorganizar as suas parcelas num valor mensal que caiba no seu orçamento${taxaReprogramacao()
          ? `: o contrato prevê só uma taxa fixa de ${brl(taxaReprogramacao())} para a reprogramação ${clausula('17.3')}`
          : ', conversando com a equipe'}.</p>
        <p>Cancelar não zera o que foi combinado: como você viu, hoje a multa é de <b>${multa || 'o percentual previsto no seu contrato'}</b>.</p>`,
      botoes: [
        vencidas.length ? { texto: 'Colocar em dia agora', acao: () => abrirMotivo(motivoPorId('renegociacao')), principal: true } : null,
        { texto: 'Quero reorganizar as parcelas', acao: reorganizarAsParcelas, principal: !vencidas.length },
        { texto: 'Mesmo assim, quero cancelar', acao: telaContaDoCancelamento },
      ].filter(Boolean),
    },
    'Saiu do curso ou trocou de turma': {
      titulo: 'A sua adesão <em>continua valendo</em>',
      texto: `<p>Entendemos${nome ? `, ${nome}` : ''}. Mesmo com a mudança no curso, a sua adesão continua valendo, com todos os eventos e convites.</p><p>${lembrete}</p><p>${pergunta}</p>`,
      botoes: manterOuCancelar,
    },
    'Mudança de cidade': {
      titulo: 'A sua formatura <em>vai junto</em>',
      texto: `<p>Entendemos${nome ? `, ${nome}` : ''}. Mudar de cidade não tira a sua formatura: a sua adesão continua valendo, e muitos
        formandos voltam só para os grandes momentos, como o Baile de Gala. Os seus convites continuam garantidos para a sua família.</p>
        <p>${lembrete}</p><p>${pergunta}</p>`,
      botoes: manterOuCancelar,
    },
    'Divergências com a turma': {
      titulo: 'A sua adesão é <em>individual</em>',
      texto: `<p>A sua adesão é individual: o seu contrato é com a Indaiá, e não com a comissão nem com os colegas ${clausula('18.1')}.
        Você continua com todos os seus direitos, os eventos e os convites, independentemente de qualquer divergência na turma.</p>
        <p>${lembrete}</p><p>${pergunta}</p>`,
      botoes: manterOuCancelar,
    },
    Outros: {
      titulo: 'Obrigado por <em>contar</em>',
      texto: `<p>Obrigado por contar${nome ? `, ${nome}` : ''}. A equipe lê a sua mensagem.</p><p>${lembrete}</p><p>${pergunta}</p>`,
      botoes: manterOuCancelar,
    },
  };
  const r = respostas[cc.motivo] || respostas.Outros;

  abrirFolha(`
    <div class="olho-ajuda">Pedido de cancelamento · ${escapar(cc.motivo)}</div>
    <h2>${r.titulo}</h2>
    <div class="texto-resposta">${r.texto}</div>
    <div class="acoes-empilhadas">
      ${r.botoes.map((b, i) => `<button class="botao${b.principal ? '' : ' secundario'}" data-resposta="${i}">${escapar(b.texto)}</button>`).join('')}
    </div>
    <div class="acoes"><button class="botao fantasma" id="resposta-voltar">Voltar</button></div>
  `, (el) => {
    el.querySelectorAll('[data-resposta]').forEach((b) => b.addEventListener('click', () => r.botoes[Number(b.dataset.resposta)].acao()));
    el.querySelector('#resposta-voltar').addEventListener('click', () => telaMotivoCancelamento());
  });
}

// T1: "Quero reorganizar as parcelas" vira um pedido de Negociação, com a mensagem que ele já escreveu.
function reorganizarAsParcelas() {
  const cc = caminhoCancelamento;
  const ctx = cc.pedidoAberto ? { mudarDe: cc.pedidoAberto } : {};
  formularioAjuda(motivoPorId('renegociacao'), null, ctx, { valores: {}, texto: cc.mensagem, anexos: [] });
}

// ---------- autoatendimento do cancelamento (Dani, 21/12/2026; Fluxo S) ----------
// Depois do "Quero cancelar": Sua conta (S4) → Como pagar (S6, só se há saldo a pagar) →
// Revise e confirme (S8). A conta é a do CRM pelo termo de cada formando; o servidor
// confere tudo de novo, manda o termo para "Para assinar" e formaliza depois da assinatura.
const formaDaConta = (v) => brl(Number(v || 0));

/** S4 — Sua conta. */
async function telaContaDoCancelamento() {
  abrirFolha('<div class="vazio">Calculando a sua conta…</div>');
  const cc = caminhoCancelamento;
  let r = null;
  try { r = await chamar('/cancelamento/conta-completa'); } catch { r = null; }
  if (!r) return telaContaSoDaMulta();
  cc.conta = r;
  anotarTelaDoCancelamento('conta', { motivo: cc.motivo, resultadoVisto: r.resultado, valorVisto: r.valorResultado });
  const nome = primeiroNome();
  const linhaMulta = r.semMultaSeteDias
    ? `<p>O seu pedido veio em até 7 dias da assinatura da adesão: o cancelamento é <b>sem multa</b>.</p>`
    : `<p>${nome ? `${nome}, pelo` : 'Pelo'} seu contrato (${escapar(r.clausula)}), a multa de cancelamento é de <b>${r.multaPct}%</b> do valor total da adesão
       ${r.faixa ? `(${escapar(r.faixa.charAt(0).toLowerCase() + r.faixa.slice(1))}${r.dataFesta ? `, festa em ${dataCurta(r.dataFesta)}` : ''})` : ''}:
       ${r.multaPct}% de ${formaDaConta(r.valorAdesao)} = <b>${formaDaConta(r.multaValor)}</b>.</p>`;
  const linhaPago = r.totalPago > 0
    ? `<p>Descontamos o que você já pagou: ${r.parcelasPagas} mensalidade${r.parcelasPagas === 1 ? '' : 's'}, no total de <b>${formaDaConta(r.totalPago)}</b>. A taxa do boleto e os juros de atraso não entram nessa soma.</p>`
    : '<p>Você ainda não pagou nenhuma mensalidade.</p>';
  const resultado = r.resultado === 'a_pagar'
    ? { rotulo: 'Fica para pagar', valor: r.valorResultado }
    : r.resultado === 'reembolso'
      ? { rotulo: 'Você recebe de volta', valor: r.valorResultado }
      : { rotulo: 'Nada a pagar nem a receber', valor: 0 };
  abrirFolha(`
    <div class="olho-ajuda">Pedido de cancelamento · 1 de ${r.resultado === 'a_pagar' ? 3 : 2}</div>
    <h2>A sua <em>conta</em></h2>
    <div class="texto-resposta">
      ${linhaMulta}
      ${linhaPago}
      ${(r.contratosAParte || []).map((c) => `<p>${escapar(c.nome)}: contrato à parte, com ${formaDaConta(c.pago)} pago. A equipe confere esse acerto antes do termo.</p>`).join('')}
    </div>
    ${r.semMultaSeteDias ? '' : `<div class="dado"><span>Multa (${r.multaPct}%)</span><b>${formaDaConta(r.multaValor)}</b></div>`}
    <div class="dado"><span>Já pago</span><b>${formaDaConta(r.totalPago)}</b></div>
    <div class="dado"><span>${resultado.rotulo}</span><b class="destaque-valor">${formaDaConta(resultado.valor)}</b></div>
    <p class="rodape-nota">Cálculo pelo seu contrato. ${r.equipeConfere ? 'A equipe confere antes de o termo sair.' : 'O termo de cancelamento sai com estes valores.'}</p>
    <div class="acoes" style="flex-direction:column;gap:10px">
      <button class="botao" id="conta-seguir">${r.resultado === 'a_pagar' ? 'Continuar: como pagar' : 'Continuar'}</button>
      <button class="botao secundario" id="conta-manter">Quero manter a minha formatura</button>
    </div>
  `, (el) => {
    el.querySelector('#conta-manter').addEventListener('click', folhaFormaturaMantida);
    el.querySelector('#conta-seguir').addEventListener('click', () => (r.resultado === 'a_pagar' ? telaComoPagar() : telaRevisarCancelamento()));
  });
}

/** Sem a conta completa (servidor fora ou turma sem data): o caminho antigo, só a multa. */
async function telaContaSoDaMulta() {
  let r = null;
  try { r = await chamar('/cancelamento/conta'); } catch { r = null; }
  const texto = !r || r.multaValor == null
    ? '<p>A data da sua festa ainda não está definida no sistema, então a equipe confirma a conta com você antes do termo.</p>'
    : `<p>Faltam <b>${r.diasAteFesta} dias</b> para a sua festa (${dataCurta(r.dataFesta)}). A sua multa fica em <b>${brl(r.multaValor)}</b>. A equipe confere a conta completa e responde por aqui.</p>`;
  abrirFolha(`
    <div class="olho-ajuda">Pedido de cancelamento</div>
    <h2>Antes de <em>confirmar</em></h2>
    <div class="texto-resposta">${texto}<p>Ao confirmar, o pedido é registrado com a data de hoje, que é a que vale para a multa. Até o termo ser assinado, o contrato e os boletos continuam valendo.</p></div>
    <div class="acoes" style="flex-direction:column;gap:10px">
      <button class="botao" id="conta-manter">Quero manter a minha formatura</button>
      <button class="botao secundario" id="conta-confirmar">Confirmar o cancelamento</button>
    </div>
  `, (el) => {
    el.querySelector('#conta-manter').addEventListener('click', folhaFormaturaMantida);
    el.querySelector('#conta-confirmar').addEventListener('click', (ev) => { ev.target.disabled = true; ev.target.textContent = 'Registrando…'; enviarPedidoDeCancelamento(); });
  });
}

/**
 * S6 — Como pagar. `pedidoId` = a escolha é feita depois, dentro do pedido (a 1ª resposta pediu);
 * sem ele, é o caminho do pedido novo e a escolha segue para a revisão.
 */
async function telaComoPagar({ pedidoId = null, conta = null } = {}) {
  let r = conta || caminhoCancelamento?.conta;
  if (!r) {
    abrirFolha('<div class="vazio">Calculando…</div>');
    try { r = await chamar('/cancelamento/conta-completa'); } catch { return abrirFolha('<div class="vazio">Não foi possível abrir agora. Tente de novo em instantes.</div><div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>'); }
  }
  const f = r.formas || { pix: null, boleto: [], cartao: [] };
  const opcoes = [
    f.pix ? { forma: 'pix', parcelas: 1, titulo: 'Pix à vista', detalhe: `${formaDaConta(f.pix)}, sem juros` } : null,
    ...(f.boleto || []).map((b) => ({ forma: 'boleto', parcelas: b.parcelas, titulo: `Boleto em ${b.parcelas}x`, detalhe: `${b.parcelas}x de ${formaDaConta(b.valorParcela)} (com a taxa do boleto)` })),
    ...(f.cartao || []).map((c) => ({ forma: 'cartao', parcelas: c.parcelas, titulo: `Cartão em ${c.parcelas}x`, detalhe: `${c.parcelas}x de ${formaDaConta(c.valorParcela)} · total ${formaDaConta(c.valorTotal)}` })),
  ].filter(Boolean);
  const semCartao = opcoes.filter((o) => o.forma !== 'cartao');
  if (!pedidoId) anotarTelaDoCancelamento('forma');
  const doCartao = opcoes.filter((o) => o.forma === 'cartao');
  abrirFolha(`
    <div class="olho-ajuda">Pedido de cancelamento${pedidoId ? '' : ' · 2 de 3'}</div>
    <h2>Como você quer <em>pagar</em>?</h2>
    <div class="sub">Valor a pagar: <b>${formaDaConta(r.valorResultado)}</b>. A cobrança sai depois da assinatura do termo, com prazo de até ${r.prazoParaPagarDiasUteis || 10} dias úteis.</div>
    <div class="acoes-empilhadas" style="margin-top:12px">
      ${semCartao.map((o) => `<button class="botao secundario" data-opcao="${o.forma}:${o.parcelas}" style="text-align:left"><b>${escapar(o.titulo)}</b><br><small>${escapar(o.detalhe)}</small></button>`).join('')}
    </div>
    ${doCartao.length ? `
      <div class="campo" style="margin-top:12px"><label for="cartao-parcelas">Cartão de crédito (com os juros e a taxa da operadora)</label>
        <select id="cartao-parcelas">${doCartao.map((o) => `<option value="${o.parcelas}">${escapar(o.detalhe)}</option>`).join('')}</select></div>
      <button class="botao secundario" id="escolher-cartao">Pagar no cartão</button>` : ''}
    <p class="erro" id="pagar-erro" hidden></p>
    <div class="acoes" style="flex-direction:column;gap:10px;margin-top:14px">
      <button class="botao fantasma" id="outra-forma">Preciso de outra forma de pagamento</button>
      ${pedidoId ? '' : '<button class="botao fantasma" id="pagar-voltar">Voltar</button>'}
    </div>
  `, (el) => {
    const escolher = async (forma, parcelas, botao) => {
      const rotulo = (opcoes.find((o) => o.forma === forma && o.parcelas === parcelas) || {}).detalhe || '';
      if (!pedidoId) {
        caminhoCancelamento.escolha = { forma, parcelas, rotulo: `${forma === 'pix' ? 'Pix à vista' : forma === 'cartao' ? `Cartão em ${parcelas}x` : `Boleto em ${parcelas}x`}: ${rotulo}` };
        caminhoCancelamento.outraForma = false;
        return telaRevisarCancelamento();
      }
      botao.disabled = true; botao.textContent = 'Enviando…';
      try {
        await chamar(`/solicitacoes/${pedidoId}/cancelamento/forma`, { method: 'POST', body: JSON.stringify({ forma, parcelas }) });
        avisar('Pronto: o termo está em Para assinar');
        telaPedido(pedidoId);
      } catch (err) {
        botao.disabled = false;
        const e = el.querySelector('#pagar-erro'); e.hidden = false; e.textContent = err.detalhe || 'Não foi possível registrar agora. Tente de novo.';
      }
    };
    el.querySelectorAll('[data-opcao]').forEach((b) => b.addEventListener('click', () => {
      const [forma, n] = b.dataset.opcao.split(':');
      escolher(forma, Number(n), b);
    }));
    el.querySelector('#escolher-cartao')?.addEventListener('click', (ev) => escolher('cartao', Number(el.querySelector('#cartao-parcelas').value), ev.target));
    el.querySelector('#pagar-voltar')?.addEventListener('click', telaContaDoCancelamento);
    el.querySelector('#outra-forma').addEventListener('click', async (ev) => {
      if (!pedidoId) {
        caminhoCancelamento.escolha = null;
        caminhoCancelamento.outraForma = true;
        return telaRevisarCancelamento();
      }
      ev.target.disabled = true;
      try {
        await chamar(`/solicitacoes/${pedidoId}/cancelamento/outra-forma`, { method: 'POST', body: JSON.stringify({ texto: '' }) });
        avisar('A equipe vai propor outra forma');
        telaPedido(pedidoId);
      } catch (err) {
        ev.target.disabled = false;
        const e = el.querySelector('#pagar-erro'); e.hidden = false; e.textContent = err.detalhe || 'Não foi possível registrar agora. Tente de novo.';
      }
    });
  });
}

/** S8 — Revise e confirme, com os próximos passos. */
function telaRevisarCancelamento() {
  const cc = caminhoCancelamento;
  const r = cc.conta;
  anotarTelaDoCancelamento('revisao');
  const passos = r.resultado === 'a_pagar'
    ? (cc.outraForma
      ? 'A equipe vai propor outra forma de pagamento por aqui, no pedido. Com a forma combinada, o termo de cancelamento fica para você assinar.'
      : `O termo de cancelamento fica pronto para você assinar em <b>Para assinar</b>, aqui no portal, e também vai para o seu e-mail. Depois da assinatura, a cobrança sai sozinha, e o prazo para pagar é de até ${r.prazoParaPagarDiasUteis || 10} dias úteis.`)
    : r.resultado === 'reembolso'
      ? 'No pedido, você preenche os dados da conta para a devolução (no seu nome). Com eles, o termo fica pronto para assinar em <b>Para assinar</b>. Depois da assinatura, a devolução é programada no prazo do seu contrato e você recebe o comprovante por aqui.'
      : 'O termo de cancelamento fica pronto para você assinar em <b>Para assinar</b>, aqui no portal, e também vai para o seu e-mail.';
  abrirFolha(`
    <div class="olho-ajuda">Pedido de cancelamento · ${r.resultado === 'a_pagar' ? '3 de 3' : '2 de 2'}</div>
    <h2>Revise e <em>confirme</em></h2>
    <div class="dado"><span>Motivo</span><b>${escapar(cc.motivo)}</b></div>
    <div class="dado"><span>${r.resultado === 'a_pagar' ? 'Fica para pagar' : r.resultado === 'reembolso' ? 'Você recebe de volta' : 'Acerto'}</span><b>${r.resultado === 'quitado' ? 'nada a pagar nem a receber' : formaDaConta(r.valorResultado)}</b></div>
    ${r.resultado === 'a_pagar' ? `<div class="dado"><span>Forma de pagamento</span><b>${cc.outraForma ? 'outra forma, a combinar com a equipe' : escapar(cc.escolha?.rotulo || '')}</b></div>` : ''}
    <div class="texto-resposta" style="margin-top:12px">
      <p><b>Próximos passos e prazo.</b> ${passos}</p>
      <p>Ao confirmar, o pedido é registrado com a data de hoje, que é a que vale para o contrato. Até a assinatura do termo, o contrato e os boletos continuam valendo, e você pode desistir pelo pedido, sem custo.</p>
    </div>
    <div class="acoes" style="flex-direction:column;gap:10px">
      <button class="botao" id="revisar-confirmar">Confirmar o cancelamento</button>
      <button class="botao secundario" id="revisar-manter">Quero manter a minha formatura</button>
      <button class="botao fantasma" id="revisar-voltar">Voltar</button>
    </div>
  `, (el) => {
    el.querySelector('#revisar-manter').addEventListener('click', folhaFormaturaMantida);
    el.querySelector('#revisar-voltar').addEventListener('click', () => (r.resultado === 'a_pagar' ? telaComoPagar() : telaContaDoCancelamento()));
    el.querySelector('#revisar-confirmar').addEventListener('click', (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Registrando…';
      enviarPedidoDeCancelamento();
    });
  });
}

/** S8b — a linha do tempo do cancelamento, dentro do pedido. */
async function desenharAndamentoDoCancelamento(caixa, pedidoId, aberto) {
  if (!caixa) return;
  let a = null;
  try { a = await chamar('/cancelamento/andamento'); } catch { return; }
  if (!a || !a.etapas) return;
  const vez = { formando: 'Sua vez', equipe: 'Vez da equipe', financeiro: 'Vez do Financeiro' }[a.vez] || '';
  caixa.innerHTML = `
    <div class="cartao" style="margin-top:12px">
      <div class="secao-titulo" style="margin-top:0">Andamento do cancelamento</div>
      ${a.etapas.map((e) => `<div class="dado"><span>${e.feito ? '✓' : '○'} ${escapar(e.rotulo)}</span><b>${e.em ? dataCurta(String(e.em).slice(0, 10)) : ''}</b></div>`).join('')}
      ${a.proximo ? `<div class="faixa info" style="margin-top:10px"><div><b>${escapar(vez)}:</b> ${escapar(a.proximo)}</div></div>` : ''}
      <div class="acoes-empilhadas" style="margin-top:10px">
        ${a.etapa === 'escolher' && aberto ? '<button class="botao" id="and-escolher">Escolher a forma de pagamento</button>' : ''}
        ${a.proximo && a.proximo.includes('Para assinar') ? '<button class="botao" id="and-assinar">Assinar o termo</button>' : ''}
        ${a.proximo && a.proximo.includes('Financeiro') ? '<button class="botao" id="and-pagar">Ir para Financeiro</button>' : ''}
      </div>
    </div>`;
  caixa.querySelector('#and-escolher')?.addEventListener('click', () => telaComoPagar({ pedidoId }));
  caixa.querySelector('#and-assinar')?.addEventListener('click', () => { fecharFolha(); irPara('contrato'); });
  caixa.querySelector('#and-pagar')?.addEventListener('click', () => { fecharFolha(); irPara('financeiro'); });
}

/**
 * Registra o pedido (ou muda o assunto do pedido aberto, A10/A11) e mostra o
 * T8 — ou o T4 (insatisfação) e o acolhimento do R2b, que não passam pela conta.
 */
async function enviarPedidoDeCancelamento({ sensivel = false } = {}) {
  const cc = caminhoCancelamento;
  const payload = {
    motivo: cc.motivo, observacoes: cc.mensagem, ciente: true, ...(sensivel ? { sensivel: true } : {}),
    // S6 (21/12/2026): a forma escolhida na tela vai junto; o servidor confere e manda o termo.
    ...(cc.escolha ? { escolha: { forma: cc.escolha.forma, parcelas: cc.escolha.parcelas } } : {}),
    ...(cc.outraForma ? { outraForma: true } : {}),
  };
  abrirFolha('<div class="vazio">Registrando…</div>');
  let r;
  try {
    r = cc.pedidoAberto
      ? await chamar(`/solicitacoes/${cc.pedidoAberto.id}/assunto`, { method: 'POST', body: JSON.stringify({ tipo: 'cancelamento', payload }) })
      : await chamar('/solicitacoes', { method: 'POST', body: JSON.stringify({ tipo: 'cancelamento', payload }) });
  } catch (err) {
    if (err.codigo === 'PEDIDO_ABERTO' && err.dados?.pedidoAberto) {
      cc.pedidoAberto = err.dados.pedidoAberto;
      return enviarPedidoDeCancelamento({ sensivel });
    }
    return telaMotivoCancelamento(err.detalhe || 'Não foi possível registrar agora. Tente de novo.');
  }
  caminhoCancelamento = null;
  const nome = primeiroNome();
  const nota = `${FRASE_SETE_DIAS} ${FRASE_SETE_DIAS_CANCELAMENTO}`;
  if (sensivel) {
    return folhaPedidoEnviado({
      titulo: 'Sentimos <em>muito</em>',
      sub: `${nome ? `${nome}, a` : 'A'} sua mensagem foi direto para a equipe da formatura, com prioridade. Vamos conversar com você por aqui, com todo o cuidado, antes de qualquer decisão.`,
      protocolo: r.protocolo, pedidoId: r.id, nota,
    });
  }
  if (cc.motivo === 'Insatisfação' || falaDeQueixa(cc.mensagem)) {
    return folhaPedidoEnviado({
      titulo: 'A equipe vai <em>conversar</em> com você',
      sub: `Sentimos muito que algo não tenha saído como você esperava${nome ? `, ${nome}` : ''}. A sua mensagem foi para a equipe da formatura, que vai entender o seu caso e conversar com você por aqui, antes de qualquer decisão.`,
      protocolo: r.protocolo, pedidoId: r.id, nota,
    });
  }
  return folhaPedidoEnviado({
    titulo: 'Pedido de cancelamento <em>registrado</em>',
    sub: `Pronto${nome ? `, ${nome}` : ''}. O seu pedido foi registrado em ${dataCurta(hoje())}, e é essa a data que vale para o contrato. ${
      cc.conta?.resultado === 'reembolso'
        ? 'Abra o pedido e preencha os dados da conta para a devolução: com eles, o termo fica pronto para assinar em Para assinar.'
        : cc.outraForma || cc.conta?.equipeConfere || !cc.conta
          ? 'A equipe confere e responde por aqui em até 1 dia útil.'
          : cc.conta?.resultado === 'a_pagar' && !cc.escolha
            ? 'Abra o pedido para escolher a forma de pagamento.'
            : 'Em instantes, o termo de cancelamento aparece em Para assinar, aqui no portal, e também vai para o seu e-mail.'
    } Até o termo ser assinado, os boletos continuam valendo. Mudou de ideia? Abra o pedido e toque em "Desistir do cancelamento", sem custo.`,
    protocolo: r.protocolo, pedidoId: r.id, nota,
  });
}

// ---------- meus pedidos -----------------------------------------------------
// 11/11/2026 — cada pedido é uma CONVERSA. A equipe responde, pergunta ("pode
// anexar o comprovante?") ou encerra, e o formando responde ali mesmo, com
// anexo. Enquanto a equipe espera por ele, o pedido diz "Aguardando você".
// Respondeu um pedido resolvido nos últimos 7 dias? Ele volta para a equipe.
// Sem prazo na tela (decisão de 22/09): o prazo é só da equipe, no CRM.
const STATUS_PEDIDO = {
  aberta: 'Recebido', pendente: 'Recebido', em_atendimento: 'Em atendimento', aguardando_formando: 'Aguardando você',
  concluida: 'Resolvido', atendida: 'Resolvido', recusada: 'Não aprovado', cancelada: 'Cancelado',
};
const CLASSE_PEDIDO = {
  aberta: 's-em_aberto', pendente: 's-em_aberto', em_atendimento: 's-em_analise', aguardando_formando: 's-em_atraso',
  concluida: 's-pago', atendida: 's-pago', recusada: 's-nao_gerado', cancelada: 's-nao_gerado',
};
const DIAS_PARA_REABRIR = 7;

/** O rótulo do status, com os desfechos de 19/11/2026 (A8 arquivado, A12 concluído por você / mantido). */
function rotuloDoStatus(s) {
  if (s.payload?.arquivadoSemRetorno) return 'Arquivado sem retorno';
  if (s.payload?.desfecho === 'mantido') return 'Mantido';
  if (s.payload?.desfecho === 'resolvido_pelo_formando') return 'Concluído por você';
  return STATUS_PEDIDO[s.status] || s.status;
}
const horaDoPedido = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function telaMeusPedidos() {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let r;
  try { r = await chamar('/solicitacoes'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir seus pedidos agora.</div>'); }
  const lista = r.solicitacoes || [];
  const esperando = lista.filter((s) => s.status === 'aguardando_formando');
  // Fluxo N (21/12/2026): o cancelamento começado e não concluído também aparece aqui.
  const parado = await chamar('/cancelamento/rascunho').catch(() => null);
  const itemParado = !parado ? '' : parado.status === 'andamento'
    ? `<button class="item" id="pedido-parado"><div class="quando"><strong>Pedido de cancelamento não concluído</strong>
        <span>Você começou e não terminou${parado.prazo ? `. Arquiva em ${dataCurta(parado.prazo)} se não for concluído` : ''}. Toque para continuar.</span></div>
        <div class="quanto"><b>${dataCurta(String(parado.iniciadoEm).slice(0, 10))}</b><span class="seta">›</span></div></button>`
    : `<div class="item"><div class="quando"><strong>Pedido de cancelamento não concluído</strong>
        <span>Arquivado em ${dataCurta(String(parado.encerradoEm || '').slice(0, 10))}. A sua contratação continua valendo.</span>
        <span class="marca-status s-nao_gerado">Arquivado sem conclusão</span></div></div>`;

  abrirFolha(`
    <h2>Meus <em>pedidos</em></h2>
    <div class="sub">Tudo o que você pediu, com o protocolo e a conversa com a equipe.</div>

    <div data-faixa-avisos></div>
    ${esperando.length ? `<div class="faixa alerta"><div><b>${esperando.length === 1 ? 'Um pedido espera' : `${esperando.length} pedidos esperam`} a sua resposta.</b>
      A equipe precisa de uma informação para continuar.</div></div>` : ''}

    ${itemParado ? `<div class="lista">${itemParado}</div>` : ''}
    ${lista.length ? `
      <div class="lista">
        ${lista.map((s) => `
          <button class="item" data-pedido="${escapar(s.id)}">
            <div class="quando">
              <strong>${escapar(s.payload?.assunto || s.rotulo || 'Pedido')}</strong>
              <span>${escapar(s.ultimaMensagem ? `${s.ultimaMensagem.autor === 'equipe' ? 'Equipe: ' : 'Você: '}${s.ultimaMensagem.texto}` : s.payload?.mensagem || '')}</span>
              <br><span class="protocolo">${escapar(s.protocolo || '')}</span>
              <span class="marca-status ${CLASSE_PEDIDO[s.status] || 's-em_aberto'}">${escapar(rotuloDoStatus(s))}</span>
            </div>
            <div class="quanto"><b>${dataCurta(s.criadoEm.slice(0, 10))}</b><span class="seta">›</span></div>
          </button>`).join('')}
      </div>` : '<div class="cartao plano"><div class="vazio">Você ainda não fez nenhum pedido.</div></div>'}

    <div class="acoes dupla">
      <button class="botao" id="novo-pedido">Novo pedido</button>
      <button class="botao fantasma" data-fechar-folha>Fechar</button>
    </div>
  `, (el) => {
    el.querySelector('#novo-pedido').addEventListener('click', telaAjuda);
    prepararFaixaDosAvisos(el);
    el.querySelectorAll('[data-pedido]').forEach((b) => b.addEventListener('click', () => telaPedido(b.dataset.pedido)));
    el.querySelector('#pedido-parado')?.addEventListener('click', () => telaCancelamentoAviso());
  });
}

async function abrirAnexoDoPedido(pedidoId, anexoId) {
  try {
    const a = await chamar(`/solicitacoes/${pedidoId}/anexos/${anexoId}`);
    // O CRM devolve um link assinado (vale 1 hora); o protótipo, o arquivo.
    if (a.url) { window.open(a.url, '_blank', 'noopener'); return; }
    const [cabeca, base64] = a.conteudo.split(',');
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: cabeca.match(/data:([^;]+)/)?.[1] || a.tipo }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch { avisar('Não foi possível abrir o arquivo'); }
}

async function telaPedido(id, erro, rascunho = null) {
  if (!rascunho) abrirFolha('<div class="vazio">Carregando…</div>');
  let s;
  try { s = await chamar(`/solicitacoes/${id}`); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir este pedido agora.</div><div class="acoes"><button class="botao fantasma" id="voltar-pedidos">Voltar</button></div>', (el) => el.querySelector('#voltar-pedidos').addEventListener('click', telaMeusPedidos)); }

  const f = rascunho || { texto: '', anexos: [] };
  const encerrado = !PEDIDO_ABERTO(s);
  const quando = s.resolvidoEm || s.criadoEm;
  const podeReabrir = encerrado && s.status !== 'cancelada' && Date.now() - new Date(quando).getTime() < DIAS_PARA_REABRIR * 86400000;
  const podeResponder = !encerrado || podeReabrir;
  // A11/A12 (19/11/2026): no pedido aberto, "Mudar de assunto" e "Este assunto já foi resolvido".
  // O de cancelamento não muda de assunto: "já foi resolvido" nele é desistir de cancelar (mantido).
  const ehCancelamento = s.tipo === 'cancelamento';
  // D11: a equipe pediu os dados bancários da devolução e ele ainda não mandou.
  const pedeDadosBancarios = !encerrado && ehCancelamento && s.payload?.dadosBancarios?.pedido && !s.payload.dadosBancarios.preenchido;
  const campos = s.payload?.campos || [];

  const bolha = (m, i) => `
    <div class="msg ${m.autor === 'equipe' ? 'equipe' : 'formando'}">
      <div class="msg-autor">${m.autor === 'equipe' ? `${escapar(m.quem || 'Equipe Indaiá')} · Indaiá` : 'Você'} <time>${horaDoPedido(m.criadoEm)}</time></div>
      ${i === 0 && campos.length ? `<div class="msg-campos">${campos.map((c) => `<div><span>${escapar(c.rotulo)}</span><b>${escapar(c.valor)}</b></div>`).join('')}</div>` : ''}
      ${m.texto ? `<div class="msg-texto">${escapar(m.texto).replace(/\n/g, '<br>')}</div>` : ''}
      ${m.anexos?.length ? `<div class="msg-anexos">${m.anexos.map((a) => `
        <button class="msg-anexo" data-anexo="${escapar(a.id)}">${ICONES.anexo}<span>${escapar(a.arquivo)}</span></button>`).join('')}</div>` : ''}
    </div>`;

  abrirFolha(`
    <div class="olho-ajuda">${escapar(s.protocolo)} · aberto em ${dataCurta(s.criadoEm.slice(0, 10))}</div>
    <h2>${escapar(s.payload?.assunto || s.rotulo || 'Pedido')}</h2>
    <span class="marca-status ${CLASSE_PEDIDO[s.status] || 's-em_aberto'}">${escapar(rotuloDoStatus(s))}</span>

    ${pedeDadosBancarios
      ? '<div class="faixa alerta" style="margin-top:12px"><div><b>Falta enviar os seus dados bancários.</b> Preencha o formulário "Dados para a devolução", logo abaixo da conversa, e toque em Enviar.</div><button class="botao" id="ir-dados-bancarios" style="margin-top:8px">Preencher os dados</button></div>'
      : s.status === 'aguardando_formando' ? '<div class="faixa alerta" style="margin-top:12px"><div><b>A equipe precisa de você.</b> Responda abaixo para o pedido continuar.</div></div>' : ''}

    ${ehCancelamento ? '<div id="andamento-cancelamento"></div>' : ''}

    <div class="conversa">
      ${(s.mensagens || []).map(bolha).join('')}
      ${!encerrado && (s.mensagens || []).slice(-1)[0]?.autor === 'formando'
        ? '<div class="conversa-nota">A equipe já recebeu. A resposta chega aqui e por e-mail.</div>' : ''}
      ${encerrado ? `<div class="conversa-nota">${s.payload?.arquivadoSemRetorno ? 'Solicitação encerrada e arquivada sem retorno' : s.payload?.desfecho === 'mantido' ? 'Você manteve a sua formatura' : s.status === 'recusada' ? 'Pedido não aprovado' : s.status === 'cancelada' ? 'Pedido cancelado' : 'Pedido resolvido'} em ${dataCurta(String(quando).slice(0, 10))}.</div>` : ''}
    </div>

    ${pedeDadosBancarios ? `
      <div class="cartao" id="dados-bancarios" style="margin-top:14px">
        <div class="secao-titulo" style="margin-top:0">Dados para a devolução</div>
        <p class="rodape-nota" id="db-regras"><b>Antes de preencher:</b> a conta e a chave PIX precisam estar no <b>seu nome</b>, com o mesmo CPF do contrato. O banco só faz a devolução por PIX para chave <b>CPF ou CNPJ</b>; chave de e-mail, celular ou aleatória ele recusa. Sem chave CPF, a devolução vai por <b>TED</b> para a conta informada, então confira banco, agência e conta com o dígito.</p>
        <div class="campo"><label for="db-titular">Nome completo do titular</label><input id="db-titular" maxlength="255" autocomplete="name" /></div>
        <div class="campo"><label for="db-cpf">CPF do titular</label><input id="db-cpf" maxlength="14" inputmode="numeric" /></div>
        <div class="campo"><label for="db-banco">Banco</label>
          <select id="db-banco"><option value="">Escolha…</option>${BANCOS_DA_DEVOLUCAO.map((b) => `<option value="${b.codigo}">${escapar(b.nome)} (${b.codigo})</option>`).join('')}<option value="outro">Outro banco (informar o código)</option></select></div>
        <div class="campo" id="db-campo-codigo" hidden><label for="db-codigo">Código do banco (3 números)</label><input id="db-codigo" maxlength="4" inputmode="numeric" placeholder="ex.: 085" /></div>
        <div class="campo"><label for="db-agencia">Agência (sem o dígito)</label><input id="db-agencia" maxlength="6" inputmode="numeric" placeholder="ex.: 0001" /></div>
        <div class="campo"><label for="db-conta">Conta com o dígito</label><input id="db-conta" maxlength="30" placeholder="ex.: 12345-6" /></div>
        <div class="campo"><label for="db-tipo">Tipo da chave PIX</label>
          <select id="db-tipo"><option value="">Escolha…</option><option value="cpf">CPF</option><option value="cnpj">CNPJ</option><option value="email">E-mail</option><option value="celular">Celular</option><option value="aleatoria">Chave aleatória</option></select></div>
        <div class="campo"><label for="db-chave">Chave PIX</label><input id="db-chave" maxlength="140" /></div>
        <p class="rodape-nota" id="db-aviso-chave" hidden>O banco só faz a devolução por PIX para chave <b>CPF ou CNPJ</b>. Com esta chave, a devolução vai por <b>transferência para a conta informada acima</b>. Confira banco, agência e conta.</p>
        <div class="faixa info" id="db-confira" hidden style="margin-top:12px"></div>
        <p class="erro" id="db-erro" hidden></p>
        <p class="rodape-nota">Os dados entram no termo de cancelamento e são usados só para a devolução.</p>
      </div>` : ''}

    ${podeResponder ? `
      <div class="responder-pedido">
        ${encerrado ? '<div class="dica">Não resolveu? Responda e o pedido volta para a equipe.</div>' : ''}
        <div class="campo">
          <label for="resposta-texto">${pedeDadosBancarios ? 'Quer escrever algo para a equipe? (opcional)' : 'Sua resposta'}</label>
          <textarea id="resposta-texto" rows="3" maxlength="4000" placeholder="Escreva aqui">${escapar(f.texto)}</textarea>
        </div>
        ${blocoDeAnexos('Anexos', '', false)}
        ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
        <div class="acoes"><button class="botao" id="enviar-resposta">${pedeDadosBancarios ? 'Enviar' : encerrado ? 'Reabrir e enviar' : 'Enviar resposta'}</button></div>
      </div>` : encerrado ? '<p class="rodape-nota">Precisa de ajuda com outra coisa? Abra um novo pedido.</p>' : ''}

    ${!encerrado ? `
      <div class="desistir-pedido" id="resolvido-caixa">
        ${ehCancelamento ? '' : '<button class="botao secundario" id="mudar-assunto">Mudar de assunto</button>'}
        <button class="botao fantasma" id="ja-resolvido">Este assunto já foi resolvido</button>
      </div>
      <p class="rodape-nota">${FRASE_SETE_DIAS}${ehCancelamento ? ` ${FRASE_SETE_DIAS_CANCELAMENTO}` : ''}</p>` : ''}

    <div class="acoes"><button class="botao fantasma" id="voltar-pedidos">Voltar para Meus pedidos</button></div>
  `, (el) => {
    el.querySelector('#voltar-pedidos').addEventListener('click', telaMeusPedidos);
    el.querySelectorAll('[data-anexo]').forEach((b) => b.addEventListener('click', () => abrirAnexoDoPedido(s.id, b.dataset.anexo)));
    const conversa = el.querySelector('.conversa');
    conversa?.lastElementChild?.scrollIntoView({ block: 'nearest' });
    if (!encerrado) ligarAssuntoResolvido(el, s);
    // S8b (21/12/2026): a linha do tempo do cancelamento e o próximo passo.
    if (ehCancelamento) desenharAndamentoDoCancelamento(el.querySelector('#andamento-cancelamento'), s.id, !encerrado);
    if (pedeDadosBancarios) {
      // D11: o formulário fica abaixo da conversa; a Aline (teste de 23/11) não o viu e respondeu
      // pela caixa de mensagem. O botão do aviso leva direto a ele.
      const form = el.querySelector('#dados-bancarios');
      el.querySelector('#ir-dados-bancarios')?.addEventListener('click', () => {
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.querySelector('#db-titular')?.focus({ preventScroll: true });
      });
    }
    // S7b (04/12/2026): banco da lista; "Outro banco" abre o campo do código.
    const bancoDaLista = el.querySelector('#db-banco');
    if (bancoDaLista) {
      const mostrarCodigo = () => { el.querySelector('#db-campo-codigo').hidden = bancoDaLista.value !== 'outro'; };
      bancoDaLista.addEventListener('change', mostrarCodigo);
      mostrarCodigo();
    }
    // Mexeu em qualquer campo depois do "Confira": a conferência vale de novo.
    el.querySelectorAll('#dados-bancarios input, #dados-bancarios select').forEach((c) => c.addEventListener('input', () => {
      const confira = el.querySelector('#db-confira');
      if (confira) confira.hidden = true;
      f.dadosConferidos = null;
    }));
    // D16a (30/11/2026): chave de e-mail, celular ou aleatória → avisa que vai por transferência.
    const tipoDaChave = el.querySelector('#db-tipo');
    if (tipoDaChave) {
      const avisarChave = () => {
        const aviso = el.querySelector('#db-aviso-chave');
        if (aviso) aviso.hidden = !tipoDaChave.value || ['cpf', 'cnpj'].includes(tipoDaChave.value);
      };
      tipoDaChave.addEventListener('change', avisarChave);
      avisarChave();
    }
    if (!podeResponder) return;
    el.querySelector('#resposta-texto').addEventListener('input', (e) => { f.texto = e.target.value; });
    ligarAnexos(el, f.anexos);
    el.querySelector('#enviar-resposta').addEventListener('click', async (e) => {
      f.texto = el.querySelector('#resposta-texto').value.trim();
      const temMensagem = f.texto.length >= 2 || f.anexos.length > 0;
      // D11 (23/11/2026, pedido da Dani): um botão só. Com o formulário dos dados bancários na
      // tela, "Enviar" manda os dados e, se ele escreveu algo, a mensagem junto.
      if (pedeDadosBancarios) {
        const r = lerDadosBancarios(el);
        if (r.vazio && !temMensagem) return r.mostrarErro('Preencha os dados para a devolução.');
        if (!r.vazio) {
          if (r.faltando) return r.mostrarErro(`Preencha ${r.faltando}.`);
          // S7b (04/12/2026): tela "confira os seus dados" antes de enviar. O 2º toque em Enviar,
          // com os mesmos dados, é a confirmação.
          const assinatura = JSON.stringify(r.dados);
          if (f.dadosConferidos !== assinatura) {
            f.dadosConferidos = assinatura;
            r.mostrarConferencia();
            e.target.textContent = 'Está certo, enviar';
            return;
          }
          e.target.disabled = true; e.target.textContent = 'Enviando…';
          try {
            await chamar(`/solicitacoes/${id}/dados-bancarios`, { method: 'POST', body: JSON.stringify(r.dados) });
          } catch (err) {
            e.target.disabled = false; e.target.textContent = 'Enviar';
            f.dadosConferidos = null;
            el.querySelector('#db-confira').hidden = true;
            return r.mostrarErro(err.detalhe || 'Não foi possível enviar agora. Tente de novo.');
          }
          if (!temMensagem) {
            avisar('Dados enviados para a equipe');
            return telaPedido(id);
          }
        }
      } else if (!temMensagem) return telaPedido(id, 'Escreva a resposta ou anexe um arquivo.', f);
      e.target.disabled = true; e.target.textContent = 'Enviando…';
      try {
        await chamar(`/solicitacoes/${id}/mensagens`, {
          method: 'POST',
          body: JSON.stringify({ texto: f.texto, anexos: await anexosParaEnvio(f.anexos) }),
        });
        f.anexos.forEach((x) => x.__url && URL.revokeObjectURL(x.__url));
        avisar('Resposta enviada para a equipe');
        telaPedido(id);
      } catch (err) {
        const mensagens = { pedido_encerrado: 'Este pedido já foi encerrado. Abra um novo pedido.', arquivo_grande: 'Algum arquivo passa de 8 MB.', tipo_nao_aceito: 'Algum arquivo não é foto nem PDF.' };
        telaPedido(id, mensagens[err.message] || 'Não foi possível enviar agora. Tente de novo.', f);
      }
    });
  });
}

/**
 * A12 (decisão de 19/11/2026): "Este assunto já foi resolvido" → "Ficou mais alguma coisa?"
 * com Concluir tudo / Mudar de assunto. No pedido de cancelamento, é desistir de cancelar:
 * fica MANTIDO, sem custo. A pergunta aparece na própria tela, sem janela do navegador.
 */
function ligarAssuntoResolvido(el, s) {
  const caixa = el.querySelector('#resolvido-caixa');
  const ehCancelamento = s.tipo === 'cancelamento';
  const aberto = { id: s.id, protocolo: s.protocolo, tipo: s.tipo, assunto: s.payload?.assunto || s.rotulo || 'Pedido' };
  el.querySelector('#mudar-assunto')?.addEventListener('click', () => telaAjuda({ mudarDe: aberto }));
  el.querySelector('#ja-resolvido').addEventListener('click', () => {
    caixa.innerHTML = ehCancelamento
      ? `<div class="faixa"><div><b>Quer manter a sua formatura e desistir do cancelamento?</b> Sem custo nenhum: o pedido é encerrado e tudo continua como estava.</div></div>
        <div class="acoes dupla">
          <button class="botao" id="concluir-tudo">Sim, quero manter a minha formatura</button>
          <button class="botao fantasma" id="resolvido-voltar">Voltar</button>
        </div>`
      : `<div class="faixa"><div><b>Ficou mais alguma coisa?</b></div></div>
        <div class="acoes dupla">
          <button class="botao" id="concluir-tudo">Concluir tudo</button>
          <button class="botao secundario" id="mudar-assunto-2">Mudar de assunto</button>
        </div>
        <div class="acoes"><button class="botao fantasma" id="resolvido-voltar">Voltar</button></div>`;
    caixa.querySelector('#resolvido-voltar').addEventListener('click', () => telaPedido(s.id));
    caixa.querySelector('#mudar-assunto-2')?.addEventListener('click', () => telaAjuda({ mudarDe: aberto }));
    caixa.querySelector('#concluir-tudo').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Concluindo…';
      try {
        await chamar(`/solicitacoes/${s.id}/concluir`, { method: 'POST', body: '{}' });
        if (ehCancelamento) return folhaFormaturaMantida();
        avisar('Pedido concluído');
        telaPedido(s.id);
      } catch (err) {
        telaPedido(s.id, err.detalhe || (err.message === 'pedido_encerrado' ? 'Este pedido já foi encerrado.' : 'Não foi possível concluir agora. Tente de novo.'));
      }
    });
  });
}

/**
 * D11 (decisão de 19/11/2026): lê o formulário dos dados bancários da devolução. Quem envia é
 * o botão "Enviar" da resposta (um botão só, 23/11). O erro aparece em destaque no formulário:
 * no teste de 23/11 a recusa (CPF inválido) passou despercebida.
 */
// S7b (04/12/2026): os bancos mais usados, a MESMA lista de crm-backend
// area-formando/area-formando-bancos.ts (BANCOS_COMUNS). Mudou lá, mude aqui.
const BANCOS_DA_DEVOLUCAO = [
  ['001', 'Banco do Brasil'], ['104', 'Caixa'], ['237', 'Bradesco'], ['341', 'Itaú'], ['033', 'Santander'],
  ['260', 'Nubank'], ['077', 'Inter'], ['336', 'C6 Bank'], ['380', 'PicPay'], ['323', 'Mercado Pago'],
  ['290', 'PagBank'], ['748', 'Sicredi'], ['756', 'Sicoob'], ['041', 'Banrisul'], ['208', 'BTG Pactual'],
  ['212', 'Banco Original'], ['197', 'Stone'], ['403', 'Cora'], ['070', 'BRB'], ['422', 'Safra'],
].map(([codigo, nome]) => ({ codigo, nome }));

function lerDadosBancarios(el) {
  const campo = (id) => el.querySelector(`#db-${id}`);
  const erro = campo('erro');
  const dados = {
    titular: campo('titular').value.trim(),
    cpf: campo('cpf').value.trim(),
    bancoCodigo: campo('banco').value === 'outro' ? campo('codigo').value.trim() : campo('banco').value,
    agencia: campo('agencia').value.trim(),
    conta: campo('conta').value.trim(),
    tipoChave: campo('tipo').value,
    chave: campo('chave').value.trim(),
  };
  const doBanco = BANCOS_DA_DEVOLUCAO.find((b) => b.codigo === dados.bancoCodigo);
  dados.banco = doBanco ? doBanco.nome : dados.bancoCodigo ? `Banco ${dados.bancoCodigo}` : '';
  const faltando = [['titular', 'o nome do titular'], ['cpf', 'o CPF'], ['bancoCodigo', 'o banco'], ['agencia', 'a agência'], ['conta', 'a conta'], ['tipoChave', 'o tipo da chave PIX'], ['chave', 'a chave PIX']]
    .find(([k]) => !dados[k])?.[1] ?? null;
  const mostrarErro = (frase) => {
    erro.hidden = false;
    erro.textContent = frase;
    erro.className = 'faixa alerta';
    erro.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const mostrarConferencia = () => {
    erro.hidden = true;
    const pix = ['cpf', 'cnpj'].includes(dados.tipoChave);
    const quadro = campo('confira');
    quadro.innerHTML = `<div><b>Confira os seus dados antes de enviar.</b> Se algo estiver errado, a devolução não chega.
      <div class="dado"><span>Titular</span><b>${escapar(dados.titular)}</b></div>
      <div class="dado"><span>CPF</span><b>${escapar(dados.cpf)}</b></div>
      <div class="dado"><span>Banco</span><b>${escapar(dados.banco)}${doBanco ? ` (${dados.bancoCodigo})` : ''}</b></div>
      <div class="dado"><span>Agência</span><b>${escapar(dados.agencia)}</b></div>
      <div class="dado"><span>Conta</span><b>${escapar(dados.conta)}</b></div>
      <div class="dado"><span>Como a devolução sai</span><b>${pix ? `PIX na chave ${escapar(dados.chave)}` : 'TED para a conta acima'}</b></div>
      <p style="margin-top:6px">Está tudo certo? Toque em <b>Está certo, enviar</b>. Para corrigir, é só mudar o campo.</p></div>`;
    quadro.hidden = false;
    quadro.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  return { dados, faltando, vazio: ['titular', 'cpf', 'bancoCodigo', 'agencia', 'conta', 'tipoChave', 'chave'].every((k) => !dados[k]), mostrarErro, mostrarConferencia };
}

// ---------- "você já pagou este boleto?" -------------------------------------
/**
 * Antes de nascer um segundo boleto (2ª via, boleto único) ou de trocar o dia
 * do vencimento (decisão da Dani, 18/12/2026).
 *
 * O banco leva até 3 dias úteis para confirmar um pagamento, e nesse meio tempo
 * a parcela aparece aqui como vencida. A Kerolin (7502) pagou em 14/12, viu a
 * parcela vencida em 17/12, gerou a 2ª via e pagou de novo. Não há como
 * consultar o pagamento antes do banco avisar, então a pergunta é a proteção.
 *
 * `jaPagou` só vem quando dá para seguir mesmo com o boleto pago; sem ele, o
 * "Já paguei" para aqui e nada é gerado.
 */
function perguntarSeJaPagou(parcelas, { naoPagou, jaPagou, voltar }) {
  const uma = parcelas.length === 1;
  const visiveis = parcelas.slice(0, 6);
  abrirFolha(`
    <h2>Você já pagou ${uma ? 'este <em>boleto</em>' : 'algum destes <em>boletos</em>'}?</h2>
    <div class="sub">O banco leva até 3 dias úteis para confirmar um pagamento. Até lá, a parcela continua
    aparecendo em aberto ou vencida aqui, mesmo paga.</div>
    ${visiveis.map((b) => `
      <div class="dado">
        <span>${escapar(nomeCobranca(b))} <small>(${b.status === 'em_atraso' || b.status === 'em_analise' ? 'venceu' : 'vence'} em ${dataCurta(b.vencimento)})</small></span>
        <b>${brl(b.status === 'em_aberto' ? aPagar(b) : b.valor + (b.taxaBoleto || 0))}</b>
      </div>`).join('')}
    ${parcelas.length > visiveis.length ? `<p class="rodape-nota">e mais ${parcelas.length - visiveis.length}</p>` : ''}
    <div class="faixa info" style="margin-top:14px"><div>Na dúvida, confira o extrato da sua conta. Se o aplicativo do
    banco disse que o boleto <b>já foi pago</b>, escolha “Já paguei”.</div></div>
    <div class="acoes dupla">
      <button class="botao" id="ainda-nao-paguei">Ainda não paguei</button>
      <button class="botao secundario" id="ja-paguei">Já paguei</button>
    </div>
    <div class="acoes">${voltar
      ? '<button class="botao fantasma" id="voltar-pergunta">Voltar</button>'
      : '<button class="botao fantasma" data-fechar-folha>Fechar</button>'}</div>
  `, (el) => {
    el.querySelector('#ainda-nao-paguei').addEventListener('click', () => naoPagou());
    el.querySelector('#ja-paguei').addEventListener('click', () => (jaPagou ? jaPagou() : telaAguardarConfirmacao(parcelas)));
    el.querySelector('#voltar-pergunta')?.addEventListener('click', () => voltar());
  });
}

/** Já pagou: nada é gerado. O comprovante é o caminho se o banco demorar. */
function telaAguardarConfirmacao(parcelas) {
  const uma = parcelas.length === 1;
  abrirFolha(`
    <h2>Aguarde a <em>confirmação</em></h2>
    <div class="sub">Não geramos outro boleto, para você não pagar duas vezes.</div>
    <div class="faixa info"><div>A confirmação do banco chega em até <b>3 dias úteis</b> depois do pagamento, e a parcela
    muda para <b>paga</b> sozinha. Se passar disso e ela continuar em aberto, envie o comprovante que a equipe confere.</div></div>
    ${uma ? '' : '<div class="secao-titulo">Qual você pagou?</div>'}
    ${parcelas.map((b) => `
      <div class="acoes"><button class="botao secundario" data-comprovante="${escapar(b.id)}">${uma
        ? 'Enviar comprovante' : `Comprovante da ${escapar(nomeCobranca(b).toLowerCase())} (${dataCurta(b.vencimento)})`}</button></div>`).join('')}
    <div class="acoes"><button class="botao" data-fechar-folha>Entendi</button></div>
  `, (el) => {
    el.querySelectorAll('[data-comprovante]').forEach((botao) => botao.addEventListener('click', () => {
      const b = parcelas.find((p) => String(p.id) === botao.dataset.comprovante);
      formularioComprovante(b.id, b);
    }));
  });
}

// ---------- 2ª via de parcela vencida ----------------------------------------
// Boleto vencido o banco recusa. Decisão da equipe (22/09/2026): a 2ª via vence
// em 5 dias — sem escolha de data. O valor vem do servidor
// (/segunda-via/simular), com a mesma conta da emissão: o que aparece aqui é o
// valor do boleto.
function formularioSegundaVia(id, boleto, erro) {
  const venc = new Date(`${hoje()}T12:00:00`);
  venc.setDate(venc.getDate() + DIAS_SEGUNDA_VIA);
  const novoVencimento = venc.toISOString().slice(0, 10);
  const atraso = Math.abs(diasAte(boleto.vencimento));

  abrirFolha(`
    <h2>2ª via da <em>${escapar(nomeCobranca(boleto).toLowerCase())}</em></h2>
    <div class="sub">Venceu em ${dataCurta(boleto.vencimento)} · ${atraso} dia${atraso === 1 ? '' : 's'} de atraso</div>

    <div class="dado"><span>Valor da parcela</span><b>${brl(boleto.valor)}</b></div>
    <div class="dado" id="p-linha-multa" hidden><span>Multa por atraso <small id="p-multa-pct"></small></span><b id="p-multa"></b></div>
    <div class="dado"><span>Juros de mora <small id="p-dias"></small></span><b id="p-juros">…</b></div>
    <div class="dado"><span>Novo vencimento</span><b>${dataCurta(novoVencimento)} <small>(em ${DIAS_SEGUNDA_VIA} dias)</small></b></div>
    <div class="dado"><span>Valor da 2ª via</span><b${boleto.taxaBoleto ? '' : ' class="destaque-valor"'} id="p-total">calculando…</b></div>
    ${boleto.taxaBoleto ? `<div class="dado"><span>Taxa administrativa de gestão de conta</span><b>+ ${brl(boleto.taxaBoleto)}</b></div>
    <div class="dado"><span>Total do boleto</span><b class="destaque-valor" id="p-total-boleto">calculando…</b></div>` : ''}

    <div class="faixa info" style="margin-top:14px">
      <div>O valor da parcela é fixo. Depois do vencimento entram juros de mora de 1% ao mês,
      calculados por dia, até o novo vencimento ${clausula("4.3")}.</div>
    </div>
    ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}

    <div class="acoes dupla">
      <button class="botao" id="gerar-2via" disabled>Gerar 2ª via</button>
      <button class="botao secundario" id="voltar-boleto">Voltar</button>
    </div>
    <p class="rodape-nota">O juro corre por dia até o vencimento escolhido. Se você já pagou
    esta parcela, envie o comprovante em vez de gerar a 2ª via.</p>
  `, (el) => {
    const gerar = el.querySelector('#gerar-2via');
    chamar(`/financeiro/${id}/segunda-via/simular`, { method: 'POST', body: JSON.stringify({ novoVencimento }) })
      .then((e) => {
        if (!el.querySelector('#p-total')) return;   // a folha já mudou
        // Multa de 2% do atraso, a mesma do boleto (30/11/2026).
        if (e.multa > 0) {
          el.querySelector('#p-linha-multa').hidden = false;
          el.querySelector('#p-multa-pct').textContent = `(${String(e.multaPct).replace('.', ',')}%)`;
          el.querySelector('#p-multa').textContent = `+ ${brl(e.multa)}`;
        }
        el.querySelector('#p-juros').textContent = `+ ${brl(e.juros)}`;
        el.querySelector('#p-dias').textContent = `(1% ao mês, ${e.diasAtraso} dias)`;
        el.querySelector('#p-total').textContent = brl(e.total);
        const totalBoleto = el.querySelector('#p-total-boleto');
        if (totalBoleto) totalBoleto.textContent = brl(arredondar(e.total + boleto.taxaBoleto));
        gerar.disabled = false;
      })
      .catch(() => { const t = el.querySelector('#p-total'); if (t) t.textContent = 'não foi possível calcular'; });

    el.querySelector('#voltar-boleto').addEventListener('click', () => abrirBoleto(id, { individual: true }));
    gerar.addEventListener('click', async () => {
      gerar.disabled = true; gerar.textContent = 'Gerando…';
      try {
        const r = await chamar(`/financeiro/${id}/segunda-via`, { method: 'POST', body: JSON.stringify({ novoVencimento }) });
        estado.financeiro = await chamar('/financeiro');
        abaFinanceiro();
        avisar('2ª via gerada');
        // No protótipo a parcela mantém o id; no CRM a 2ª via é uma cobrança
        // NOVA e a antiga sai da lista — abrir o id velho mostraria "não
        // encontrada" logo depois de dar certo.
        abrirBoleto(r?.novoBillId || id, { individual: true });
      } catch (err) {
        // Falta o endereço: em vez de mostrar o erro e deixar a pessoa parada,
        // abre o formulário e volta para cá quando ela terminar. O boleto NÃO
        // foi emitido — a parcela antiga continua de pé.
        if (codigoDoErro(err) === 'endereco_incompleto') {
          return telaEndereco({
            aviso: err.detalhe || err?.corpo?.message || 'Para emitir o boleto, falta o seu endereço.',
            depois: () => formularioSegundaVia(id, boleto),
          });
        }
        const mensagens = {
          nao_esta_vencida: 'Esta parcela não está vencida.',
          data_invalida: 'Não foi possível usar esta data.',
          data_longe: `A 2ª via vence em até ${DIAS_SEGUNDA_VIA} dias.`,
        };
        // `detalhe` é a frase que o CRM já manda pronta e explicando; os códigos
        // acima são do protótipo, que devolve erro em uma palavra.
        formularioSegundaVia(id, boleto, mensagens[err.message] || err.detalhe || 'Não foi possível gerar agora.');
      }
    });
  });
}

// ---------- contestar uma cobrança -------------------------------------------
function formularioContestacao(id, boleto) {
  const MOTIVOS = [
    'Já paguei esta parcela',
    'O valor está diferente do contratado',
    'Não reconheço esta cobrança',
    'Cancelei ou troquei de turma',
    'Outro motivo',
  ];
  abrirFolha(`
    <h2>Contestar <em>cobrança</em></h2>
    <div class="sub">${escapar(nomeCobranca(boleto))} · ${brl(devido(boleto))} · vence em ${dataCurta(boleto.vencimento)}</div>

    <div class="campo">
      <label for="motivo">Motivo</label>
      <select id="motivo">${MOTIVOS.map((m) => `<option>${escapar(m)}</option>`).join('')}</select>
    </div>
    <div class="campo">
      <label for="detalhe">Conte o que aconteceu</label>
      <textarea id="detalhe" placeholder="Quanto mais detalhe, mais rápido a equipe resolve"></textarea>
    </div>
    <div class="acoes dupla">
      <button class="botao" id="enviar-contestacao">Abrir contestação</button>
      <button class="botao secundario" id="voltar-boleto">Voltar</button>
    </div>
    <p class="rodape-nota">A cobrança fica registrada como contestada enquanto a equipe analisa.
    Se você tem comprovante de pagamento, anexe também — resolve mais rápido.</p>
  `, (el) => {
    el.querySelector('#voltar-boleto').addEventListener('click', () => abrirBoleto(id));
    el.querySelector('#enviar-contestacao').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Enviando…';
      try {
        const r = await chamar('/solicitacoes', {
          method: 'POST',
          body: JSON.stringify({
            tipo: 'contestacao',
            billId: boleto.id,
            motivo: el.querySelector('#motivo').value,
            mensagem: `${nomeCobranca(boleto)} · ${el.querySelector('#motivo').value}. ${el.querySelector('#detalhe').value}`.trim(),
          }),
        });
        estado.financeiro = await chamar('/financeiro').catch(() => estado.financeiro);
        if (estado.aba === 'financeiro') abaFinanceiro();
        folhaPedidoEnviado({
          titulo: 'Contestação <em>registrada</em>',
          sub: `${escapar(nomeCobranca(boleto))} · ${brl(aPagar(boleto))}`,
          protocolo: r.protocolo,
          nota: 'A cobrança fica marcada como contestada até a equipe analisar.',
        });
      } catch (err) {
        if (err.message === 'contestacao_ja_aberta') { avisar('Você já tem uma contestação aberta para esta cobrança'); return abrirBoleto(id); }
        e.target.disabled = false; e.target.textContent = 'Abrir contestação';
        avisar('Não foi possível abrir a contestação agora');
      }
    });
  });
}

// ---------- negociação de débitos --------------------------------------------
// Decisão da equipe (22/09/2026): com mais de duas parcelas vencidas, a
// negociação é feita pela equipe. Por enquanto o formando abre o pedido e diz
// como prefere ser contatado; a autonomia para negociar sozinho vem depois.
// Até duas vencidas, ele resolve pela 2ª via ou pelo boleto único.

async function formularioNegociacao() {
  const vencidas = estado.financeiro.boletos
    .filter((b) => !b.unico && b.status === 'em_atraso')
    .sort((a, b) => a.parcela - b.parcela);
  if (!vencidas.length) return avisar('Você não tem parcelas vencidas');

  // pedido já aberto não vira pedido repetido
  abrirFolha('<div class="vazio">Carregando…</div>');
  const pedidos = await chamar('/solicitacoes').catch(() => ({ solicitacoes: [] }));
  const aberto = pedidos.solicitacoes.find((s) => s.tipo === 'renegociacao' && PEDIDO_ABERTO(s));
  if (aberto) {
    return abrirFolha(`
      <h2>Negociação <em>em andamento</em></h2>
      <div class="sub">Seu pedido já está com a equipe.</div>
      <div class="dado"><span>Protocolo</span><b>${escapar(aberto.protocolo)}</b></div>
      <div class="dado"><span>Pedido em</span><b>${dataCurta(aberto.criadoEm.slice(0, 10))}</b></div>
      <div class="acoes dupla">
        <button class="botao secundario" id="ver-pedidos">Ver meus pedidos</button>
        <button class="botao fantasma" data-fechar-folha>Fechar</button>
      </div>
    `, (el) => el.querySelector('#ver-pedidos').addEventListener('click', telaMeusPedidos));
  }

  const total = Math.round(vencidas.reduce((a, b) => a + devido(b), 0) * 100) / 100;
  const taxa = estado.config?.contrato?.taxaReprogramacao ?? 75;

  abrirFolha(`
    <h2>Negociar <em>com a equipe</em></h2>
    <div class="sub">Com ${vencidas.length} parcelas vencidas, quem combina a forma de pagamento é a equipe.
    Deixe o pedido e alguém fala com você.</div>

    <div class="secao-titulo">Parcelas vencidas</div>
    ${vencidas.map((b) => `
      <div class="dado">
        <span>${escapar(nomeCobranca(b))} <small>(venceu em ${dataCurta(b.vencimento)})</small></span>
        <b>${brl(devido(b))}</b>
      </div>`).join('')}
    <div class="dado"><span>Total hoje, com os encargos de atraso</span><b class="destaque-valor">${brl(total)}</b></div>

    <div class="secao-titulo">Como falar com a equipe</div>
    <div class="campo">
      <label for="obs-negociacao">Quer contar algo? <small>(opcional)</small></label>
      <textarea id="obs-negociacao" placeholder="Quero negociar meus débitos, quais as opções de pagamento?"></textarea>
    </div>
    <p class="rodape-nota">O pedido vai para o Financeiro com número de protocolo. A resposta chega em <b>Meus pedidos</b> e por e-mail.</p>

    ${taxa ? `<p class="rodape-nota">Se a forma de pagamento for reprogramada, o termo prevê uma taxa fixa de
    ${brl(taxa)} ${clausula("17.3")}.</p>` : ''}
    <div class="acoes dupla">
      <button class="botao" id="enviar-negociacao">Pedir contato da equipe</button>
      <button class="botao fantasma" data-fechar-folha>Cancelar</button>
    </div>
  `, (el) => {
    el.querySelector('#enviar-negociacao').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Enviando…';
      const obs = el.querySelector('#obs-negociacao').value.trim();
      try {
        const s = await chamar('/solicitacoes', {
          method: 'POST',
          body: JSON.stringify({
            tipo: 'renegociacao',
            quantidade: vencidas.length,
            mensagem: `${vencidas.length} parcelas vencidas (${vencidas.map((b) => b.parcela).join(', ')}) · ${brl(total)} hoje.${obs ? ` ${obs}` : ''}`,
          }),
        });
        folhaPedidoEnviado({
          titulo: 'Pedido <em>registrado</em>',
          sub: `${vencidas.length} parcelas vencidas · ${brl(total)} hoje`,
          protocolo: s.protocolo,
          nota: 'Enquanto isso, a 2ª via de cada parcela continua disponível, se você quiser pagar alguma antes.',
        });
      } catch {
        e.target.disabled = false; e.target.textContent = 'Pedir contato da equipe';
        avisar('Não foi possível enviar agora');
      }
    });
  });
}

// ---------- comprovante de pagamento -----------------------------------------
// Anexar não dá baixa na parcela: ela continua como está até a equipe conferir.
const TIPOS_COMPROVANTE = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const LIMITE_COMPROVANTE = 8 * 1024 * 1024;

// `origem` diz para onde voltar: o detalhe da parcela (padrão) ou a área de
// comprovantes.
function formularioComprovante(id, boleto, erro, origem) {
  const voltar = () => (origem === 'comprovantes' ? telaComprovantes() : abrirBoleto(id));
  abrirFolha(`
    <h2>Enviar <em>comprovante</em></h2>
    <div class="sub">${escapar(nomeCobranca(boleto))} · ${brl(devido(boleto))} · vence em ${dataCurta(boleto.vencimento)}</div>

    <div class="campo">
      <label for="arquivo">Comprovante</label>
      <input id="arquivo" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" />
      <div class="dica">Foto ou PDF do comprovante, até 8 MB.</div>
    </div>
    <div id="previa"></div>
    <div class="campo">
      <label for="obs">Observação</label>
      <textarea id="obs" placeholder="Opcional — por exemplo: paguei no caixa eletrônico no dia 15"></textarea>
    </div>
    ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
    <div class="acoes dupla">
      <button class="botao" id="enviar" disabled>Enviar</button>
      <button class="botao secundario" id="voltar-boleto">Voltar</button>
    </div>
    <p class="rodape-nota">A parcela continua em aberto até a equipe conferir o pagamento. Assim que
    a baixa sair, ela muda de situação sozinha.</p>
  `, (el) => {
    const campo = el.querySelector('#arquivo');
    const botao = el.querySelector('#enviar');
    const previa = el.querySelector('#previa');
    let escolhido = null;

    campo.addEventListener('change', () => {
      const f = campo.files?.[0];
      previa.innerHTML = '';
      escolhido = null;
      botao.disabled = true;
      if (!f) return;
      if (!TIPOS_COMPROVANTE.includes(f.type)) return avisar('Aceita foto (JPG, PNG, WebP) ou PDF');
      if (f.size > LIMITE_COMPROVANTE) return avisar('Arquivo maior que 8 MB');

      escolhido = f;
      botao.disabled = false;
      if (f.type.startsWith('image/')) {
        const url = URL.createObjectURL(f);
        previa.innerHTML = `<img class="previa-comprovante" src="${url}" alt="Prévia do comprovante" />`;
        previa.querySelector('img').addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
      } else {
        previa.innerHTML = `<div class="previa-pdf">${ICONES.anexo}<span>${escapar(f.name)}</span></div>`;
      }
    });

    el.querySelector('#voltar-boleto').addEventListener('click', voltar);

    botao.addEventListener('click', async () => {
      if (!escolhido) return;
      botao.disabled = true; botao.textContent = 'Enviando…';
      try {
        const conteudo = await new Promise((resolve, reject) => {
          const leitor = new FileReader();
          leitor.onload = () => resolve(leitor.result);
          leitor.onerror = () => reject(leitor.error);
          leitor.readAsDataURL(escolhido);
        });
        await chamar(`/financeiro/${id}/comprovante`, {
          method: 'POST',
          body: JSON.stringify({
            arquivo: escolhido.name,
            tipo: escolhido.type,
            tamanho: escolhido.size,
            observacao: el.querySelector('#obs').value.trim(),
            conteudo,
          }),
        });
        avisar('Comprovante enviado. A equipe confere e dá a baixa.');
        // a lista atrás da folha ganha o selo "Comprovante enviado"
        estado.financeiro = await chamar('/financeiro').catch(() => estado.financeiro);
        if (estado.aba === 'financeiro') abaFinanceiro();
        voltar();
      } catch (err) {
        const mensagens = {
          tipo_nao_aceito: 'Aceita foto (JPG, PNG, WebP) ou PDF.',
          arquivo_grande: 'Arquivo maior que 8 MB.',
        };
        formularioComprovante(id, boleto, mensagens[err.message] || 'Não foi possível enviar agora.', origem);
      }
    });
  });
}

// ---------- endereço ---------------------------------------------------------
// O banco não mostra boleto de quem não tem endereço no cadastro. Quem assinou
// antes de o formulário de adesão pedir rua, número e CEP separados ficou só
// com o texto que digitou ("Casa", "Av Rocha Pombo", um e-mail no lugar do
// endereço) — e ninguém no escritório consegue adivinhar o que falta.
//
// Em vez de a equipe ligar para cada um, quem precisa emitir boleto informa
// aqui. O CEP preenche rua, bairro, cidade e estado: sobra o número, que é a
// única coisa que só a pessoa sabe.
const mascaraCep = (v) => {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

/** O código que o servidor manda quando o endereço é o que está travando. */
function codigoDoErro(err) {
  return err?.codigo || err?.corpo?.codigo || null;
}

/**
 * `depois` é para onde voltar quando o endereço ficar pronto — quem caiu aqui
 * no meio de uma 2ª via quer terminar a 2ª via, não ficar numa tela de cadastro.
 */
async function telaEndereco({ aviso, depois, erro, valores } = {}) {
  let e = valores;
  if (!e) {
    abrirFolha('<div class="vazio">Carregando…</div>');
    try {
      const p = await chamar('/perfil');
      e = p.endereco || {};
    } catch {
      return abrirFolha('<div class="vazio">Não foi possível abrir seu endereço agora.</div>');
    }
  }

  abrirFolha(`
    <h2>Seu <em>endereço</em></h2>
    <div class="sub">O banco pede o endereço do pagador para emitir o boleto. Ele não aparece
    no documento para mais ninguém.</div>

    ${aviso ? `<div class="faixa alerta" style="margin-bottom:16px"><div>${escapar(aviso)}</div></div>` : ''}

    <form id="form-endereco" novalidate>
      <div class="campo">
        <label for="cep">CEP</label>
        <input id="cep" inputmode="numeric" autocomplete="postal-code" placeholder="00000-000"
               value="${escapar(e.cep || '')}" />
        <div class="dica" id="dica-cep">Digite o CEP que a gente preenche o resto.</div>
      </div>
      <div class="campo">
        <label for="rua">Rua</label>
        <input id="rua" autocomplete="address-line1" value="${escapar(e.rua || '')}" />
      </div>
      <div class="campo">
        <label for="numero">Número</label>
        <input id="numero" autocomplete="address-line2" value="${escapar(e.numero || '')}" />
        <div class="dica">Se o seu endereço não tem número, escreva <b>s/n</b>.</div>
      </div>
      <div class="campo">
        <label for="complemento">Complemento <small>(opcional)</small></label>
        <input id="complemento" placeholder="Apto, bloco, fundos" value="${escapar(e.complemento || '')}" />
      </div>
      <div class="campo">
        <label for="bairro">Bairro</label>
        <input id="bairro" value="${escapar(e.bairro || '')}" />
      </div>
      <div class="campo">
        <label for="cidade">Cidade</label>
        <input id="cidade" autocomplete="address-level2" value="${escapar(e.cidade || '')}" />
      </div>
      <div class="campo">
        <label for="uf">Estado</label>
        <input id="uf" maxlength="2" autocomplete="address-level1" placeholder="SC"
               value="${escapar(e.uf || '')}" style="text-transform:uppercase" />
      </div>
      ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
      <div class="acoes dupla">
        <button class="botao" type="submit">Salvar endereço</button>
        <button class="botao secundario" type="button" data-fechar-folha>Agora não</button>
      </div>
    </form>
  `, (el) => {
    const campo = (id) => el.querySelector(`#${id}`);
    const cep = campo('cep');
    const dica = el.querySelector('#dica-cep');

    cep.addEventListener('input', async () => {
      cep.value = mascaraCep(cep.value);
      const digitos = cep.value.replace(/\D/g, '');
      if (digitos.length !== 8) return;
      dica.textContent = 'Procurando…';
      try {
        // Consulta pública dos Correios (ViaCEP). Se estiver fora do ar, a
        // pessoa digita tudo à mão — por isso nada aqui bloqueia o formulário.
        const r = await fetch(`https://viacep.com.br/ws/${digitos}/json/`);
        const d = await r.json();
        if (d.erro) { dica.textContent = 'CEP não encontrado. Pode preencher à mão.'; return; }
        if (d.logradouro) campo('rua').value = d.logradouro;
        if (d.bairro) campo('bairro').value = d.bairro;
        if (d.localidade) campo('cidade').value = d.localidade;
        if (d.uf) campo('uf').value = d.uf;
        dica.textContent = 'Confira e diga o número.';
        campo('numero').focus();
      } catch {
        dica.textContent = 'Não conseguimos buscar agora. Pode preencher à mão.';
      }
    });

    el.querySelector('#form-endereco').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const botao = el.querySelector('button[type=submit]');
      const digitados = {
        cep: campo('cep').value,
        rua: campo('rua').value.trim(),
        numero: campo('numero').value.trim(),
        complemento: campo('complemento').value.trim(),
        bairro: campo('bairro').value.trim(),
        cidade: campo('cidade').value.trim(),
        uf: campo('uf').value.trim().toUpperCase(),
      };
      botao.disabled = true; botao.textContent = 'Salvando…';
      try {
        await chamar('/perfil/endereco', { method: 'PATCH', body: JSON.stringify(digitados) });
        avisar('Endereço salvo');
        // Volta para o que a pessoa estava tentando fazer. Sem isto ela
        // precisaria achar de novo a parcela e recomeçar.
        if (depois) return depois();
        telaMeusDados();
      } catch (err) {
        botao.disabled = false; botao.textContent = 'Salvar endereço';
        // Mantém o que ela digitou: refazer o formulário inteiro por causa de
        // um campo é o tipo de coisa que faz desistir.
        telaEndereco({
          aviso,
          depois,
          valores: digitados,
          erro: err.detalhe || err?.corpo?.message || 'Não foi possível salvar agora. Tente de novo.',
        });
      }
    });
  });
}

// ---------- meus dados -------------------------------------------------------
// O formando confere o contato e pede correção. O valor só muda de verdade
// depois que a equipe confere — é por aqui que a gente conserta boleto que não
// chega porque o telefone ou o e-mail estão errados.
const mascaraTelefone = (v) => {
  const d = v.replace(/\D/g, '').replace(/^55/, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

async function telaMeusDados(erro) {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let p;
  try { p = await chamar('/perfil'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir seus dados agora.</div>'); }

  const pendente = p.pendente;
  abrirFolha(`
    <h2>Meus <em>dados</em></h2>
    <div class="sub">Confira como a gente fala com você. O boleto e os avisos da turma vão para estes contatos.</div>

    <div class="dado"><span>Nome</span><b>${escapar(semMarca(p.nome))}</b></div>
    <div class="dado"><span>CPF</span><b>${escapar(p.cpf)}</b></div>
    <div class="dado"><span>Turma</span><b>${escapar(p.turma)}</b></div>

    ${pendente ? `
      <div class="faixa info" style="margin-top:16px">
        <div>
          <b>Pedido de correção em análise.</b>
          ${pendente.email ? `<br>Novo e-mail: ${escapar(pendente.email)}` : ''}
          ${pendente.telefone ? `<br>Novo telefone: ${escapar(mascaraTelefone(pendente.telefone))}` : ''}
          <br>Enviado em ${dataCurta(pendente.pedidoEm.slice(0, 10))} — até a equipe confirmar, valem os contatos atuais.
        </div>
      </div>` : ''}

    <div class="secao-titulo">Endereço</div>
    ${p.endereco?.completo
      ? `<div class="dado"><span>Onde você mora</span><b>${escapar([
          [p.endereco.rua, p.endereco.numero].filter(Boolean).join(', '),
          p.endereco.complemento,
          p.endereco.bairro,
          [p.endereco.cidade, p.endereco.uf].filter(Boolean).join('/'),
          p.endereco.cep,
        ].filter(Boolean).join(' · '))}</b></div>
         <p class="rodape-nota" style="margin:8px 0 12px">Mudou de casa?
         <button class="link-inline" id="editar-endereco">Atualizar endereço</button>.</p>`
      : `<div class="faixa alerta" style="margin-bottom:12px">
           <div><b>Falta o seu endereço.</b> O banco pede o endereço do pagador para emitir
           boleto, então sem ele a 2ª via não sai.
           <button class="link-inline" id="editar-endereco">Informar agora</button>.</div>
         </div>`}

    ${temRecurso('lembrete') ? `
    <div class="secao-titulo">Lembrete de vencimento</div>
    <p class="rodape-nota" style="margin:0 0 12px">
      ${p.lembreteDias
        // recebe: ou porque escolheu, ou porque vale o padrão da casa
        ? `Hoje você recebe o aviso <b>${p.lembreteDias} dia${p.lembreteDias > 1 ? 's' : ''} antes</b> de cada vencimento, por e-mail.${p.lembreteEscolhido ? '' : ' É o padrão — dá para mudar aqui.'}`
        // A tela não oferece desligar: o aviso de vencimento faz parte do
        // acompanhamento da parcela. Quem pedir à equipe fica com 0 no
        // cadastro, e é este o caso que cai aqui — pode religar escolhendo.
        : 'O aviso de vencimento está desligado no seu cadastro. Para voltar a recebê-lo, escolha quando.'}
    </p>
    <div class="filtros" id="lembretes">
      ${[1, 3, 5, 7].map((d) => `<button data-lembrete="${d}" class="${p.lembreteDias === d ? 'ativo' : ''}">${d} dia${d > 1 ? 's' : ''} antes</button>`).join('')}
    </div>
    <div class="acoes" style="margin:12px 0 4px">
      <button class="botao secundario" id="salvar-lembrete" disabled>Salvar</button>
    </div>` : ''}

    <div class="secao-titulo">Contato</div>
    <form id="form-contato" novalidate>
      <div class="campo">
        <label for="email">E-mail</label>
        <input id="email" type="email" inputmode="email" autocomplete="email" value="${escapar(p.email || '')}" />
      </div>
      <div class="campo">
        <label for="telefone">Celular com WhatsApp</label>
        <input id="telefone" inputmode="tel" autocomplete="tel" value="${escapar(mascaraTelefone(p.telefone || ''))}" />
        <div class="dica">É para onde vai o código de acesso; o aviso de vencimento vai por e-mail.</div>
      </div>
      ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
      <div class="acoes dupla">
        <button class="botao" type="submit">Pedir correção</button>
        <button class="botao secundario" type="button" data-fechar-folha>Fechar</button>
      </div>
    </form>
    <p class="rodape-nota">A mudança de contato é conferida pela equipe antes de valer — assim
    ninguém troca o contato de outra pessoa por engano.</p>
  `, (el) => {
    // ESCOLHER E SALVAR SÃO DOIS PASSOS. O clique só marca; nada vai para o
    // servidor antes do Salvar — assim um toque errado na lista não muda, em
    // silêncio, quando a pessoa é avisada do vencimento.
    const salvarLembrete = el.querySelector('#salvar-lembrete');
    if (salvarLembrete) {
      // O que está valendo hoje; se ele voltar para cá, não há o que salvar.
      const atual = p.lembreteDias || 0;
      let escolhido = atual;

      const marcar = () => {
        el.querySelectorAll('[data-lembrete]').forEach((b) =>
          b.classList.toggle('ativo', Number(b.dataset.lembrete) === escolhido));
        salvarLembrete.disabled = escolhido === atual;
      };

      el.querySelectorAll('[data-lembrete]').forEach((b) => b.addEventListener('click', () => {
        escolhido = Number(b.dataset.lembrete);
        marcar();
      }));

      salvarLembrete.addEventListener('click', async () => {
        if (escolhido === atual) return;
        salvarLembrete.disabled = true;
        try {
          await chamar('/perfil/lembrete', { method: 'POST', body: JSON.stringify({ dias: escolhido }) });
          avisar(`Combinado: aviso ${escolhido} dia${escolhido > 1 ? 's' : ''} antes`);
          telaMeusDados();
        } catch {
          // Devolve o botão: a escolha dele continua na tela, e dá para tentar de novo.
          salvarLembrete.disabled = false;
          avisar('Não foi possível salvar agora');
        }
      });
    }
    el.querySelector('#editar-endereco')?.addEventListener('click', () => telaEndereco());
    const tel = el.querySelector('#telefone');
    tel.addEventListener('input', () => { tel.value = mascaraTelefone(tel.value); });

    el.querySelector('#form-contato').addEventListener('submit', async (e) => {
      e.preventDefault();
      const botao = el.querySelector('button[type=submit]');
      botao.disabled = true; botao.textContent = 'Enviando…';
      try {
        await chamar('/perfil/contato', {
          method: 'POST',
          body: JSON.stringify({
            email: el.querySelector('#email').value.trim(),
            telefone: `55${tel.value.replace(/\D/g, '')}`,
          }),
        });
        avisar('Pedido enviado. A equipe confirma e avisa você.');
        telaMeusDados();
      } catch (err) {
        const mensagens = {
          email_invalido: 'Esse e-mail não parece válido.',
          telefone_invalido: 'Digite o celular com DDD.',
          nada_mudou: 'Os dados estão iguais aos que já temos.',
        };
        telaMeusDados(mensagens[err.message] || 'Não foi possível enviar agora.');
      }
    });
  });
}

// ---------- aba: cronograma --------------------------------------------------
const TIPO_ETAPA = {
  evento: 'Evento', reuniao: 'Reunião', prazo: 'Prazo', marco: 'Marco', baile: 'O grande dia',
};

// Cada etapa ganha um símbolo, no mesmo traço fino do símbolo do curso. A busca é
// pelo nome da etapa; sem correspondência, vale o desenho do tipo (reunião,
// prazo, evento…).
const SIMBOLOS_ETAPA = [
  // assinatura do termo: caneta sobre o papel
  { re: /assinatura|termo|contrato/i, svg: '<path d="M6 3.5h7l4 4v13H6Z"/><path d="M13 3.8V7.5h3.7"/><path d="m9 16.5 5.4-5.4 1.6 1.6-5.4 5.4-2 .4Z"/>' },
  // reunião de comissão: pessoas à mesa
  { re: /reuni[aã]o|comiss[aã]o|alinhamento/i, svg: '<circle cx="9" cy="8.5" r="2.4"/><circle cx="16" cy="9.5" r="2"/><path d="M4.5 17c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2"/><path d="M15 12.9c2.2.1 3.8 1.7 3.8 4.1"/><path d="M3 20.5h18"/>' },
  // cardápio e degustação: talheres
  { re: /card[aá]pio|degusta|jantar|buffet/i, svg: '<path d="M7 3.5v7a2 2 0 0 0 4 0v-7M9 10.5v10"/><path d="M16.5 3.5c-1.5 1.6-2 3.2-2 5.2 0 1.6.8 2.6 2 2.8v9"/>' },
  // decoração: flor
  { re: /decora|cen[aá]rio|flores/i, svg: '<path d="M12 12.5c-3.2 0-4.8-2.7-4.8-6 1.8.7 2.9 1.8 3.3 2.9.3-1.8 1-3.2 1.5-4 .5.8 1.2 2.2 1.5 4 .4-1.1 1.5-2.2 3.3-2.9 0 3.3-1.6 6-4.8 6Z"/><path d="M12 12.5V21"/>' },
  // family day: família
  { re: /family|fam[ií]lia/i, svg: '<circle cx="8" cy="7.5" r="2.2"/><circle cx="16" cy="7.5" r="2.2"/><path d="M4 16.5c0-2.4 1.8-4 4-4s4 1.6 4 4M12 16.5c0-2.4 1.8-4 4-4s4 1.6 4 4"/><path d="M12 19.5c-1.6 0-2.4-1-2.4-2.2M12 19.5c1.6 0 2.4-1 2.4-2.2"/>' },
  // prazo de convites: envelope
  { re: /convite|nomes/i, svg: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>' },
  // traje: gravata-borboleta
  { re: /traje|vestido|terno/i, svg: '<path d="M10.5 9.5 4 6.5v11l6.5-3Z"/><path d="M13.5 9.5 20 6.5v11l-6.5-3Z"/><rect x="10.3" y="9.3" width="3.4" height="5.4" rx="1"/>' },
  // ensaio fotográfico: câmera
  { re: /ensaio|foto|book/i, svg: '<rect x="3" y="7" width="18" height="12.5" rx="2.5"/><path d="M8.5 7 10 4.5h4L15.5 7"/><circle cx="12" cy="13.2" r="3.3"/>' },
  // parcela: nota
  { re: /parcela|pagamento|financeiro/i, svg: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>' },
  // culto: vela acesa
  { re: /culto|ecum[eê]nico|missa/i, svg: '<path d="M12 2.8c1.6 1.6 2.4 2.8 2.4 4a2.4 2.4 0 0 1-4.8 0c0-1.2.8-2.4 2.4-4Z"/><path d="M8.5 10.5h7v10h-7Z"/><path d="M12 10.5v10"/>' },
  // colação de grau: capelo
  { re: /cola[cç][aã]o|grau|diploma/i, svg: '<path d="M12 3.5 22 8l-10 4.5L2 8l10-4.5Z"/><path d="M6.5 10.2V15c0 1.5 2.5 2.7 5.5 2.7s5.5-1.2 5.5-2.7v-4.8"/><path d="M22 8v5.5"/>' },
  // baile: taças de brinde
  { re: /baile|gala|festa|brinde/i, svg: '<path d="M5 3.5h5l-1 6a1.6 1.6 0 0 1-3 0Z"/><path d="M7.5 9.5V20M5.5 20.5h4"/><path d="M14 3.5h5l-1 6a1.6 1.6 0 0 1-3 0Z"/><path d="M16.5 9.5V20M14.5 20.5h4"/>' },
];

const SIMBOLO_POR_TIPO = {
  reuniao: '<circle cx="9" cy="8.5" r="2.4"/><circle cx="16" cy="9.5" r="2"/><path d="M4.5 17c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2"/><path d="M15 12.9c2.2.1 3.8 1.7 3.8 4.1"/>',
  prazo: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.3l3.4 2"/>',
  evento: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  marco: '<path d="M6 3.5v17"/><path d="M6 4.5h11l-2 3.5 2 3.5H6Z"/>',
  baile: '<path d="M5 3.5h5l-1 6a1.6 1.6 0 0 1-3 0Z"/><path d="M7.5 9.5V20M5.5 20.5h4"/><path d="M14 3.5h5l-1 6a1.6 1.6 0 0 1-3 0Z"/><path d="M16.5 9.5V20M14.5 20.5h4"/>',
};

const simboloDaEtapa = (e) =>
  (SIMBOLOS_ETAPA.find((s) => s.re.test(e.etapa || '')) || {}).svg
  || SIMBOLO_POR_TIPO[e.tipo]
  || SIMBOLO_POR_TIPO.marco;

function abaCronograma() {
  const t = estado.turma;

  // A TELA INTEIRA VIRA O AVISO enquanto o cadastro não fecha. Esconder só as
  // datas deixaria uma lista de etapas sem quando — que é a mesma pergunta sem
  // resposta, só que mais comprida.
  if (DATAS_EM_BREVE) {
    return moldura(`
      <div class="cartao">
        <div class="kicker traco">Da adesão ao baile</div>
        <h2 class="serif" style="margin:8px 0 4px;font-size:30px">${EM_BREVE}</h2>
        <p style="margin:0;color:var(--texto-suave);font-size:13.5px">
          A equipe está fechando com a comissão da turma as datas de cada etapa — boas-vindas,
          festa de 50%, family day e o baile. Assim que cada uma for confirmada, ela aparece aqui
          e você recebe o aviso.
        </p>
      </div>
      <p class="rodape-nota">Enquanto isso, tem dúvida sobre uma data? <button class="link-inline" id="duvida-data">Abra um pedido para a equipe</button>.</p>
      ${notaRodape()}
    `, 'as datas vêm da comissão');
  }

  const etapas = [...t.cronograma].sort((a, b) => a.data.localeCompare(b.data));
  const proxima = etapas.find((e) => e.data >= hoje());
  const feitas = etapas.filter((e) => e.data < hoje()).length;

  // Agrupa por ano, para a lista longa não virar um paredão.
  const anos = [...new Set(etapas.map((e) => e.data.slice(0, 4)))];

  const quando = (iso) => {
    const d = diasAte(iso);
    if (d < 0) return `há ${Math.abs(d)} dia${Math.abs(d) === 1 ? '' : 's'}`;
    if (d === 0) return 'hoje';
    if (d === 1) return 'amanhã';
    if (d < 60) return `em ${d} dias`;
    const meses = Math.round(d / 30);
    return `em ${meses} meses`;
  };

  // Turma nova não tem data nenhuma marcada ainda. Dizer "0 etapas até a
  // formatura" soa como erro do sistema; dizer que as datas vêm depois é o que
  // está acontecendo de verdade.
  if (!etapas.length) {
    return moldura(`
      <div class="cartao">
        <div class="kicker traco">Da adesão ao baile</div>
        <h2 class="serif" style="margin:8px 0 4px;font-size:30px">As datas ainda estão sendo <em>fechadas</em></h2>
        <p style="margin:0;color:var(--texto-suave);font-size:13.5px">
          A equipe confirma cada etapa junto com a comissão da turma. Assim que uma data fecha, ela
          aparece aqui — e você recebe o aviso.
        </p>
        <div class="contagem" style="margin-top:16px">
          <div><b>${diasAte(t.dataEvento)}</b><span>dias para o baile</span></div>
        </div>
      </div>
      ${notaRodape()}
    `, 'as datas vêm da comissão');
  }

  moldura(`
    <div class="cartao">
      <div class="kicker traco">Da adesão ao baile</div>
      <h2 class="serif" style="margin:8px 0 4px;font-size:30px">${etapas.length} etapas até a <em>formatura</em></h2>
      <p style="margin:0;color:var(--texto-suave);font-size:13.5px">
        ${feitas} já ${feitas === 1 ? 'aconteceu' : 'aconteceram'} · ${etapas.length - feitas} pela frente
        ${proxima ? ` · a próxima é <b>${escapar(proxima.etapa)}</b>, ${quando(proxima.data)}` : ''}
      </p>
      <div class="contagem">
        <div><b>${diasAte(t.dataEvento)}</b><span>dias para o baile</span></div>
        <div><b>${feitas}/${etapas.length}</b><span>etapas cumpridas</span></div>
        <div><b>${anos.length}</b><span>anos de jornada</span></div>
      </div>
    </div>

    ${anos.map((ano) => `
      <div class="crono-ano"><span>${ano}</span><i></i></div>
      <div class="crono-lista">
      ${etapas.filter((e) => e.data.startsWith(ano)).map((e) => {
        const passou = e.data < hoje();
        const eh = e === proxima;
        const d = new Date(`${e.data}T12:00:00`);
        return `
          <div class="crono-item ${passou ? 'passado' : ''} ${eh ? 'proximo' : ''}">
            <div class="crono-data">
              <b>${String(d.getDate()).padStart(2, '0')}</b>
              <span>${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</span>
              <span class="crono-simbolo" aria-hidden="true">
                <svg viewBox="0 0 24 24">${simboloDaEtapa(e)}</svg>
              </span>
            </div>
            <div class="crono-corpo">
              <h3>${escapar(e.etapa)}</h3>
              <p>${escapar(e.local || '')}${e.observacao ? `${e.local ? ' — ' : ''}${escapar(e.observacao)}` : ''}</p>
              <div class="crono-tags">
                <span class="crono-tag t-${e.tipo || 'marco'}">${TIPO_ETAPA[e.tipo] || 'Etapa'}</span>
                <span class="crono-quando">${passou ? 'já aconteceu' : quando(e.data)}${e.hora ? ` · ${escapar(e.hora)}` : ''}</span>
                ${eh ? '<span class="crono-tag t-baile">Próxima</span>' : ''}
              </div>
              ${passou ? '' : acoesDaEtapa(e)}
            </div>
          </div>`;
      }).join('')}
      </div>
    `).join('')}

    <p class="rodape-nota">As datas são confirmadas pela equipe e pela comissão da turma. Quando algo mudar, o aviso aparece aqui e em Minha turma.</p>
    ${notaRodape()}
  `, `${feitas} de ${etapas.length} etapas cumpridas`);

  ligarEtapas(etapas);
}

// Cada etapa que ainda vai acontecer leva o que a pessoa precisa fazer com ela:
// salvar no calendário, achar o endereço e dizer se vai.
function acoesDaEtapa(e) {
  const mapa = e.endereco ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.endereco)}` : null;
  return `
    <div class="crono-acoes">
      <button data-ics="${escapar(e.chave || e.data)}">${ICONES.calendario}<span>Salvar no calendário</span></button>
      ${mapa ? `<a href="${mapa}" target="_blank" rel="noopener">${ICONES.mapa}<span>Como chegar</span></a>` : ''}
      ${e.confirmar ? `
        <button data-presenca="sim" data-etapa="${escapar(e.chave)}" class="${e.presenca === 'sim' ? 'ativo' : ''}">${ICONES.check}<span>${e.presenca === 'sim' ? 'Você confirmou' : 'Vou'}</span></button>
        <button data-presenca="nao" data-etapa="${escapar(e.chave)}" class="${e.presenca === 'nao' ? 'ativo' : ''}"><span>${e.presenca === 'nao' ? 'Você não vai' : 'Não vou'}</span></button>` : ''}
    </div>`;
}

// Arquivo .ics: o calendário do celular e o Google Agenda abrem direto.
function baixarIcs(etapa, turma) {
  const limpo = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/([,;\\])/g, '\\$1');
  const semTraco = etapa.data.replace(/-/g, '');
  const diaSeguinte = new Date(`${etapa.data}T12:00:00`);
  diaSeguinte.setDate(diaSeguinte.getDate() + 1);
  const fim = diaSeguinte.toISOString().slice(0, 10).replace(/-/g, '');
  const carimbo = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;

  const quandoInicio = etapa.hora
    ? `DTSTART:${semTraco}T${etapa.hora.replace(':', '')}00`
    : `DTSTART;VALUE=DATE:${semTraco}`;
  const quandoFim = etapa.hora
    ? `DTEND:${semTraco}T${String(Number(etapa.hora.slice(0, 2)) + 3).padStart(2, '0')}${etapa.hora.slice(3, 5)}00`
    : `DTEND;VALUE=DATE:${fim}`;

  const linhas = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Indaia Eventos//Area do Formando//PT-BR',
    'BEGIN:VEVENT',
    `UID:${semTraco}-${Math.random().toString(36).slice(2)}@areadoformando`,
    `DTSTAMP:${carimbo}`, quandoInicio, quandoFim,
    `SUMMARY:${limpo(etapa.etapa)} · ${limpo(turma)}`,
    etapa.endereco ? `LOCATION:${limpo(etapa.endereco)}` : (etapa.local ? `LOCATION:${limpo(etapa.local)}` : ''),
    `DESCRIPTION:${limpo(etapa.observacao || 'Etapa da sua formatura')}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean);

  const blob = new Blob([linhas.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${etapa.etapa.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').toLowerCase()}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
  avisar('Evento salvo — abra o arquivo para adicionar ao calendário');
}

function ligarEtapas(etapas) {
  const achar = (chave) => etapas.find((e) => (e.chave || e.data) === chave);
  app.querySelectorAll('[data-ics]').forEach((b) => b.addEventListener('click', () => {
    const e = achar(b.dataset.ics);
    if (e) baixarIcs(e, estado.turma?.rotulo || '');
  }));
  app.querySelectorAll('[data-presenca]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await chamar('/turma/presenca', {
        method: 'POST',
        body: JSON.stringify({ chave: b.dataset.etapa, resposta: b.dataset.presenca }),
      });
      estado.turma = await chamar('/turma');
      abaCronograma();
      avisar(b.dataset.presenca === 'sim' ? 'Presença confirmada' : 'Anotado: você não vai');
    } catch { b.disabled = false; avisar('Não foi possível registrar agora'); }
  }));
}

/** Uma linha de "Meus documentos" — com a seta só quando há o que abrir. */
function itemDocumento({ chave, titulo, quando, disponivel }) {
  return `
    <button class="item${disponivel ? '' : ' indisponivel'}" data-doc="${chave}" data-disponivel="${disponivel ? '1' : '0'}">
      <div class="quando">
        <strong>${escapar(titulo)}</strong>
        <span>${escapar(quando || '')}</span>
      </div>
      ${disponivel ? '<div class="seta">›</div>' : '<div class="seta" aria-hidden="true">–</div>'}
    </button>`;
}

// ---------- aba: contrato e convites ----------------------------------------
/**
 * A LINHA EMBAIXO DO "TERMO DE ADESÃO" (09/11/2026).
 *
 * Dois defeitos moravam aqui. O primeiro: `assinado_em` é instante completo
 * (`2026-10-06T19:14:03.085Z`) e passava pelo `dataCurta`, que espera só o dia
 * — a tela escrevia "Assinado em Invalid Date" para todo mundo que assinou
 * pelo DocuSeal. O segundo: "assinatura digital" era dito de qualquer termo
 * disponível, e agora o portal também abre a via assinada NO PAPEL que a
 * equipe anexou no CRM. Essas vieram da planilha e muitas não têm data de
 * assinatura nenhuma, onde "Assinado em —" seria a frase.
 */
function assinaturaDoTermo(t) {
  const comoFoi = t.origem === 'anexado' ? 'via assinada, anexada pela equipe' : 'assinatura digital';
  const quando = dataDoInstante(t.assinadoEm);
  if (quando === '—') return comoFoi.charAt(0).toUpperCase() + comoFoi.slice(1);
  return `Assinado em ${quando} · ${comoFoi}`;
}

function abaContrato() {
  const c = estado.contrato;
  moldura(`
    ${/*
      INDISPONÍVEL APARECE ANTES DO CLIQUE (29/10/2026).

      O botão do termo chamava uma rota que não existia, e o clique morria em
      erro de rede. Pior: na 7502, 12 das 14 adesões são do formato antigo e
      não têm documento nenhum para buscar — ou seja, mesmo com a rota pronta,
      a maioria continua sem PDF.

      Botão que falha ensina a desconfiar da tela inteira. Agora quem não tem
      documento vê a linha apagada com o motivo escrito, e o toque repete o
      motivo em vez de tentar baixar.
    */''}
    ${/*
      O QUE FALTA ASSINAR VEM ANTES DOS DOCUMENTOS (D3, Dani 17/11/2026).

      Esta é a tela dos documentos do formando, e é aqui que ele procura o que
      assinar — o aviso do Início só aponta para cá. Fica acima de "Meus
      documentos" porque pendência vem antes de arquivo guardado.
    */''}
    <div id="para-assinar"></div>

    <div class="secao-titulo">Meus documentos</div>
    <div class="lista">
      ${itemDocumento({
        chave: 'termo',
        titulo: 'Termo de adesão',
        quando: c.termo.disponivel ? assinaturaDoTermo(c.termo) : c.termo.motivo,
        disponivel: c.termo.disponivel,
      })}
      ${itemDocumento({
        chave: 'coletivo',
        titulo: 'Contrato coletivo da turma',
        quando: c.contratoColetivo.disponivel ? escapar(c.contratoColetivo.turma) : c.contratoColetivo.motivo,
        disponivel: c.contratoColetivo.disponivel,
      })}
    </div>

    <div class="secao-titulo">O que você contratou</div>
    <div class="cartao">
      <div class="dado"><span>Valor total</span><b>${brl(c.contratado.total)}</b></div>
      <div class="dado"><span>Parcelas</span><b>${c.contratado.parcelas}× de ${brl(c.contratado.mensalidade)}</b></div>
      <div class="dado"><span>Primeira parcela</span><b>${dataCurta(c.contratado.primeiraParcela)}</b></div>
      ${c.taxaBoleto ? `<div class="dado"><span>Taxa administrativa de gestão de conta <small>(em cada boleto)</small></span><b>${brl(c.taxaBoleto)}</b></div>` : ''}
      <div class="dado"><span>Se a parcela atrasar ${multaAtrasoPct() ? '' : clausula("4.3")}</span><b>${textoEncargosAtraso()}</b></div>
    </div>

    <div class="secao-titulo">Seus convites</div>
    ${blocoDasCompras(c.compras)}
    <div class="cartao">
      ${c.convites.map((cv) => {
        const pct = cv.quantidade ? Math.min(100, (cv.nomeados || 0) / cv.quantidade * 100) : 0;
        return `
          <div class="convite-linha">
            <div class="convite-topo">
              <span>${escapar(cv.tipo)}${cv.quantidade > cv.incluso ? ` <small>(${cv.incluso} no pacote + ${cv.quantidade - cv.incluso} extra)</small>` : ''}</span>
              <b>${cv.quantidade}${cv.valorUnitario ? ` · ${brl(cv.valorUnitario)}` : ' · incluso'}</b>
            </div>
            ${/* A barra é de convidados NOMEADOS, que só existe onde há lista
                  de nomes. No CRM não há onde cadastrar isso, e aí a linha vem
                  com `nomeados: null` — mostrar "0 de 3 nomeados" seria inventar
                  uma pendência que o formando não tem como resolver. */ ''}
            ${cv.nomeados == null ? '' : `
              <div class="convite-barra"><i style="width:${pct.toFixed(0)}%"></i></div>
              <small>${cv.nomeados} de ${cv.quantidade} com nome na lista${cv.nomeados < cv.quantidade ? ' — faltam nomear' : ' ✓'}</small>`}
          </div>`;
      }).join('')}
      <div class="acoes">
        <button class="botao secundario" id="nomear">Dizer quem vai usar</button>
        ${adesaoCancelada() ? '' : '<button class="botao secundario" id="pedir">Comprar convites extras</button>'}
      </div>
    </div>

    ${/* Festa que já passou do prazo de compra: fica aqui, fora da hora de
          escolher, só para ele entender por que ela não aparece lá. */ ''}
    ${(c.festasEncerradas || []).length ? `
      <p class="rodape-nota">
        Sem venda de convite agora: ${c.festasEncerradas.map((f) => `<b>${escapar(f.rotulo)}</b> (${escapar(f.motivo || 'indisponível')})`).join(' · ')}
      </p>` : ''}

    ${notaRodape()}

    <div class="pe-discreto">
      <button class="link-discreto" id="pedir-cancelamento">Solicitar cancelamento da adesão</button>
    </div>
  `);

  app.querySelector('#pedir-cancelamento')?.addEventListener('click', telaCancelamentoAviso);
  app.querySelectorAll('[data-doc]').forEach((b) => b.addEventListener('click', () => {
    // Sem documento, o toque repete o motivo. Tentar baixar daria erro de rede,
    // e a pessoa levaria a culpa de um problema que não é dela.
    if (b.dataset.disponivel === '0') {
      return avisar(b.querySelector('.quando span')?.textContent?.trim() || 'Documento indisponível');
    }
    if (estado.config?.demo) return avisar('No app de verdade, abre o termo assinado em PDF');
    baixarArquivo('/contrato/termo/pdf', 'termo-de-adesao.pdf');
  }));
  app.querySelector('#pedir')?.addEventListener('click', telaConvites);
  app.querySelector('#nomear')?.addEventListener('click', telaNomearConvidados);
  // A lista do que falta assinar (D3, 17/11/2026). É a MESMA função do Início:
  // lá ela acha `#aviso-assinar` e escreve o aviso; aqui acha `#para-assinar` e
  // escreve a lista com os botões de assinar. Sem esta chamada o lugar fica
  // vazio e o aviso do Início aponta para uma aba que não mostra nada.
  carregarParaAssinar();
}

/**
 * QUEM VAI USAR CADA CONVITE (15/10/2026).
 *
 * A portaria precisa da lista pronta antes do dia, e a operação imprime com
 * antecedência: por isso a lista FECHA 15 DIAS ANTES de cada festa. Depois
 * disso ele não mexe mais — não é punição, é que a lista já saiu da mão dele.
 *
 * Um campo por convite, não um botão de "adicionar": ele sabe quantos tem, e
 * ver os campos vazios é o que lembra de preencher. Dá para salvar pela
 * metade e voltar depois — linha em branco simplesmente não entra.
 */
async function telaNomearConvidados() {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let festas;
  try { festas = await chamar('/convites/nomes'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir seus convites agora.</div>'); }

  if (!Array.isArray(festas) || !festas.length) {
    return abrirFolha(`
      <h2>Quem vai <em>usar</em></h2>
      <div class="vazio">Você ainda não tem convites. Quando tiver, é aqui que você diz quem entra com cada um.</div>`);
  }

  // Rascunho por festa: o que está na tela, antes de salvar.
  const rascunho = {};
  for (const f of festas) {
    rascunho[f.festa] = Array.from({ length: f.convites }, (_, i) => ({
      nome: f.nomes[i]?.nome || '',
      documento: f.nomes[i]?.documento || '',
      telefone: f.nomes[i]?.telefone || '',
      observacao: f.nomes[i]?.observacao || '',
    }));
  }

  const desenhar = () => {
    abrirFolha(`
      <h2>Quem vai <em>usar</em></h2>
      <div class="sub">Diga o nome de quem entra com cada convite seu. A portaria confere por essa lista.</div>

      ${festas.map((f) => {
        const linhas = rascunho[f.festa];
        const preenchidos = linhas.filter((l) => l.nome.trim()).length;
        return `
        <div class="convite-item" data-festa="${f.festa}">
          <div class="convite-cab">
            <div>
              <b>${escapar(f.rotulo)}</b>
              <span class="convite-sub">
                ${f.data ? `festa em ${dataCurta(f.data)}` : 'data a definir'} ·
                ${preenchidos} de ${f.convites} ${f.convites === 1 ? 'convite' : 'convites'} com nome
              </span>
            </div>
          </div>

          ${!f.janela.aberta ? `
            <div class="faixa alerta"><div>${escapar(f.janela.motivo || 'A lista desta festa já fechou.')}</div></div>
            ${linhas.filter((l) => l.nome.trim()).map((l) => `
              <div class="dado"><span>${escapar(l.nome)}</span><b>${escapar(l.documento || '')}</b></div>`).join('')
              || '<p class="rodape-nota">Nenhum nome foi informado nesta festa.</p>'}`
          : `
            ${f.janela.fechaEm ? `
              <p class="rodape-nota" style="margin:0 0 10px">
                Você pode mudar esta lista até <b>${dataCurta(f.janela.fechaEm)}</b>${f.janela.diasParaFechar != null && f.janela.diasParaFechar <= 7 ? ` — faltam ${f.janela.diasParaFechar} ${f.janela.diasParaFechar === 1 ? 'dia' : 'dias'}` : ''}.
              </p>` : ''}
            ${linhas.map((l, i) => `
              <div class="nome-convidado">
                <span class="nome-n">${i + 1}</span>
                <input type="text" placeholder="Nome completo do convidado" value="${escapar(l.nome)}"
                       data-festa="${f.festa}" data-i="${i}" data-campo="nome" maxlength="160">
                <input type="text" placeholder="Documento (opcional)" value="${escapar(l.documento)}"
                       data-festa="${f.festa}" data-i="${i}" data-campo="documento" maxlength="40">
                <input type="text" placeholder="Telefone (opcional)" value="${escapar(l.telefone)}"
                       data-festa="${f.festa}" data-i="${i}" data-campo="telefone" maxlength="30">
              </div>`).join('')}
            <div class="acoes"><button class="botao" data-salvar="${f.festa}">Salvar esta lista</button></div>`}
        </div>`;
      }).join('')}

      <p class="rodape-nota">
        Pode preencher aos poucos: salve o que já souber e volte até a data limite para nomear o que falta ou alterar.
      </p>
    `);

    const el = document.querySelector('.folha');

    el.querySelectorAll('input[data-campo]').forEach((input) => {
      input.addEventListener('input', (e) => {
        const { festa, i, campo } = e.target.dataset;
        rascunho[festa][Number(i)][campo] = e.target.value;
      });
    });

    el.querySelectorAll('[data-salvar]').forEach((botao) => {
      botao.addEventListener('click', async (e) => {
        const festa = e.target.getAttribute('data-salvar');
        e.target.disabled = true;
        e.target.textContent = 'Salvando…';
        try {
          const atualizadas = await chamar(`/convites/nomes/${festa}`, {
            method: 'PUT',
            body: JSON.stringify({ nomes: rascunho[festa] }),
          });
          if (Array.isArray(atualizadas)) festas = atualizadas;
          avisar('Lista salva');
          // O contrato mostra "N de M com nome": precisa reler.
          estado.contrato = null;
          desenhar();
        } catch (err) {
          e.target.disabled = false;
          e.target.textContent = 'Salvar esta lista';
          avisar((err && err.corpo && (err.corpo.message || err.corpo.erro)) || 'Não foi possível salvar agora');
        }
      });
    });
  };

  desenhar();
}

/**
 * COMPRAR CONVITES EXTRAS (14/10/2026).
 *
 * Antes isto era um PEDIDO: o formando dizia quantos queria e a equipe fazia o
 * resto à mão. Agora é compra de verdade — ele escolhe as festas, a quantidade,
 * vê quanto fica e assina o aditivo.
 *
 * A TELA EM DOIS TEMPOS (pedido do Dani, 14/10): primeiro ele MARCA de quais
 * festas quer convite; só então aparece o seletor de quantidade daquela festa.
 * Mostrar quatro campos de quantidade de uma vez enchia a tela de caixas que
 * quase sempre ficavam em zero.
 *
 * O QUE A TELA PRECISA DIZER ANTES DE ELE ESCOLHER, porque tudo isso muda o
 * preço ou impede a compra: quantos convites já tem, quantos cabem na festa,
 * até quando dá para comprar, e que a taxa do cartão é DO BANCO, não da casa.
 */

/** Explicação de cada forma de pagamento, no balão do "?". */
const AJUDA_PAGAMENTO = {
  pix: {
    titulo: 'Pix',
    texto:
      'Você paga na hora, sem taxa nenhuma: o valor é o dos convites. '
      + 'Assim que o pagamento cair, abrimos o aditivo para você assinar. '
      + 'O código vale por alguns minutos — se expirar, é só gerar outro.',
  },
  cartao: {
    titulo: 'Cartão de crédito',
    texto:
      'À vista ou em até 10 vezes. A taxa de utilização e os juros do parcelamento são cobrados '
      + 'pela operadora do cartão (o banco), não pelo Indaiá — por isso o total fica maior que o '
      + 'preço dos convites. O valor exato aparece antes de você confirmar. '
      + 'Se um dia houver devolução, volta o valor dos convites: a taxa e os juros ficam com a '
      + 'operadora e não são devolvidos pelo Indaiá.',
  },
};

/** Um "?" com balão, para explicar um detalhe sem encher a tela de texto. */
function balaoAjuda(titulo, texto) {
  return '<span class="cita"><button class="ajuda" type="button" aria-label="' + escapar(titulo)
    + '">?</button><span class="balao" role="tooltip"><b>' + escapar(titulo) + '</b>'
    + escapar(texto) + '</span></span>';
}

function balaoPagamento(forma) {
  const a = AJUDA_PAGAMENTO[forma];
  if (!a) return '';
  return `<span class="cita cita-pag"><button class="ajuda" type="button" aria-label="Como funciona: ${escapar(a.titulo)}">?</button><span class="balao" role="tooltip"><b>${escapar(a.titulo)}</b>${escapar(a.texto)}</span></span>`;
}

/**
 * COMO CADA ESTADO DE COMPRA SE CHAMA PARA O FORMANDO.
 *
 * Isto mora na tela de CONTRATO, não na de comprar (pedido do Dani, 14/10): a
 * hora de escolher convite deve falar só da compra que ele está fazendo. O que
 * ele já tem, o que falta assinar e o que já passou ficam no Contrato, junto
 * com os documentos.
 *
 * Não existe desistir: depois de pedir, ele segue com o aditivo. Por isso a
 * tela de compra precisa dizer com todas as letras o que ele está levando e
 * quanto vai pagar ANTES de confirmar.
 */
const ESTADO_COMPRA = {
  aguardando_assinatura: { rotulo: 'Falta a sua assinatura', classe: 'alerta' },
  assinado: { rotulo: 'Assinado — estamos atualizando suas parcelas', classe: '' },
  aplicado: { rotulo: 'Concluída', classe: '' },
  falhou: { rotulo: 'Deu problema — a equipe já está vendo', classe: 'alerta' },
};

/** O que o formando já tem e o que ficou pendente — desenhado na aba Contrato. */
function blocoDasCompras(historico) {
  const vivas = (historico || []).filter((c) => c.status !== 'cancelado');
  if (!vivas.length) return '';

  const pendente = vivas.find((c) => c.status === 'aguardando_assinatura' || (c.retomarTipo === 'pagamento' && c.retomarUrl));
  const concluidas = vivas.filter((c) => c !== pendente);

  const linhaItens = (c) =>
    (c.itens || []).map((i) => `${i.quantidade}× ${escapar(i.rotulo || i.festa || '')}`).join(', ');

  return `
    ${pendente ? `
      <div class="faixa ${(ESTADO_COMPRA[pendente.status] || {}).classe || ''}"><div>
        <b>${escapar((ESTADO_COMPRA[pendente.status] || {}).rotulo || 'Compra em andamento')}</b>
        <br>${escapar(linhaItens(pendente))} · ${brl(Number(pendente.valor_total || 0))}
        ${pendente.retomarUrl ? `
          <br><a class="link-inline" href="${escapar(pendente.retomarUrl)}" target="_blank" rel="noopener">
            ${pendente.retomarTipo === 'pagamento' ? 'Pagar agora' : 'Assinar o aditivo'}
          </a>` : ''}
      </div></div>` : ''}

    ${concluidas.length ? `
      <div class="lista">
        ${concluidas.map((c) => `
          <div class="item inerte">
            <div class="quando">
              <strong>${escapar(linhaItens(c))}</strong>
              <span>${escapar((ESTADO_COMPRA[c.status] || {}).rotulo || c.status)}${comoFoiPago(c)} · ${brl(Number(c.valor_total || 0))}</span>
            </div>
          </div>`).join('')}
      </div>` : ''}
  `;
}

/**
 * COMO A COMPRA FOI PAGA, NA LINHA DO HISTÓRICO (05/11/2026).
 *
 * Antes isto era um ternário: cartão ou "somado nas parcelas". O Pix não tinha
 * ramo e caía no segundo — então quem pagou R$ 170,00 na hora, por Pix, lia no
 * portal que o valor tinha sido somado às parcelas. É a mesma dúvida que veio
 * pelo atendimento: "paguei e o contrato subiu, vou pagar de novo?".
 */
function comoFoiPago(c) {
  if (c.pagamento === 'pix') return ' · Pix, pago na hora';
  if (c.pagamento === 'cartao') return ` · cartão ${c.parcelas_cartao || 1}×`;
  return ' · somado nas parcelas';
}

/**
 * O PIX DO CONVITE (16/10/2026).
 *
 * O código fica na frente dele até o pagamento cair. A tela pergunta sozinha,
 * de poucos em poucos segundos — perguntar é barato e a alternativa é o
 * formando ficar recarregando a página para saber se deu certo.
 *
 * Quem confirma o pagamento é o banco, não esta tela: aqui só se mostra o que
 * já aconteceu. Quando cair, o aditivo é aberto automaticamente e ele vai
 * assinar.
 */
function telaPixDoConvite(compra) {
  let parar = false;
  const copiaECola = compra.pixCopiaECola || '';

  const desenhar = (situacao) => {
    const pago = situacao && situacao.pago;
    abrirFolha(`
      <h2>Pague com <em>Pix</em></h2>
      <div class="sub">${brl(Number(compra.valor || 0))} em convites. Assim que o pagamento cair, abrimos o aditivo para você assinar.</div>

      ${pago ? `
        <div class="faixa"><div>
          <b>Pagamento confirmado.</b><br>
          Estamos preparando seu aditivo — ele aparece em <b>Contrato</b>, em "Seus convites", para você assinar.
        </div></div>
        <div class="acoes"><button class="botao" id="ir-contrato">Ver em Contrato</button></div>`
      : `
        ${copiaECola ? `
          <div class="pix-codigo" id="pix-codigo">${escapar(copiaECola)}</div>
          <div class="acoes"><button class="botao" id="copiar-pix">Copiar o código</button></div>
          <p class="rodape-nota">
            Abra o aplicativo do seu banco, escolha <b>Pix copia e cola</b> e cole este código.
            ${compra.pixExpiraEm ? `O código vale até ${horaCurta(compra.pixExpiraEm)}.` : ''}
          </p>`
        : `
          <div class="faixa alerta"><div>
            O código ainda está sendo gerado pelo banco. Aguarde alguns instantes e atualize.
          </div></div>`}
        <p class="rodape-nota" id="pix-estado">Aguardando o pagamento…</p>
        <div class="acoes"><button class="botao secundario" id="pix-fechar">Pago depois</button></div>`}
    `);

    const el = document.querySelector('.folha');

    el.querySelector('#copiar-pix')?.addEventListener('click', async (e) => {
      try {
        await navigator.clipboard.writeText(copiaECola);
        e.target.textContent = 'Código copiado';
        setTimeout(() => { e.target.textContent = 'Copiar o código'; }, 2500);
      } catch {
        // Sem permissão para a área de transferência: o código está na tela.
        avisar('Selecione o código acima e copie');
      }
    });

    el.querySelector('#pix-fechar')?.addEventListener('click', () => {
      parar = true;
      fecharFolha();
      estado.contrato = null;
      irPara('contrato');
    });

    el.querySelector('#ir-contrato')?.addEventListener('click', () => {
      parar = true;
      fecharFolha();
      estado.contrato = null;
      irPara('contrato');
    });
  };

  const perguntar = async () => {
    if (parar) return;
    try {
      const s = await chamar(`/convites/${compra.compraId}/pix`);
      if (s && s.pago) { parar = true; return desenhar(s); }
    } catch { /* uma falha de rede não tira o código da tela */ }
    if (!parar) setTimeout(perguntar, 5000);
  };

  desenhar(null);
  setTimeout(perguntar, 5000);
}

async function telaConvites() {
  if (adesaoCancelada()) {
    return abrirFolha(`<h2>Convites <em>extras</em></h2><div class="faixa alerta"><div>${MSG_SEM_COMPRA}</div></div>
      <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>`);
  }
  abrirFolha('<div class="vazio">Carregando…</div>');
  let oferta;
  try { oferta = await chamar('/convites'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir os convites agora.</div>'); }

  const escolhido = {};   // chave da festa -> quantidade (só as marcadas entram)
  // Nasce no Pix: é a forma sem taxa para ele. O cartão fica ao lado, para
  // quem quiser parcelar sabendo que a operadora cobra por isso.
  let forma = 'pix';
  let parcelasCartao = 1;
  let previa = null;

  const brlx = (v) => brl(Number(v || 0));
  const marcada = (c) => Object.prototype.hasOwnProperty.call(escolhido, c);

  const desenhar = () => {
    // Festa sem preço cadastrado não é oferecida: vender a R$ 0 seria dar de graça.
    const disponiveis = oferta.festas.filter((f) => f.unitario !== null);
    const aVenda = disponiveis.filter((f) => f.podeComprar);

    abrirFolha(`
      <h2>Convites <em>extras</em></h2>
      <div class="sub">Escolha as festas, a quantidade e como pagar. O aditivo é assinado por e-mail.</div>

      ${/* A LIBERAÇÃO PRECISA APARECER. Ele chegou aqui por um link que a
            equipe mandou para ele, depois de o prazo ter fechado — dizer isso
            é o que explica por que a festa está à venda de novo, e o que o faz
            não deixar para amanhã um link que expira. */ ''}
      ${oferta.liberadaPelaEquipe
        ? `<div class="faixa"><div>
             A equipe liberou a sua compra de <b>${escapar(oferta.liberadaPelaEquipe.rotulo)}</b>, mesmo depois do prazo.
             Vale enquanto o link que você recebeu estiver válido.
           </div></div>` : ''}

      ${oferta.bloqueio && !(oferta.pendenciasDeCadastro || []).length
        ? `<div class="faixa alerta"><div>${escapar(oferta.bloqueio)}</div></div>` : ''}

      ${(oferta.pendenciasDeCadastro || []).length ? `
        <div class="faixa alerta" style="margin-bottom:12px"><div>
          <b>Complete seus dados antes de comprar.</b>
          ${oferta.pendenciasDeCadastro.map((p) => `<br>· <b>${escapar(p.rotulo)}</b>: ${escapar(p.detalhe)}`).join('')}
          <br><button class="link-inline" id="ir-dados">Atualizar meus dados</button>
        </div></div>` : ''}

      ${aVenda.length ? `
        <div class="secao-titulo">Para quais festas</div>
        <div class="festas-escolha">
          ${aVenda.map((f) => `
            <button type="button" class="festa-chip ${marcada(f.chave) ? 'ativo' : ''}" data-marcar="${f.chave}">
              <span class="nome">${escapar(f.rotulo)}</span>
              <span class="preco">${brlx(f.unitario)}</span>
            </button>`).join('')}
        </div>

        ${aVenda.filter((f) => marcada(f.chave)).map((f) => `
          <div class="convite-item">
            <div class="convite-cab">
              <div>
                <b>${escapar(f.rotulo)}</b>
                ${/* O nome que a equipe deu ao evento: numa festa que reúne
                     várias turmas, é o que diz de qual festa se trata. */ ''}
                ${f.evento && f.evento.nome ? `<span class="convite-sub">${escapar(f.evento.nome)}</span>` : ''}
                <span class="convite-sub">${f.data ? `festa em ${dataCurta(f.data)}` : 'data a definir'}${f.lotacao && f.lotacao.vagas != null ? ` · ${f.lotacao.vagas} lugares` : ''}${f.inclusos != null ? ` · ${f.inclusos} no pacote` : ''}</span>
              </div>
              <div class="passo">
                <button type="button" class="passo-btn" data-menos="${f.chave}" aria-label="Menos um">−</button>
                <span class="passo-qtd">${escolhido[f.chave] || 0}</span>
                <button type="button" class="passo-btn" data-mais="${f.chave}" aria-label="Mais um">+</button>
                <button type="button" class="passo-lixo" data-remover="${f.chave}" aria-label="Remover ${escapar(f.rotulo)}">${ICONES.lixeira || '×'}</button>
              </div>
            </div>
            <div class="convite-linha-valor">
              <span>${escolhido[f.chave] || 0} × ${brlx(f.unitario)}</span>
              <b>${brlx((escolhido[f.chave] || 0) * f.unitario)}</b>
            </div>
            ${!f.formas.boleto && f.motivo ? `<p class="rodape-nota" style="margin:6px 0 0">${escapar(f.motivo)}</p>` : ''}
          </div>`).join('')}
        ` : ''}

      ${/* DUAS AUSÊNCIAS DIFERENTES, e confundi-las manda o formando falar com
            quem não pode resolver. Sem festa nenhuma na lista, a turma ainda
            não tem evento cadastrado: não há o que vender e nem data para
            esperar. Com festa e sem preço, a festa existe e o que falta é o
            preço do convite — aí vale pedir para a equipe. */ ''}
      ${/* VENDA FECHADA: PEDIR À EQUIPE (A2b, 16/11/2026). Dentro dos 7 dias
            a compra sai do portal, mas o pedido não morre: o botão abre o
            chamado "Quero convites extras" já com a festa, e a equipe responde
            com o link de compra depois do prazo. */ ''}
      ${(() => {
        const fechadas = disponiveis.filter((f) => !f.podeComprar && f.formas && f.formas.equipe);
        if (!fechadas.length) return '';
        return `
        <div class="secao-titulo">Venda encerrada no portal</div>
        ${fechadas.map((f) => `
          <div class="convite-item">
            <div class="convite-cab"><div>
              <b>${escapar(f.rotulo)}</b>
              <span class="convite-sub">${f.data ? `festa em ${dataCurta(f.data)}` : ''}</span>
            </div></div>
            <p class="rodape-nota" style="margin:6px 0 8px">A compra pelo portal fecha 7 dias antes da festa. Ainda precisa de convite? Peça à equipe: se houver lugar, ela manda o link para você comprar.</p>
            <button type="button" class="botao secundario" data-pedir-equipe="${escapar(f.chave)}">Pedir à equipe</button>
          </div>`).join('')}`;
      })()}

      ${!oferta.festas.length
        ? `<div class="vazio">As festas da sua turma ainda não foram cadastradas.<br>
             Quando a equipe marcar onde e quando cada festa acontece, os convites extras aparecem aqui.</div>`
        : !disponiveis.length
          ? '<div class="vazio">Esta turma ainda não tem convites extras à venda.</div>'
          : ''}

      ${previa ? `
        <div class="secao-titulo">Como fica</div>
        <div class="cartao resumo-compra">
          ${previa.linhas.map((l) => `<div class="dado"><span>${l.quantidade}× ${escapar(l.rotulo)}</span><b>${brlx(l.total)}</b></div>`).join('')}
          <div class="dado total"><span>Convites</span><b class="destaque-valor">${brlx(previa.valorConvites)}</b></div>

          ${/* O QUE MOSTRAR SEGUE A ESCOLHA DELE, não o que a conta devolveu:
               para o backend, Pix e cartão à vista são o mesmo cálculo. */ ''}
          ${forma === 'pix' ? `
            <p class="rodape-nota" style="margin:12px 0 8px">
              No Pix você paga <b>o valor dos convites</b>, sem taxa nenhuma. O código aparece na próxima tela.
            </p>
            <div class="dado"><span>Total no Pix</span><b class="destaque-valor">${brlx(previa.valorConvites)}</b></div>`
          : previa.forma === 'boleto' ? `
            <p class="rodape-nota" style="margin:12px 0 8px">
              Somado às suas próximas parcelas, <b>sem taxa</b>.
              ${previa.parcelas.length === 1
                ? 'Entra toda na parcela abaixo, porque é a única que vence antes da festa.'
                : `Dividido em ${previa.parcelas.length} parcelas — as que vencem antes da festa.`}
              ${balaoAjuda(
                'Como ler esta lista',
                'O valor menor é a sua mensalidade de hoje, a do contrato da formatura. '
                + 'O valor maior, à direita, é quanto aquela parcela passa a custar: a mensalidade '
                + 'mais a parte dos convites e a taxa por boleto. Nenhuma parcela já vencida ou paga é alterada.',
              )}
            </p>
            ${previa.parcelas.map((p) => `
              <div class="dado parcela-muda">
                <span>${dataCurta(p.vencimento)}<small>mensalidade de hoje: ${brlx(p.valorAtual)}</small></span>
                <b>${brlx(p.valorAtual + p.acrescimo + (previa.taxaAdm || 0))}</b>
              </div>`).join('')}
            ${previa.taxaAdm ? `<p class="rodape-nota" style="margin-top:8px">Os valores já incluem a taxa de ${brlx(previa.taxaAdm)} por boleto, que você já paga hoje.</p>` : ''}`
          : `
            <p class="rodape-nota" style="margin:12px 0 8px">
              No cartão, a <b>operadora do cartão</b> cobra taxa de utilização e juros do parcelamento.
              Esse acréscimo não é do Indaiá.
            </p>
            <div class="dado"><span>${previa.cartao.escolhida.parcelas}× no cartão</span><b class="destaque-valor">${brlx(previa.cartao.escolhida.valorTotal)}</b></div>
            <div class="dado"><span>Taxas e juros do banco</span><b>${brlx(previa.cartao.escolhida.acrescimo)}</b></div>`}
        </div>` : ''}

      ${/* SÓ CARTÃO desde 15/10/2026: o convite comprado depois da adesão se
           paga na hora. Quem quer parcelar junto com o pacote compra na
           adesão. A caixa de escolha some — uma opção só não se escolhe. */ ''}
      ${aVenda.length ? `
        <div class="secao-titulo">Como pagar</div>
        <div class="formas-pag" id="formas">
          <div class="forma-opcao ${forma === 'pix' ? 'ativo' : ''}">
            <button type="button" data-forma="pix" class="${forma === 'pix' ? 'ativo' : ''}">Pix</button>
            ${balaoPagamento('pix')}
          </div>
          <div class="forma-opcao ${forma === 'cartao' ? 'ativo' : ''}">
            <button type="button" data-forma="cartao" class="${forma === 'cartao' ? 'ativo' : ''}">Cartão de crédito</button>
            ${balaoPagamento('cartao')}
          </div>
        </div>
        ${forma === 'cartao' && previa && previa.forma === 'cartao' ? `
          <div class="campo">
            <label for="parcelas">Em quantas vezes</label>
            <select id="parcelas">
              ${previa.cartao.opcoes.map((o) => `<option value="${o.parcelas}" ${o.parcelas === parcelasCartao ? 'selected' : ''}>${o.parcelas}× de ${brlx(o.valorParcela)} — total ${brlx(o.valorTotal)}</option>`).join('')}
            </select>
          </div>` : ''}
        ${/* NÃO HÁ DESISTIR depois daqui (decisão do Dani, 14/10): ele segue
              com o aditivo. Então o compromisso precisa estar escrito antes do
              botão, junto do valor — não escondido numa cláusula. */ ''}
        ${previa && forma ? `
          <p class="rodape-nota" style="margin:12px 0 0">
            Ao confirmar, você ${forma === 'pix' ? 'paga por Pix e assina' : 'paga no cartão e assina'} o aditivo
            de <b>${brlx(previa.valorConvites)}</b> em convites${forma === 'cartao' ? ` (<b>${brlx(previa.cartao.escolhida.valorTotal)}</b> com as taxas do banco)` : ''}.
            A compra passa a fazer parte do seu contrato e não é desfeita pelo portal.
          </p>` : ''}
        <div class="acoes dupla">
          <button class="botao" id="comprar" ${previa && forma ? '' : 'disabled'}>${forma === 'pix' ? 'Pagar com Pix' : 'Ir para o pagamento'}</button>
          <button class="botao secundario" data-fechar-folha>Cancelar</button>
        </div>` : '<div class="acoes"><button class="botao secundario" data-fechar-folha>Fechar</button></div>'}
    `, ligar);
  };

  const itensEscolhidos = () =>
    Object.entries(escolhido)
      .filter(([, q]) => Number(q) > 0)
      .map(([festa, quantidade]) => ({ festa, quantidade: Number(quantidade) }));

  const recalcular = async () => {
    const itens = itensEscolhidos();
    if (!itens.length || !forma) { previa = null; return desenhar(); }
    try {
      previa = await chamar('/convites/simular', { method: 'POST', body: JSON.stringify({ itens, forma, parcelasCartao }) });
    } catch (e) {
      previa = null;
      avisar((e && e.corpo && (e.corpo.message || e.corpo.erro)) || 'Não foi possível calcular agora');
    }
    desenhar();
  };

  /** Quantos ainda cabem desta festa, para o "+" não passar da lotação. */
  const teto = (chave) => {
    const f = oferta.festas.find((x) => x.chave === chave);
    return f && f.disponivel != null ? f.disponivel : 20;
  };

  function ligar(el) {
    el.querySelector('#ir-dados')?.addEventListener('click', () => { fecharFolha(); telaMeusDados(); });

    // marcar/desmarcar a festa: só a marcada ganha seletor de quantidade
    el.querySelectorAll('[data-marcar]').forEach((b) => b.addEventListener('click', () => {
      const c = b.dataset.marcar;
      if (marcada(c)) delete escolhido[c];
      else escolhido[c] = 1;
      recalcular();
    }));

    el.querySelectorAll('[data-mais]').forEach((b) => b.addEventListener('click', () => {
      const c = b.dataset.mais;
      escolhido[c] = Math.min(teto(c), (escolhido[c] || 0) + 1);
      recalcular();
    }));

    el.querySelectorAll('[data-menos]').forEach((b) => b.addEventListener('click', () => {
      const c = b.dataset.menos;
      const novo = (escolhido[c] || 0) - 1;
      // chegou a zero: a festa sai da lista, como se tivesse sido removida
      if (novo <= 0) delete escolhido[c];
      else escolhido[c] = novo;
      recalcular();
    }));

    el.querySelectorAll('[data-remover]').forEach((b) => b.addEventListener('click', () => {
      delete escolhido[b.dataset.remover];
      recalcular();
    }));

    // A2b: vai direto ao formulário do pedido (sem o "compre no portal", que
    // aqui não vale mais), com a festa escrita no texto.
    el.querySelectorAll('[data-pedir-equipe]').forEach((b) => b.addEventListener('click', () => {
      const festa = oferta.festas.find((x) => x.chave === b.dataset.pedirEquipe);
      formularioAjuda(motivoPorId('convites_extras'), null, {}, {
        valores: {},
        texto: `Quero comprar convites para ${festa ? festa.rotulo : 'a festa'} depois do prazo do portal.`,
        anexos: [],
      });
    }));

    el.querySelectorAll('#formas [data-forma]').forEach((b) => b.addEventListener('click', (ev) => {
      // o "?" dentro do botão abre o balão, não troca a forma
      if (ev.target.closest('.cita')) return;
      forma = b.dataset.forma;
      parcelasCartao = 1;
      recalcular();
    }));

    el.querySelector('#parcelas')?.addEventListener('change', (e) => {
      parcelasCartao = Number(e.target.value) || 1;
      recalcular();
    });

    el.querySelector('#comprar')?.addEventListener('click', async (e) => {
      const itens = itensEscolhidos();
      if (!itens.length || !forma) return;
      e.target.disabled = true;
      e.target.textContent = 'Abrindo…';
      try {
        const r = await chamar('/convites/comprar', { method: 'POST', body: JSON.stringify({ itens, forma, parcelasCartao }) });

        // NO PIX A TELA NÃO SAI DAQUI: o código tem de ficar na frente dele
        // para copiar. Mandá-lo para outra tela com um QR Code vivo seria
        // pedir que ele voltasse atrás para pagar.
        if (r.forma === 'pix') return telaPixDoConvite(r);

        // No cartão o link é do PAGAMENTO: ele paga primeiro e assina depois.
        if (r.url) window.open(r.url, '_blank', 'noopener');
        avisar(r.forma === 'cartao' ? 'Abrimos o pagamento no cartão' : 'Abrimos o aditivo para você assinar');
        // Volta para o Contrato, que é onde a compra aparece com o link para
        // assinar — inclusive se o bloqueador de pop-up engolir a aba nova.
        fecharFolha();
        estado.contrato = null;   // força reler, para a compra nova já aparecer
        irPara('contrato');
      } catch (err) {
        e.target.disabled = false;
        e.target.textContent = forma === 'pix' ? 'Pagar com Pix' : 'Ir para o pagamento';
        avisar((err && err.corpo && (err.corpo.message || err.corpo.erro)) || 'Não foi possível concluir agora');
      }
    });
  }

  desenhar();
}

// ---------- aba: minha turma -------------------------------------------------
function abaTurma() {
  const t = estado.turma;
  const proxima = t.cronograma.find((e) => e.data >= hoje());

  moldura(`
    <div class="colunas duas">
      <div class="cartao">
        <div class="kicker traco">Baile de gala</div>
        <h2 class="serif" style="margin:6px 0 2px;font-size:30px">${DATAS_EM_BREVE ? EM_BREVE : dataLonga(t.dataEvento)}</h2>
        ${DATAS_EM_BREVE
          ? '<p style="margin:0 0 16px;color:var(--texto-suave);font-size:13.5px">A equipe está fechando as datas com a comissão da turma.</p>'
          : `${t.espaco || t.cidade ? `<p style="margin:0 0 16px;color:var(--texto-suave)">${escapar([t.espaco, t.cidade].filter(Boolean).join(' · '))}</p>` : ''}
        <div class="dado"><span>Faltam</span><b>${diasAte(t.dataEvento)} dias</b></div>`}
        ${!DATAS_EM_BREVE && (t.cronograma.find((e) => e.tipo === 'baile') || {}).hora ? `<div class="dado"><span>Recepção</span><b>${escapar(t.cronograma.find((e) => e.tipo === 'baile').hora)}</b></div>` : ''}
      </div>
      <div class="cartao">
        <div class="dado"><span>Turma</span><b>${escapar(t.rotulo)}</b></div>
        ${t.cursos?.length ? `<div class="dado"><span>Curso</span><b>${escapar(t.cursos.join(' · '))}</b></div>` : ''}
        <div class="dado"><span>Formandos</span><b>${t.formandos}</b></div>
        ${t.consultora ? `<div class="dado"><span>Consultora</span><b>${escapar(t.consultora)}</b></div>` : ''}
      </div>
    </div>


    ${t.colegas?.length ? `
      ${/*
        LISTA, NÃO CARTÕES (29/10/2026). Em cartões de três colunas a turma
        virava um mosaico que ninguém lê em ordem — e numa turma de trinta a
        pessoa não achava o próprio nome. Em linha é a mesma forma do PDF, que
        é como a turma já está acostumada a ver essa lista.

        O botão de baixar subiu para o lado do título e encolheu: ele é o
        acessório da seção, não o assunto dela. O nome fica escondido no
        celular, onde não cabe, e o `title` o devolve no hover do computador.
      */''}
      <div class="titulo-com-acao">
        <div class="secao-titulo" style="margin-bottom:0">Quem está na turma</div>
        ${temRecurso('listaDaTurmaPdf') ? `
          <button class="botao-ico" data-lista-pdf title="Baixar lista em PDF" aria-label="Baixar lista em PDF">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
              <path d="M12 12v5" /><path d="M9.5 14.5 12 17l2.5-2.5" />
            </svg>
            <span>Baixar lista</span>
          </button>` : ''}
      </div>
      <div class="cartao plano lista-turma">
        ${t.colegas.map((c) => `
          <div class="linha-colega${c.souEu ? ' eu' : ''}">
            <span class="nome">${escapar(semMarca(c.nome))}</span>
            ${c.souEu ? '<i>você</i>' : ''}
          </div>`).join('')}
      </div>
      <p class="rodape-nota" style="margin-top:10px">Quem aparece aqui assinou a adesão desta turma.
      Nada do financeiro de ninguém é mostrado — nem o seu para os outros.</p>` : ''}
    ${t.pacote ? `<div class="cartao">
      <div class="kicker traco">Pacote contratado</div>
      <p style="margin:6px 0 0">${escapar(t.pacote)}</p>
    </div>` : ''}

    ${t.comissao?.length ? `
      <div class="secao-titulo">Comissão da turma</div>
      <div class="pessoas">
        ${t.comissao.map((p) => `
          <div class="pessoa">
            <span class="inicial">${escapar(p.nome.trim()[0] || '?')}</span>
            <div>
              <strong>${escapar(p.nome)}</strong>
              <span>${escapar(p.papel)}</span>
            </div>
          </div>`).join('')}
      </div>
      <p class="rodape-nota" style="margin-top:10px">A comissão fala pela turma com a equipe: datas, cardápio, decoração e lista de convites passam por ela.</p>` : ''}

    ${t.avisos?.length ? `
      <div class="secao-titulo">Avisos da equipe</div>
      <div class="cartao">
        ${t.avisos.map((a) => `
          <div class="aviso-turma">
            <div class="data">${dataCurta(a.publicadoEm)}</div>
            <h3>${escapar(a.titulo)}</h3>
            <p>${escapar(a.texto)}</p>
          </div>`).join('')}
      </div>` : ''}

    ${proxima && !DATAS_EM_BREVE ? `
      <div class="secao-titulo">Próximo passo</div>
      <div class="cartao">
        <div class="kicker">${dataLonga(proxima.data)}</div>
        <h3 class="serif" style="margin:4px 0 2px;font-size:22px">${escapar(proxima.etapa)}</h3>
        <p style="margin:0 0 16px;color:var(--texto-suave);font-size:13.5px">${escapar(proxima.local || '')}${proxima.observacao ? ` — ${escapar(proxima.observacao)}` : ''}</p>
        <button class="botao secundario" data-ir="cronograma">Ver o cronograma inteiro</button>
      </div>` : ''}
    ${notaRodape()}
  `, escapar(t.rotulo));

  app.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.ir)));
  // A lista em PDF sai do CRM (é lá que o navegador do servidor imprime a
  // folha). No protótipo e na demonstração o botão continua aparecendo, dizendo
  // o que faz no app de verdade — esconder faria o teste local parecer que a
  // função não existe.
  app.querySelectorAll('[data-lista-pdf]').forEach((b) => b.addEventListener('click', () => {
    if (!window.API_CRM) return avisar('No app de verdade, este botão baixa a lista da turma em PDF');
    const turma = (t.rotulo || 'formatura').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-');
    baixarArquivo('/turma/formandos/pdf', `formandos-turma-${turma}.pdf`);
  }));
}

// ---------- central de avisos (o sino) ---------------------------------------
// Só o que depende do formando: parcela vencida ou perto de vencer, resposta de
// um pedido dele e etapa chegando. O mural da turma fica em Minha turma.
const ICONE_AVISO = {
  atraso: ICONES.financeiro, vencimento: ICONES.relogio,
  pedido: ICONES.pedidos, etapa: ICONES.calendario,
};

async function telaAvisos() {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let r;
  try { r = await chamar('/notificacoes'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível abrir seus avisos agora.</div>'); }
  estado.avisos = r;

  abrirFolha(`
    <h2>Seus <em>avisos</em></h2>
    <div class="sub">${r.naoLidas ? `${r.naoLidas} aviso${r.naoLidas > 1 ? 's' : ''} que você ainda não viu.` : 'Você está em dia com os avisos.'}</div>

    ${r.itens.length ? r.itens.map((n) => `
      <button class="notificacao t-${escapar(n.tipo)} ${n.lida ? 'lida' : ''}" data-aviso="${escapar(n.id)}" data-ir-aviso="${escapar(n.ir)}" ${n.billId ? `data-aviso-boleto="${escapar(n.billId)}"` : ''} ${n.pedidoId ? `data-aviso-pedido="${escapar(n.pedidoId)}"` : ''}>
        <span class="ponto-novo"></span>
        <span class="texto">
          <strong>${escapar(n.titulo)}</strong>
          <span>${escapar(n.texto)}</span>
        </span>
      </button>`).join('')
      : '<div class="vazio">Nada por aqui ainda.</div>'}

    <div class="acoes dupla">
      ${r.naoLidas ? '<button class="botao secundario" id="marcar-lidos">Marcar tudo como lido</button>' : ''}
      <button class="botao fantasma" data-fechar-folha>Fechar</button>
    </div>
  `, (el) => {
    el.querySelector('#marcar-lidos')?.addEventListener('click', async () => {
      try {
        estado.avisos = await chamar('/notificacoes/lidas', { method: 'POST', body: JSON.stringify({ ids: r.itens.map((i) => i.id) }) });
      } catch { /* sem drama: o sino continua como está */ }
      estado.avisos = await chamar('/notificacoes').catch(() => estado.avisos);
      fecharFolha();
      irPara(estado.aba);
    });

    el.querySelectorAll('[data-aviso]').forEach((b) => b.addEventListener('click', async () => {
      await chamar('/notificacoes/lidas', { method: 'POST', body: JSON.stringify({ ids: [b.dataset.aviso] }) }).catch(() => {});
      estado.avisos = await chamar('/notificacoes').catch(() => estado.avisos);
      const destino = b.dataset.irAviso;
      fecharFolha();
      if (destino === 'pedidos') return b.dataset.avisoPedido ? telaPedido(b.dataset.avisoPedido) : telaMeusPedidos();
      await irPara(destino);
      if (b.dataset.avisoBoleto) abrirBoleto(b.dataset.avisoBoleto);
    }));
  });
}

// ---------- dúvidas frequentes -----------------------------------------------
// As perguntas que hoje chegam por WhatsApp. As respostas seguem o termo de
// adesão — por isso citam a cláusula.
const PERGUNTAS = [
  { p: 'Como eu pago a parcela?', r: 'Pelo boleto: abra a parcela e use o botão para ver o boleto. Lá estão o código de barras e a opção de salvar em PDF — pague pelo aplicativo do seu banco. Não trabalhamos com Pix.' },
  { p: 'Perdi o boleto, e agora?', r: 'Nada se perde por aqui: a parcela sempre mostra a linha digitável e o PDF. Se já venceu, o botão de 2ª via gera um boleto novo com data nova.' },
  { p: 'Paguei e a parcela continua em aberto', r: 'A baixa do banco pode levar até 3 dias úteis. Se passou disso, anexe o comprovante na própria parcela — a equipe confere e dá a baixa.' },
  { p: 'Por que a parcela em atraso tem valor diferente?', r: 'O valor da parcela é fixo. Depois do vencimento entram juros de mora de 1% ao mês, calculados por dia de atraso, mais a taxa de boleto — por isso a 2ª via sai um pouco maior que a parcela.', c: '4.3' },
  { p: 'Posso adiantar ou quitar tudo?', r: 'Pode. Em Financeiro, a opção "Antecipar" mostra a soma das próximas parcelas e do contrato inteiro. As parcelas entram pelo valor delas, e a taxa de boleto é cobrada uma vez só em vez de uma por parcela. Escolhida a opção, o boleto único sai na hora.' },
  { p: 'Posso mudar a data de vencimento?', r: 'A reprogramação da forma de pagamento é combinada com a equipe e tem taxa fixa de R$ 75,00 prevista no termo.', c: '17.3' },
  { p: 'O que acontece se eu atrasar?', r: 'Enquanto houver parcela em aberto, a participação em eventos, ensaios e a retirada de convites ficam suspensas até regularizar.', c: '8.1' },
  { p: 'Como compro convites extras?', r: 'Aqui no portal, em Contrato e convites: você escolhe a festa e a quantidade e paga na hora, no Pix ou no cartão. Depois chega o aditivo para assinar, e os convites valem a partir da assinatura. A compra fecha 7 dias antes de cada festa; depois disso, peça à equipe.' },
  { p: 'Preciso do comprovante para o imposto de renda', r: 'Em Financeiro, "Informe de pagamentos" soma o que você pagou em cada ano e gera o documento.' },
  { p: 'As datas do cronograma podem mudar?', r: 'Podem: elas são confirmadas pela equipe junto com a comissão da turma. Toda mudança aparece no cronograma e nos avisos.' },
];

// As respostas que dependem do contrato seguem o termo DESTE formando (30/11/2026).
function perguntasDoContrato() {
  return PERGUNTAS.map((q) => {
    if (q.c === '17.3' && !taxaReprogramacao()) return { ...q, r: 'A reprogramação da forma de pagamento é combinada com a equipe.', c: null };
    if (q.c === '8.1' && !temNoContrato('8.1')) {
      return { ...q, r: `A parcela em atraso passa a ter ${textoEncargosAtraso()}, até o pagamento.`, c: '4.3' };
    }
    if (q.c === '4.3' && multaAtrasoPct()) {
      return { ...q, r: q.r.replace('entram juros de mora de 1% ao mês', `entram multa de ${String(multaAtrasoPct()).replace('.', ',')}% e juros de mora de 1% ao mês`), c: null };
    }
    return q;
  });
}

function telaPerguntas() {
  abrirFolha(`
    <h2>Dúvidas <em>frequentes</em></h2>
    <div class="sub">As perguntas que mais chegam para a equipe. Se a sua não estiver aqui, fale com a gente.</div>
    ${perguntasDoContrato().map((q) => `
      <details class="faq-item">
        <summary>${escapar(q.p)}</summary>
        <p>${escapar(q.r)}${q.c ? ` ${clausula(q.c)}` : ''}</p>
      </details>`).join('')}
    <div class="acoes dupla">
      <button class="botao secundario" id="faq-pedido">Abrir um pedido</button>
      <button class="botao fantasma" data-fechar-folha>Fechar</button>
    </div>
  `, (el) => el.querySelector('#faq-pedido').addEventListener('click', telaAjuda));
}

// ---------- informe anual de pagamentos --------------------------------------
async function telaInformeIr() {
  abrirFolha('<div class="vazio">Carregando…</div>');
  let r;
  try { r = await chamar('/informe-ir'); }
  catch { return abrirFolha('<div class="vazio">Não foi possível montar o informe agora.</div>'); }

  abrirFolha(`
    <h2>Informe de <em>pagamentos</em></h2>
    <div class="sub">O total pago em cada ano-calendário, para a declaração de imposto de renda.</div>

    ${r.anos.length ? `
      <div class="lista-antecipa">
        ${r.anos.map((a) => `
          <button class="opcao-antecipa" data-ano="${a.ano}">
            <div class="quando">
              <strong>${a.ano}</strong>
              <span>${a.parcelas} parcela${a.parcelas > 1 ? 's' : ''} paga${a.parcelas > 1 ? 's' : ''}</span>
            </div>
            <div class="quanto"><b>${brl(a.total)}</b><span class="economia">abrir o informe</span></div>
          </button>`).join('')}
      </div>` : '<div class="cartao plano"><div class="vazio">Você ainda não tem parcelas pagas.</div></div>'}

    <div class="dado"><span>Prestador</span><b>${escapar(r.prestador.razaoSocial)}</b></div>
    <div class="dado"><span>CNPJ</span><b>${escapar(r.prestador.cnpj)}</b></div>

    <p class="rodape-nota">O informe soma as parcelas com pagamento confirmado no ano. Confira com a
    equipe antes de usar na declaração.</p>
    <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
  `, (el) => {
    el.querySelectorAll('[data-ano]').forEach((b) => b.addEventListener('click', () => abrirInforme(b.dataset.ano)));
  });
}

async function abrirInforme(ano) {
  if (estado.config?.demo) {
    try {
      const d = await chamar(`/informe-ir/${ano}`);
      return abrirFolha(`
        <div class="boleto-papel">
          <div class="boleto-marca">INDAIÁ EVENTOS · FORMATURAS</div>
          <div class="boleto-sub">Informe de pagamentos ${escapar(ano)}</div>
          <h2>Total pago em ${escapar(ano)}</h2>
          <div class="sub">${escapar(d.formando)} · ${escapar(d.turma)}</div>
          <div class="dado"><span>CPF</span><b>${escapar(d.cpf)}</b></div>
          <div class="dado"><span>Prestador</span><b>${escapar(d.prestador.razaoSocial)}</b></div>
          <div class="dado"><span>CNPJ</span><b>${escapar(d.prestador.cnpj)}</b></div>
          <div class="dado"><span>Parcelas pagas</span><b>${d.parcelas}</b></div>
          <div class="dado"><span>Total pago</span><b class="destaque-valor">${brl(d.total)}</b></div>
          <div class="secao-titulo">Parcelas</div>
          ${d.itens.map((i) => `<div class="dado"><span>Parcela ${i.parcela} · pago em ${dataCurta(i.pagoEm)}</span><b>${brl(i.valorPago)}</b></div>`).join('')}
        </div>
        <p class="rodape-nota">No app de verdade este botão baixa o informe em PDF.</p>
        <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
      `);
    } catch { return avisar('Não foi possível abrir o informe agora'); }
  }
  baixarArquivo(`/informe-ir/${ano}/pdf`, `informe-${ano}.pdf`);
}

// Todo PDF deste protótipo passa por aqui: o endpoint exige o token, então o
// arquivo vem por fetch e abre numa aba nova.
async function baixarArquivo(caminho, nome) {
  avisar('Gerando o PDF…');
  try {
    const resposta = await fetch(urlDoArquivo(caminho), { headers: { authorization: `Bearer ${estado.token}` } });
    if (!resposta.ok) throw new Error('falha');
    const url = URL.createObjectURL(await resposta.blob());
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { avisar('Não foi possível abrir o PDF agora'); }
}

// ---------- recibo de uma parcela paga ---------------------------------------
async function abrirRecibo(id) {
  if (!estado.config?.demo) return baixarArquivo(`/financeiro/${id}/recibo/pdf`, 'recibo.pdf');
  try {
    const r = await chamar(`/financeiro/${id}/recibo`);
    abrirFolha(`
      <div class="boleto-papel">
        <div class="boleto-marca">INDAIÁ EVENTOS · FORMATURAS</div>
        <div class="boleto-sub">Recibo de pagamento de parcela</div>
        <h2>${escapar(r.numero)}</h2>
        <div class="sub">${escapar(r.turma)}</div>
        <div class="dado"><span>Formando</span><b>${escapar(r.formando)}</b></div>
        <div class="dado"><span>CPF</span><b>${escapar(r.cpf)}</b></div>
        <div class="dado"><span>Parcela</span><b>${r.parcela} de ${r.totalParcelas}</b></div>
        <div class="dado"><span>Vencimento</span><b>${dataCurta(r.vencimento)}</b></div>
        <div class="dado"><span>Pago em</span><b>${dataCurta(r.pagoEm)}</b></div>
        <div class="dado"><span>Forma</span><b>${escapar(r.forma)}</b></div>
        <div class="dado"><span>Valor pago</span><b class="destaque-valor">${brl(r.valorPago)}</b></div>
      </div>
      <p class="rodape-nota">No app de verdade este botão baixa o recibo em PDF.</p>
      <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
    `);
  } catch { avisar('Não foi possível abrir o recibo agora'); }
}

// ---------- instalar na tela de início (PWA) ---------------------------------
// O site pode virar aplicativo sem loja: o navegador instala o atalho, abre em
// tela cheia e — quando o envio estiver ligado no servidor — recebe notificação.
// No Android o próprio navegador oferece instalar; no iPhone é pelo menu de
// compartilhar, e só assim o iOS aceita notificação.
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ehIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ehAndroid = () => /android/i.test(navigator.userAgent);

// o Android avisa quando dá para instalar; guardamos para usar no botão
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); estado.convite = e; });
addEventListener('appinstalled', () => { estado.convite = null; avisar('Pronto: a Área do Formando está na sua tela de início'); });

const PASSOS_INSTALAR = {
  ios: [
    'Abra este site no <b>Safari</b> (no iPhone só funciona por ele).',
    'Toque no botão <b>Compartilhar</b>, o quadradinho com a seta para cima, na barra de baixo.',
    'Role a lista e toque em <b>Adicionar à Tela de Início</b>.',
    'Confirme em <b>Adicionar</b>, no canto de cima.',
  ],
  android: [
    'Toque nos <b>três pontinhos</b> do canto do navegador.',
    'Escolha <b>Instalar aplicativo</b> (ou "Adicionar à tela inicial").',
    'Confirme em <b>Instalar</b>.',
  ],
  computador: [
    'Na barra de endereço, clique no ícone de <b>instalar</b> (um monitor com uma seta).',
    'Confirme em <b>Instalar</b>.',
  ],
};

function telaInstalar() {
  const plataforma = ehIos() ? 'ios' : ehAndroid() ? 'android' : 'computador';
  const nomes = { ios: 'iPhone e iPad', android: 'Android', computador: 'computador' };
  const outra = plataforma === 'ios' ? 'android' : 'ios';

  abrirFolha(`
    <h2>Deixar na <em>tela de início</em></h2>
    <div class="sub">A Área do Formando vira um atalho com o ícone da Indaiá, abre em tela cheia e
    funciona mesmo com internet ruim.</div>

    ${instalado() ? '<div class="faixa info"><div>Já está instalada neste aparelho.</div></div>' : `
      ${estado.convite ? '<div class="acoes"><button class="botao" id="instalar-agora">Instalar agora</button></div>' : ''}
      <div class="secao-titulo">No ${nomes[plataforma]}</div>
      <ol class="passos">${PASSOS_INSTALAR[plataforma].map((t) => `<li>${t}</li>`).join('')}</ol>
      <details class="faq-item">
        <summary>No ${nomes[outra]}</summary>
        <ol class="passos" style="padding:0 16px 14px 34px">${PASSOS_INSTALAR[outra].map((t) => `<li>${t}</li>`).join('')}</ol>
      </details>`}

    <div data-faixa-avisos></div>
    <p class="rodape-nota">Depois de instalada, ela também avisa você quando um pedido for
    respondido — no iPhone, os avisos só funcionam com o atalho instalado.</p>
    <div class="acoes"><button class="botao fantasma" data-fechar-folha>Fechar</button></div>
  `, (el) => {
    el.querySelector('#instalar-agora')?.addEventListener('click', async () => {
      const convite = estado.convite;
      if (!convite) return;
      estado.convite = null;
      convite.prompt();
      const { outcome } = await convite.userChoice;
      if (outcome !== 'accepted') avisar('Sem problema: dá para instalar depois por aqui');
      fecharFolha();
    });
    prepararFaixaDosAvisos(el);
  });
}

// ---------- aviso no celular (Web Push, 12/11/2026) --------------------------
// Quando a equipe responde, pede uma informação ou conclui um pedido, o celular
// mostra uma notificação — além do e-mail. Precisa do service worker e da
// permissão do formando; no iPhone, só com o atalho na tela de início.
// A chave pública vem do CRM: sem ela (envio desligado), nada é oferecido.
const pushSuportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** O service worker pronto, sem esperar para sempre (navegador sem registro). */
function swPronto() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, falha) => setTimeout(() => falha(new Error('sem service worker')), 4000)),
  ]);
}

async function chaveDosAvisos() {
  if (estado.chavePush === undefined) {
    try { estado.chavePush = (await chamar('/push/chave')).chave || null; } catch { estado.chavePush = null; }
  }
  return estado.chavePush;
}

/** 'ligado' | 'desligado' | 'bloqueado' | 'instalar' (iPhone sem atalho) | 'indisponivel' */
async function situacaoDosAvisos() {
  if (!(await chaveDosAvisos())) return 'indisponivel';
  if (ehIos() && !instalado()) return 'instalar';
  if (!pushSuportado()) return 'indisponivel';
  if (Notification.permission === 'denied') return 'bloqueado';
  if (Notification.permission !== 'granted') return 'desligado';
  try {
    const reg = await swPronto();
    return (await reg.pushManager.getSubscription()) ? 'ligado' : 'desligado';
  } catch { return 'indisponivel'; }
}

/** A chave VAPID chega em base64 de URL; o navegador quer os bytes. */
function bytesDaChave(b64) {
  const texto = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(texto, (c) => c.charCodeAt(0));
}

async function enviarInscricao(inscricao) {
  await chamar('/push/inscricao', { method: 'POST', body: JSON.stringify(inscricao.toJSON()) });
}

async function ligarAvisos() {
  try {
    const permissao = await Notification.requestPermission();
    if (permissao !== 'granted') {
      avisar(permissao === 'denied' ? 'Os avisos ficaram bloqueados. Dá para liberar nas configurações do navegador.' : 'Tudo bem: dá para ativar depois.');
      return false;
    }
    const reg = await swPronto();
    const inscricao = (await reg.pushManager.getSubscription())
      || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesDaChave(await chaveDosAvisos()) });
    await enviarInscricao(inscricao);
    avisar('Pronto: o celular vai avisar quando a equipe responder');
    return true;
  } catch {
    avisar('Não foi possível ativar os avisos agora');
    return false;
  }
}

/**
 * Quem já ativou: a cada entrada, confirma a inscrição no CPF que entrou — o
 * mesmo celular pode ter passado para outra pessoa da casa. Falha calada.
 */
async function renovarAvisos() {
  try {
    if (!pushSuportado() || Notification.permission !== 'granted' || !(await chaveDosAvisos())) return;
    const inscricao = await (await swPronto()).pushManager.getSubscription();
    if (inscricao) await enviarInscricao(inscricao);
  } catch { /* segue sem aviso */ }
}

/** Ao sair, este aparelho deixa de receber os avisos de quem saiu. */
async function desligarAvisosAoSair(token) {
  try {
    if (!token || !pushSuportado() || Notification.permission !== 'granted') return;
    const inscricao = await (await swPronto()).pushManager.getSubscription();
    if (inscricao) await chamar('/push/inscricao/remover', { method: 'POST', token, body: JSON.stringify({ endpoint: inscricao.endpoint }) });
  } catch { /* a inscrição morre sozinha quando o navegador a descarta */ }
}

/** A faixa "Quer ser avisado no celular?" — só aparece quando dá para ativar. */
async function prepararFaixaDosAvisos(el) {
  const lugar = el.querySelector('[data-faixa-avisos]');
  if (!lugar) return;
  const situacao = await situacaoDosAvisos();
  if (!lugar.isConnected) return;
  if (situacao === 'desligado') {
    lugar.innerHTML = `<div class="faixa info avisos"><div><b>Quer ser avisado no celular?</b> Quando a equipe responder,
      aparece uma notificação na sua tela.</div><button class="botao secundario" id="ligar-avisos">Ativar avisos</button></div>`;
  } else if (situacao === 'instalar') {
    lugar.innerHTML = `<div class="faixa info avisos"><div><b>Quer ser avisado no celular?</b> No iPhone, primeiro deixe a
      Área do Formando na tela de início.</div><button class="botao secundario" id="ver-instalar">Como instalar</button></div>`;
  } else {
    lugar.innerHTML = '';
  }
  lugar.querySelector('#ligar-avisos')?.addEventListener('click', async () => { if (await ligarAvisos()) lugar.innerHTML = ''; });
  lugar.querySelector('#ver-instalar')?.addEventListener('click', telaInstalar);
}

/** `?pedido=<id>` — o link da notificação abre direto o pedido. */
function pedidoDaUrl() {
  try {
    const url = new URL(location.href);
    const id = url.searchParams.get('pedido');
    if (!id) return null;
    url.searchParams.delete('pedido');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    return id;
  } catch { return null; }
}

// 11/11/2026: o portal não manda mais o formando para o WhatsApp da equipe.
// Todo contato vira pedido (chamado) com protocolo, em "Preciso de ajuda".

/**
 * O pedido foi registrado — e acabou.
 *
 * Até 28/09 esta folha pedia para o formando "enviar a mensagem no WhatsApp":
 * o pedido só existia de verdade quando ELE mandava. Agora o pedido vira
 * DEMANDA no CRM na hora, com protocolo e responsável (decisão do usuário), e
 * pedir que ele ainda faça algo seria pedir duas vezes a mesma coisa.
 *
 * `texto` continua no parâmetro porque quem chama monta a mensagem para outros
 * usos; aqui ele não é mais oferecido.
 */
function folhaPedidoEnviado({ titulo, sub, protocolo, nota, pedidoId }) {
  abrirFolha(`
    <h2>${titulo}</h2>
    <div class="sub">${sub}</div>
    <div class="dado"><span>Protocolo</span><b>${escapar(protocolo)}</b></div>
    <div class="faixa info" style="margin-top:14px">
      <div>Pronto: a equipe já recebeu. Guarde o protocolo — é por ele que a gente
      acha o seu pedido. A resposta aparece aqui em <b>Meus pedidos</b>.</div>
    </div>
    <div data-faixa-avisos></div>
    <div class="acoes${pedidoId ? ' dupla' : ''}">
      <button class="botao" data-fechar-folha>Entendi</button>
      ${pedidoId ? '<button class="botao secundario" id="ver-pedido">Ver o pedido</button>' : ''}
    </div>
    <p class="rodape-nota">${nota ? `${nota}${nota.includes(FRASE_SETE_DIAS) ? '' : ` ${FRASE_SETE_DIAS}`}` : FRASE_SETE_DIAS}</p>
  `, (el) => {
    el.querySelector('#ver-pedido')?.addEventListener('click', () => telaPedido(pedidoId));
    prepararFaixaDosAvisos(el);
  });
}

// ---------- orquestração -----------------------------------------------------
/** O que cada aba precisa ter em mãos para poder ser desenhada. */
const DADOS_DA_ABA = {
  inicio: ['financeiro', 'turma'],
  financeiro: ['financeiro'],
  cronograma: ['turma'],
  contrato: ['contrato'],
  turma: ['turma'],
};
const DESENHAR = { inicio: () => abaInicio(), financeiro: () => abaFinanceiro(), cronograma: () => abaCronograma(), contrato: () => abaContrato(), turma: () => abaTurma() };

/**
 * O sino não muda por trocar de aba.
 *
 * Ele era refeito a cada clique, e montá-lo custa um `/financeiro` inteiro
 * (1,2 s medido em 07/10). Agora é lido uma vez e revalidado no máximo a cada
 * minuto — e sempre em segundo plano, sem segurar a tela. Depois de uma ação
 * que mexe no estado (2ª via, pedido, comprovante), quem chama passa
 * `{ agora: true }`.
 */
let avisosLidosEm = 0;
async function atualizarAvisos({ agora = false } = {}) {
  if (!agora && Date.now() - avisosLidosEm < 60000) return;
  avisosLidosEm = Date.now();
  try {
    const novos = await chamar('/notificacoes');
    const mudou = JSON.stringify(novos) !== JSON.stringify(estado.avisos);
    estado.avisos = novos;
    // só redesenha se o contador mudou de verdade: redesenhar à toa pisca a
    // tela e perde a rolagem de quem está lendo
    if (mudou && DESENHAR[estado.aba]) DESENHAR[estado.aba]();
  } catch { avisosLidosEm = 0; }
}

/**
 * Troca de aba.
 *
 * Desenha PRIMEIRO, com o que já está na memória, e busca o que falta depois —
 * era isso que fazia a troca parecer travada: a tela só aparecia quando a
 * última resposta chegava. Quem volta a uma aba já visitada não espera nada.
 */
async function irPara(aba) {
  estado.aba = aba;
  const precisa = DADOS_DA_ABA[aba] || [];
  const faltando = precisa.filter((k) => !estado[k]);

  if (!faltando.length) DESENHAR[aba]();           // já tenho tudo: pinta agora
  else abrirCarregando();                        // primeira visita: diz que está vindo

  atualizarAvisos();                                // em segundo plano, nunca segura

  if (!precisa.length) return;
  try {
    const frescos = await Promise.all(precisa.map((k) => chamar(`/${k}`)));
    precisa.forEach((k, i) => { estado[k] = frescos[i]; });
    if (estado.aba === aba) DESENHAR[aba]();        // a pessoa pode ter trocado de novo
  } catch (err) {
    if (err.status === 401) return sair();
    if (err.message === 'adesao_cancelada') return telaCancelada();
    if (faltando.length) return moldura('<div class="vazio">Não foi possível carregar agora.</div>', '');
    avisar('Não foi possível atualizar agora');     // o que estava na tela continua valendo
  }
}

/**
 * Enquanto a primeira carga não chega: a moldura da aba, sem conteúdo falso.
 * O título vem de `estado.aba`, que já foi trocado — a pessoa vê onde está.
 */
function abrirCarregando() {
  moldura('<div class="vazio">Carregando…</div>', '');
}

async function entrar() {
  // O /config do CRM pede token, e a tentativa do boot acontece antes do login:
  // voltava 401 e `estado.config` ficava vazio pelo resto da sessão — o botão de
  // "Falar com a gente" sumia e os prazos do contrato caíam nos valores
  // embutidos aqui no JS, em vez dos que o CRM manda. Com a sessão em mãos,
  // pede de novo. Falha calada: a tela já sabe viver sem config.
  const [eu] = await Promise.all([
    chamar('/me'),
    chamar('/config').then((c) => { estado.config = c; }).catch(() => {}),
  ]);
  estado.eu = eu;
  // A7 (13/11/2026): a cancelada entra no portal como as outras; a tela "Sua adesão foi cancelada" ficou só
  // para o protótipo antigo, que ainda responde 409 no financeiro.
  await irPara('inicio');
  renovarAvisos();
  // Veio pelo toque na notificação: abre o pedido por cima do início.
  const pedido = pedidoDaUrl();
  if (pedido) telaPedido(pedido);
}

function sair() {
  desligarAvisosAoSair(estado.token);
  esquecer();
  estado.token = null; estado.eu = null; estado.financeiro = null;
  estado.contrato = null; estado.turma = null;
  estado.aba = 'inicio'; estado.filtro = 'aberto'; estado.menuAberto = false;
  telaEntrar();
}

// O service worker deixa o site abrir sem internet e recebe a notificação quando
// o envio for ligado. Falha calada: navegador antigo ou sem https segue normal.
if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/**
 * O TOKEN DA PÁGINA DO EVENTO (19/10/2026).
 *
 * `?c=<token>` abre a página pública da festa — a que a equipe manda quando a
 * compra já fechou, ou quando a pessoa não está conseguindo entrar no portal.
 * `?convite=` é o nome antigo do mesmo parâmetro, e segue aceito porque há
 * links dele circulando.
 */
function tokenDoEventoNaUrl() {
  try {
    const q = new URLSearchParams(location.search);
    return q.get('c') || q.get('convite') || null;
  } catch { return null; }
}

(async function iniciar() {
  aplicarTema(temaAtual());
  estado.visao = visaoGuardada();

  // A PÁGINA DO EVENTO VEM ANTES DA SESSÃO. Quem chega pelo link da equipe
  // precisa ver a festa mesmo sem conseguir entrar no portal — é justamente
  // para isso que o link existe.
  const tokenEvento = tokenDoEventoNaUrl();
  if (tokenEvento) return telaEventoPublico(tokenEvento);

  const guardado = recuperar();
  // Na demonstração e no local o /config responde sem sessão, e a tela de
  // entrada usa o que vem dele (CPF de exemplo, aviso de ambiente). No CRM ele
  // pede token, então pedir aqui só renderia um 401 no console: quem já tem
  // sessão recebe o config dentro de entrar().
  if (!window.API_URL) {
    try { estado.config = await chamar('/config'); } catch { /* segue sem config */ }
  }
  if (guardado) {
    estado.token = guardado;
    try { return await entrar(); } catch { esquecer(); estado.token = null; }
  }
  telaEntrar();
})();

/* ───────────────────────────────────────────────────────────────────────────
   A PÁGINA PÚBLICA DO EVENTO (19/10/2026)

   Quem chega aqui recebeu um link da equipe: ou a compra já fechou (7 dias
   antes da festa) e ele foi aprovado caso a caso, ou não está conseguindo
   entrar no portal — login travado, telefone trocado, sistema fora do ar.

   Por isso a página mostra a festa ANTES de pedir qualquer coisa: data, lugar
   com endereço, como chegar e o que levar. Só para comprar é que ela pede CPF
   e código, porque o convite entra no contrato de alguém e esse alguém precisa
   ser quem diz que é.
   ────────────────────────────────────────────────────────────────────────── */

/** O endereço da API pública: a mesma base do CRM, outro caminho. */
function baseEventoPublico() {
  if (!window.API_URL) return null;
  return String(window.API_URL).replace(/\/area-formando\/?$/, '/evento-publico');
}

async function pedirEventoPublico(caminho, opcoes = {}) {
  const base = baseEventoPublico();
  if (!base) throw new Error('Esta página só funciona no site publicado.');
  const r = await fetch(`${base}${caminho}`, {
    method: opcoes.method || 'GET',
    headers: { 'content-type': 'application/json' },
    ...(opcoes.body ? { body: opcoes.body } : {}),
  });
  const envelope = await r.json().catch(() => ({}));
  if (!r.ok) {
    const erro = new Error(envelope.message || 'Não foi possível agora.');
    erro.status = r.status;
    throw erro;
  }
  return envelope.data ?? envelope;
}

/**
 * `21:00:00` → `21h`; `21:30` → `21h30`. Como se escreve num convite.
 *
 * Nada a ver com o `horaCurta` do alto do arquivo, que lê um instante ISO
 * ("o código Pix vale até 14:32"). Aqui a entrada é a hora cadastrada no
 * evento, sem data nenhuma — e os dois nomes iguais derrubavam o arquivo.
 */
function horaDoRelogio(h) {
  if (!h) return '';
  const [hh, mm] = String(h).slice(0, 5).split(':');
  return Number(mm) ? `${Number(hh)}h${mm}` : `${Number(hh)}h`;
}

/**
 * O horário da festa inteiro: "21h às 1h".
 *
 * Só o começo deixa de pé a dúvida de quem foi convidado — se a festa acaba
 * à meia-noite ou de manhã. A madrugada não precisa de explicação: quem lê
 * "21h às 1h" sabe que é a noite seguinte, como em qualquer convite.
 */
function faixaDeHorario(inicio, fim) {
  const a = horaDoRelogio(inicio);
  if (!a) return '';
  const b = horaDoRelogio(fim);
  return b ? `${a} às ${b}` : a;
}

function horasLegiveis(h) {
  if (h == null) return '';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} minutos`;
  if (h < 48) return `${Math.round(h)} horas`;
  return `${Math.round(h / 24)} dias`;
}

async function telaEventoPublico(token) {
  app.className = 'entrar';
  app.innerHTML = `<div class="entrar-caixa">${marca()}<div class="cartao"><div class="vazio">Carregando a festa…</div></div></div>`;

  let evento;
  try {
    evento = await pedirEventoPublico(`/${encodeURIComponent(token)}`);
  } catch (e) {
    const expirou = e.status === 410;
    app.innerHTML = `
      <div class="entrar-caixa">
        ${marca()}
        <div class="cartao">
          <div class="kicker">Convite</div>
          <h1>${expirou ? 'Este link <span class="grifo">expirou</span>' : 'Link <span class="grifo">inválido</span>'}</h1>
          <p class="sub">
            ${expirou
              ? 'Links de compra valem por pouco tempo, de propósito. Peça um novo para a equipe da sua formatura.'
              : 'Confira se o endereço veio inteiro na mensagem. Se continuar, fale com a equipe.'}
          </p>
          <button class="botao" id="ir-portal">Ir para a Área do Formando</button>
        </div>
        ${notaRodape()}
      </div>`;
    app.querySelector('#ir-portal').addEventListener('click', () => {
      history.replaceState(null, '', location.pathname);
      location.reload();
    });
    return;
  }

  // RESPOSTA SEM A FESTA (27/10/2026). Uma resposta "certa" sem os dados —
  // servidor reiniciando num deploy, por exemplo — desenhava uma tela vazia:
  // "Convite", "data a confirmar", "vale por mais e", e um botão de comprar
  // que levava a lugar nenhum. Uma formanda chegou a ela pelo e-mail de nomear
  // os convites. Sem nome de festa, não há o que mostrar: pede para tentar de novo.
  if (!evento || !evento.nome) {
    app.innerHTML = `
      <div class="entrar-caixa">
        ${marca()}
        <div class="cartao">
          <div class="kicker">Convite</div>
          <h1>Não abriu <span class="grifo">agora</span></h1>
          <p class="sub">A página da festa não carregou. Espere alguns segundos e tente de novo — o link continua valendo.</p>
          <button class="botao" id="tentar">Tentar de novo</button>
        </div>
        ${notaRodape()}
      </div>`;
    app.querySelector('#tentar').addEventListener('click', () => telaEventoPublico(token));
    return;
  }

  // O token fica guardado: é ele que reabre a compra depois do prazo, e o
  // adaptador o manda em toda a conversa da compra.
  try { sessionStorage.setItem('area-formando:liberacao', token); } catch { /* segue sem guardar */ }

  // O LINK DA PORTARIA ABRE OUTRA TELA (22/10/2026). É a equipe na porta, no
  // dia da festa, conferindo quem entra — nada a ver com comprar convite. O
  // tipo vem junto na resposta para não custar uma segunda ida ao servidor.
  if (evento.tipoDoLink === 'portaria') return telaPortaria(token, evento);

  const l = evento.local || {};
  const quando = evento.data ? dataLonga(evento.data) : 'data a confirmar';
  // A lista de nomes fica aberta até `nomearAte` (inclusive), no dia de Brasília.
  const hojeBr = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const podeNomear = !evento.convidadoDe && !!evento.nomearAte && hojeBr <= String(evento.nomearAte).slice(0, 10);
  // O PREÇO NÃO APARECE AQUI (21/10/2026).
  //
  // Esta tela mostrava o valor antes de saber quem está do outro lado, e isso
  // deu errado duas vezes: primeiro exibindo uma faixa ("R$ 1,00 a R$ 170,00")
  // que contava que o preço varia entre as turmas; depois "R$ 0,00", quando o
  // formato mudou no servidor e esta página ficou um dia atrás.
  //
  // O preço certo é o da TURMA de quem entrou, e isso só se sabe depois do
  // CPF. Então ele passa a aparecer só lá, uma vez só, vindo do servidor —
  // não há mais preço nenhum para esta tela errar.

  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(evento.rotulo || 'Convite')}</div>
        <h1>${escapar(evento.nome)}</h1>
        <p class="sub">
          ${escapar(quando)}${evento.hora ? ` · ${escapar(faixaDeHorario(evento.hora, evento.horaFim))}` : ''}
          ${evento.turmas && evento.turmas.length ? ` · ${escapar(evento.turmas.join(' + '))}` : ''}
        </p>

        <div class="dado"><span>Onde</span><b>${escapar(l.nome || 'a confirmar')}</b></div>
        ${l.endereco ? `<div class="dado"><span>Endereço</span><b>${escapar(l.endereco)}</b></div>` : ''}
        ${l.mapaUrl ? `<div class="dado"><span>Como chegar</span><a class="link-inline" href="${escapar(l.mapaUrl)}" target="_blank" rel="noopener">abrir no mapa</a></div>` : ''}

        ${evento.regrasEntrada ? `
          <div class="faixa" style="margin-top:12px"><div>
            <b>Para entrar:</b> ${escapar(evento.regrasEntrada)}
          </div></div>` : ''}

        ${/*
          OS DOIS PRAZOS, SEPARADOS (22/10/2026).

          São datas diferentes com consequências diferentes, e a tela mostrava
          uma só — o link "vale por mais X horas". Quem lê isso entende que
          tem tempo, deixa o nome do convidado para depois e perde a outra
          data: 31 dos 33 convites de 13/11 chegaram a uma semana do prazo
          sem nome nenhum.
        */''}
        ${evento.podeComprar !== false && (evento.compraAte || evento.nomearAte) ? `
          <div style="margin-top:12px">
            ${evento.compraAte ? `
              <div class="dado"><span>Comprar até</span><b>${escapar(dataDoInstante(evento.compraAte))}</b></div>` : ''}
            ${evento.nomearAte ? `
              <div class="dado"><span>Dizer quem usa cada convite até</span><b>${escapar(dataCurta(evento.nomearAte))}</b></div>` : ''}
          </div>` : ''}

        ${/*
          AS COMPRAS ENCERRARAM, O LINK CONTINUA (22/10/2026).

          O prazo do link passou a valer para a COMPRA, não para o endereço:
          quem comprou precisa abrir o mesmo link no dia da festa para mostrar
          o ingresso na porta. Então a tela muda de função em vez de morrer —
          o botão deixa de prometer uma compra que o servidor vai recusar.
        */''}
        ${/*
          UMA PORTA SÓ: ENTRAR (27/10/2026).

          Esta página teve, por algumas horas, dois botões antes do login —
          "Dizer quem usa meus convites" e "Comprar". Resolvia um problema
          real (quem vinha do e-mail de nomes não achava a tela) e criava
          outro: a página pergunta o que a pessoa quer ANTES de saber quem
          ela é, e portanto antes de saber se ela TEM convite. Quem não tinha
          nenhum via um botão de nomear que não levava a nada.

          Agora a página faz uma coisa só: mostra a festa e abre o login. A
          escolha vem depois, em `telaEscolherAcao`, já sabendo quantos
          convites a pessoa tem e quantos estão sem nome.

          O convidado de um link compartilhado segue direto para a compra:
          ele não é o formando, não tem convite para nomear e não faz login.
        */''}
        <button class="botao" id="entrar-evento" style="margin-top:14px">
          ${evento.convidadoDe ? 'Comprar o convite' : 'Entrar com meu CPF'}
        </button>

        <p class="rodape-nota" style="margin-top:10px">
          ${evento.convidadoDe
            ? `Este link foi compartilhado por <b>${escapar(evento.convidadoDe)}</b> e vale por mais
               ${escapar(horasLegiveis(evento.horasRestantes))}. O convite que você comprar fica no nome que você
               informar, como convidado de ${escapar(evento.convidadoDe)} — não é preciso CPF.
               <span class="faixa info" style="display:block;margin-top:10px"><b>Estes convites entram no contrato de ${escapar(evento.convidadoDe)}.</b>
               Assim que o pagamento confirmar, ${escapar(evento.convidadoDe)} recebe um e-mail com a compra e assina o aditivo.</span>`
            : evento.podeComprar === false
              ? `As compras para esta festa se encerraram${evento.compraAte ? ` em ${escapar(dataDoInstante(evento.compraAte))}` : ''}.
                 Entre com o seu CPF para ver os ingressos que já comprou e apresentá-los na entrada.`
              : podeNomear
                ? `Confirmamos o seu CPF com um código no WhatsApp. Depois você escolhe: dizer quem usa os
                   convites que já tem, ou comprar mais. Os nomes podem ser trocados até
                   ${escapar(dataCurta(evento.nomearAte))}.`
                : `Este link vale por mais ${escapar(horasLegiveis(evento.horasRestantes))} e foi liberado para você pela
                 equipe. Confirmamos o seu CPF com um código — o convite entra no seu contrato.`}
        </p>
      </div>
      ${notaRodape()}
    </div>`;

  // LINK COMPARTILHADO PELO FORMANDO: sem CPF (20/10/2026). O link já diz de
  // quem é o convite, e pedir o CPF de um terceiro não provaria nada — ele
  // não é o formando. Quem autoriza é quem compartilhou.
  app.querySelector('#entrar-evento').addEventListener('click', () => {
    compraEvento.destino = null;
    return evento.convidadoDe ? entrarComoConvidado(token, evento) : telaEventoCpf(token, evento);
  });
}

/** Entra pelo link que o formando compartilhou: o token basta. */
async function entrarComoConvidado(token, evento) {
  app.innerHTML = `<div class="entrar-caixa">${marca()}<div class="cartao"><div class="vazio">Abrindo a compra…</div></div></div>`;
  try {
    const r = await pedirEventoPublico(`/${encodeURIComponent(token)}/acesso-convidado`, { method: 'POST' });
    await entrarComToken(r.token, token, evento);
  } catch (e) {
    app.innerHTML = `
      <div class="entrar-caixa">${marca()}<div class="cartao">
        <h1>Não <span class="grifo">deu</span></h1>
        <p class="sub">${escapar(e.message)}</p>
        <button class="botao" id="voltar">Voltar</button>
      </div>${notaRodape()}</div>`;
    app.querySelector('#voltar').addEventListener('click', () => telaEventoPublico(token));
  }
}

/** O CPF, com a festa à vista para a pessoa saber onde está. */
function telaEventoCpf(token, evento, erro) {
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(evento.nome)}</div>
        <h1>Confirme seu <span class="grifo">CPF</span></h1>
        <p class="sub">Vamos mandar um código por WhatsApp ou e-mail. Depois de entrar, você escolhe o que fazer — e, se comprar, o convite entra no seu contrato, por isso precisamos ter certeza de que é você.</p>
        <form id="form-cpf" novalidate>
          <div class="campo">
            <label for="cpf">CPF</label>
            <input id="cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" value="${escapar(mascaraCpf(estado.cpf || ''))}" />
          </div>
          ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
          <button class="botao" type="submit">Receber código</button>
        </form>
        <button class="link-inline" id="voltar" style="margin-top:10px">voltar para a festa</button>
      </div>
      ${notaRodape()}
    </div>`;

  const campo = app.querySelector('#cpf');
  campo.addEventListener('input', () => { campo.value = mascaraCpf(campo.value); });
  app.querySelector('#voltar').addEventListener('click', () => telaEventoPublico(token));

  app.querySelector('#form-cpf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cpf = campo.value.replace(/\D/g, '');
    if (cpf.length !== 11) return telaEventoCpf(token, evento, 'Digite os 11 números do CPF.');
    estado.cpf = cpf;
    const botao = app.querySelector('button[type=submit]');
    botao.disabled = true;
    botao.textContent = 'Enviando…';
    try {
      const r = await pedirEventoPublico(`/${encodeURIComponent(token)}/auth/codigo`, {
        method: 'POST',
        body: JSON.stringify({ cpf }),
      });
      telaEventoCodigo(token, evento, r);
    } catch (err) {
      telaEventoCpf(token, evento, err.message);
    }
  });
}

/** O código, e a entrada direta na compra. */
function telaEventoCodigo(token, evento, envio, erro) {
  app.className = 'entrar';
  const destinos = [envio && envio.destinos && envio.destinos.whatsapp, envio && envio.destinos && envio.destinos.email].filter(Boolean);
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(evento.nome)}</div>
        <h1>Digite o <span class="grifo">código</span></h1>
        <p class="sub">${destinos.length ? `Enviado para ${escapar(destinos.join(' e '))}.` : 'Enviado para o seu contato cadastrado.'}</p>
        ${envio && envio.codigoDev ? `<div class="dev">Ambiente de teste — o código é <strong class="cpf">${escapar(envio.codigoDev)}</strong></div>` : ''}
        <form id="form-codigo" novalidate>
          <div class="campo">
            <label for="codigo">Código de 6 dígitos</label>
            <input id="codigo" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" />
          </div>
          ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
          ${/*
            "Entrar", e não "Entrar e comprar" (27/10/2026): desde que a
            escolha passou para depois do login, entrar não compromete com
            compra nenhuma — quem vem dizer um nome não está comprando nada.
          */''}
          <button class="botao" type="submit">Entrar</button>
        </form>
        <button class="link-inline" id="voltar" style="margin-top:10px">usar outro CPF</button>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#voltar').addEventListener('click', () => telaEventoCpf(token, evento));
  app.querySelector('#form-codigo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const codigo = app.querySelector('#codigo').value.replace(/\D/g, '');
    if (codigo.length !== 6) return telaEventoCodigo(token, evento, envio, 'O código tem 6 números.');
    const botao = app.querySelector('button[type=submit]');
    botao.disabled = true;
    botao.textContent = 'Entrando…';
    try {
      const r = await pedirEventoPublico(`/${encodeURIComponent(token)}/auth/verificar`, {
        method: 'POST',
        body: JSON.stringify({ cpf: estado.cpf, codigo }),
      });
      // Duas turmas do mesmo CPF nesta festa: ele escolhe qual.
      if (r.etapa === 'escolha') return telaEventoEscolha(token, evento, r.adesoes || []);
      await entrarComToken(r.token, token, evento);
    } catch (err) {
      telaEventoCodigo(token, evento, envio, err.message);
    }
  });
}

function telaEventoEscolha(token, evento, adesoes) {
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(evento.nome)}</div>
        <h1>Qual <span class="grifo">turma</span>?</h1>
        <p class="sub">Seu CPF aparece em mais de uma turma desta festa.</p>
        ${adesoes.map((a) => `
          <button class="botao secundario" data-adesao="${escapar(a.adesaoId)}" style="margin-bottom:8px">
            ${escapar(a.turma)} — ${escapar(a.nome)}
          </button>`).join('')}
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelectorAll('[data-adesao]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await pedirEventoPublico(`/${encodeURIComponent(token)}/auth/escolher`, {
        method: 'POST',
        body: JSON.stringify({ cpf: estado.cpf, adesaoId: b.dataset.adesao }),
      });
      await entrarComToken(r.token, token, evento);
    } catch (err) {
      avisar(err.message);
    }
  }));
}

/**
 * Entra e segue COMPRANDO NESTA PÁGINA — sem abrir o portal.
 *
 * O portal ainda não foi liberado para os alunos (decisão do Dani, 19/10), e o
 * link precisa funcionar antes disso. Então o acesso obtido aqui serve só para
 * as rotas da compra: nada de sessão guardada, nada de tela do portal. Quem
 * fechar a aba volta do começo, com o link, que é o comportamento certo para
 * uma página de ingresso.
 */
async function entrarComToken(acesso, tokenDoEvento, evento) {
  compraEvento.token = tokenDoEvento;
  compraEvento.acesso = acesso;
  compraEvento.evento = evento;

  compraEvento.festa = evento.festaChave;
  compraEvento.quantidade = 1;
  compraEvento.nomes = [];
  // Quem está comprando: o formando (entrou com CPF) ou alguém que recebeu o
  // link dele. Muda o que a tela oferece e o que ela pode pedir ao servidor.
  compraEvento.comoConvidado = !!evento.convidadoDe;
  compraEvento.convidadoDe = evento.convidadoDe || null;

  // O PREÇO VEM DO SERVIDOR, OU NÃO VEM (21/10/2026).
  //
  // Ele é o da TURMA de quem entrou, e só o servidor sabe disso. A página já
  // tentou adivinhar duas vezes e errou as duas: usando o menor preço da
  // festa (prometia R$ 1 e a fatura vinha R$ 170) e caindo para zero quando
  // o formato mudou do outro lado.
  //
  // Então não há mais palpite. Se a consulta falhar, `unitario` fica nulo e
  // a tela de compra diz que não conseguiu carregar, com um botão para
  // tentar de novo — melhor isso do que um número que pode estar errado numa
  // tela onde a pessoa vai decidir pagar.
  compraEvento.unitario = null;
  // POR QUE NÃO DÁ PARA COMPRAR (22/10/2026).
  //
  // O servidor já recusava com o motivo certo — "há parcela vencida em
  // aberto", "complete seus dados" — e esta página jogava a mensagem fora,
  // caindo na tela genérica de "não conseguimos confirmar o valor". Na festa
  // de 13/11 isso atinge 29 dos 66 formandos: eles entram, põem o CPF e
  // leem que o sistema falhou, quando o que falta é quitar um boleto.
  //
  // 400 é recusa com explicação; 500 e rede caída não são — essas continuam
  // na tela de "tente de novo", porque não há nada que a pessoa possa fazer.
  compraEvento.bloqueio = null;
  try {
    const previa = await pedirComAcesso(`/${encodeURIComponent(tokenDoEvento)}/simular`, {
      method: 'POST',
      body: JSON.stringify({ itens: [{ festa: evento.festaChave, quantidade: 1 }] }),
    });
    const linha = (previa.linhas || [])[0];
    if (linha && Number(linha.unitario) > 0) compraEvento.unitario = Number(linha.unitario);
  } catch (e) {
    if (e.status === 400 && e.message) compraEvento.bloqueio = e.message;
  }

  // O QUE ELE JÁ COMPROU NESTA FESTA (20/10/2026).
  //
  // Quem entra com o CPF pode já ter comprado — na semana passada, ou cinco
  // minutos atrás noutro aparelho. A página só oferecia comprar de novo, e a
  // pessoa não tinha como ver o ingresso que já tem nem conferir se a compra
  // ficou registrada. É a primeira pergunta de quem recebe o link e não
  // lembra se concluiu.
  //
  // Falhar aqui não impede a compra: a tela segue sem o bloco. E quem veio
  // pelo link compartilhado não vê este histórico — ele é do formando, e o
  // servidor recusa; nem se pede.
  compraEvento.jaComprados = [];
  compraEvento.meusConvites = null;
  if (!compraEvento.comoConvidado) {
    try {
      const feitas = await pedirComAcesso(`/${encodeURIComponent(tokenDoEvento)}/minhas-compras`);
      if (Array.isArray(feitas)) compraEvento.jaComprados = feitas;
    } catch (_) {
      /* sem o histórico a compra continua possível */
    }

    // OS CONVITES QUE ELE TEM, venham de onde vierem (22/10/2026).
    //
    // "Você já tem ingresso" lê as COMPRAS feitas aqui, e por isso aparecia
    // vazio para quem tem convite lançado na adesão pela equipe — 16
    // formandos e 30 convites só na festa de 13/11. Eles abriam o link e não
    // viam nada do que já tinham.
    //
    // Isto vem do contrato, não da compra: é a mesma conta do portal, e é o
    // que diz quantos nomes faltam.
    try {
      const festas = await pedirComAcesso(`/${encodeURIComponent(tokenDoEvento)}/meus-convites`);
      compraEvento.meusConvites = Array.isArray(festas) ? (festas[0] ?? null) : null;
    } catch (_) {
      /* sem isto a tela segue, só sem o bloco de nomear */
    }

    // FOI INCLUÍDA UMA A UMA NESTA FESTA? (27/10/2026)
    //
    // Quem veio de outra turma tem preço de convite próprio e paga à parte.
    // É isto que diz quanto custa o convite dela — a tela de compra de sempre
    // leria o preço do plano da turma dela, que é de outra festa.
    try {
      compraEvento.participacaoAvulsa = await pedirComAcesso(
        `/${encodeURIComponent(tokenDoEvento)}/minha-participacao`,
      );
    } catch (_) {
      compraEvento.participacaoAvulsa = null;
    }
  }

  // COMPRA ENCERRADA: a tela de escolher quantidade não tem o que oferecer.
  // Quem entra agora está atrás do que já comprou.
  compraEvento.destino = null;

  // DEPOIS DE ENTRAR, A ESCOLHA (27/10/2026).
  //
  // Antes a página perguntava o que a pessoa queria ANTES do login, quando
  // ainda não sabia se ela tinha convite. Agora pergunta aqui, sabendo
  // quantos ela tem e quantos estão sem nome — e só oferece o que de fato
  // leva a algum lugar: um botão que termina em recusa é pior do que
  // botão nenhum.
  //
  // Sem convite nenhum não há escolha a fazer: a pessoa veio comprar.
  const temConvite = Number(compraEvento.meusConvites?.convites ?? 0) > 0;
  const podeComprarAinda = compraEvento.evento?.podeComprar !== false && !trazOConviteQueJaTem();
  const podeNomearAinda = temConvite && compraEvento.meusConvites?.janela?.aberta !== false;

  if (temConvite && (podeComprarAinda || podeNomearAinda)) return telaEscolherAcao();
  if (!podeComprarAinda) return telaMeusIngressos();

  telaComprarIngresso();
}

/**
 * "O QUE VOCÊ QUER FAZER" — a primeira tela depois do login (27/10/2026).
 *
 * Só aparece para quem TEM convite nesta festa. Quem não tem cai direto na
 * compra, porque não existe escolha a oferecer.
 *
 * A ordem dos botões segue o que está pendente: se falta nome, nomear vem
 * primeiro e em destaque, porque é o que tem prazo e é o que a portaria vai
 * procurar na noite da festa. Com tudo nomeado, comprar sobe.
 */
/**
 * ELA TRAZ O CONVITE QUE JÁ TINHA (28/10/2026).
 *
 * A equipe pode incluir numa festa alguém de outra turma de dois jeitos: ela
 * compra o convite ali, com preço próprio, ou o convite que ela JÁ TEM passa
 * a valer nesta festa — foi o caso da festa da turma dela ter sido juntada a
 * esta. No segundo caso não há nada para comprar aqui: o convite dela é do
 * contrato da turma dela, e vender outro nesta porta criaria uma cobrança
 * fora daquele contrato. Então o botão de comprar não aparece — botão que
 * termina em recusa é pior do que botão nenhum.
 */
/** B9 (16/11/2026): quem é da turma nomeia no portal, não no link. */
function telaNomearNoPortal() {
  app.className = 'entrar';
  const portal = location.origin + location.pathname;
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento?.nome || '')}</div>
        <h1>Os nomes ficam na <span class="grifo">Área do Formando</span></h1>
        <p class="sub">Para dizer quem usa cada convite, entre na Área do Formando com o seu CPF e abra
          <b>Contrato e convites</b> › <b>Dizer quem vai usar</b>. Lá você vê todos os seus convites, de todas as festas.</p>
        <a class="botao" href="${escapar(portal)}" style="margin-top:14px;display:block;text-align:center;text-decoration:none">Abrir a Área do Formando</a>
        <button class="botao secundario" id="voltar-nomear-portal" style="margin-top:10px">Voltar</button>
      </div>
      ${notaRodape()}
    </div>`;
  app.querySelector('#voltar-nomear-portal').addEventListener('click', () => telaEscolherAcao());
}

function trazOConviteQueJaTem() {
  return compraEvento.participacaoAvulsa?.usaConviteDaAdesao === true;
}

function telaEscolherAcao() {
  const f = compraEvento.meusConvites || {};
  const quantos = Number(f.convites ?? 0);
  const comNome = (f.nomes || []).filter((n) => String(n?.nome ?? '').trim()).length;
  const faltam = Math.max(0, quantos - comNome);
  const podeComprarAinda = compraEvento.evento?.podeComprar !== false && !trazOConviteQueJaTem();
  const podeNomearAinda = f.janela?.aberta !== false;
  const fecha = f.janela?.fechaEm ? dataCurta(f.janela.fechaEm) : null;
  const jaTem = (compraEvento.jaComprados || []).length;

  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento.nome)}</div>
        <h1>Você tem <span class="grifo">${quantos} convite${quantos > 1 ? 's' : ''}</span></h1>
        <p class="sub">
          ${faltam
            ? `${faltam === quantos
                ? (quantos > 1 ? 'Nenhum deles tem' : 'Ele ainda não tem')
                : `${faltam} ${faltam > 1 ? 'ainda estão' : 'ainda está'} sem`} nome de quem vai usar.
               É esse nome que a portaria procura na lista, na noite da festa.`
            : `Todos já estão com nome. Dá para trocar${fecha ? ` até ${escapar(fecha)}` : ''}, se mudar o convidado.`}
        </p>

        ${podeNomearAinda ? `
          <button class="botao ${faltam ? '' : 'secundario'}" id="ir-nomear" style="margin-top:14px">
            ${faltam ? 'Dizer quem usa meus convites' : 'Trocar os nomes'}
          </button>` : ''}

        ${podeComprarAinda ? `
          <button class="botao ${faltam && podeNomearAinda ? 'secundario' : ''}" id="ir-comprar" style="margin-top:10px">
            Comprar mais convites
          </button>` : ''}

        ${jaTem ? `
          <button class="botao secundario" id="ir-ingressos" style="margin-top:10px">Ver meus ingressos</button>` : ''}

        ${/*
          O rodapé não repete a data quando o parágrafo de cima já a disse —
          com tudo nomeado, "Dá para trocar até 29/10" aparece lá em cima, e
          repetir aqui só faz a tela parecer insistente.
        */''}
        ${!podeNomearAinda || faltam ? `
          <p class="rodape-nota" style="margin-top:12px">
            ${!podeNomearAinda
              ? 'A lista de nomes desta festa já foi fechada com a produção. Para trocar algo, fale com a equipe.'
              : fecha
                ? `Os nomes podem ser escritos e trocados até ${escapar(fecha)}.`
                : 'Dá para voltar e trocar os nomes depois.'}
          </p>` : ''}
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#ir-nomear')?.addEventListener('click', () => telaNomearConvites());
  app.querySelector('#ir-comprar')?.addEventListener('click', () => telaComprarIngresso());
  app.querySelector('#ir-ingressos')?.addEventListener('click', () => telaMeusIngressos());
}

/**
 * Os ingressos que a pessoa já tem, quando a compra desta festa já encerrou.
 *
 * É a tela que o link passa a mostrar depois do prazo: o endereço continua
 * vivo justamente para isto — abrir no dia da festa e apresentar na porta.
 */
/**
 * EM QUE PÉ ESTÁ A COMPRA (22/10/2026).
 *
 * Três portas: pagar, assinar o aditivo, o sistema emitir. A página mostrava
 * só o fim — havia ingresso ou não havia nada —, e quem estava no meio do
 * caminho via a mesma tela de quem nunca comprou. Daí a conclusão natural de
 * que o dinheiro se perdeu, que foi a reclamação de 21/10.
 *
 * A trilha diz onde a compra está e, quando a vez é dele, o que fazer.
 */
function trilhaDaCompra(etapa) {
  const ordem = ['aguardando_pagamento', 'falta_assinar', 'processando', 'pronto'];
  const onde = Math.max(0, ordem.indexOf(etapa));
  const passo = (rotulo, i) =>
    `<span class="trilha-passo ${onde > i ? 'feito' : onde === i ? 'agora' : ''}">${rotulo}</span>`;
  return `<div class="trilha">${passo('pago', 0)}${passo('aditivo assinado', 1)}${passo('ingresso pronto', 2)}</div>`;
}

/**
 * Uma compra na lista, com a etapa dela.
 *
 * OS CÓDIGOS SÓ APARECEM QUANDO A COMPRA ESTÁ PRONTA. O servidor devolve, em
 * `ingressos`, os convites nomeados da festa inteira — não os desta compra.
 * Mostrá-los numa compra que ainda não terminou faria parecer resolvida uma
 * coisa que não está, e é justamente isso que esta tela veio desfazer.
 */
function blocoDaCompraDoEvento(c) {
  const pronta = c.etapa === 'pronto';
  return `
    <div class="ja-compra">
      <div class="ja-protocolo">Protocolo ${escapar(c.protocolo)}</div>
      ${trilhaDaCompra(c.etapa)}
      ${pronta
        ? (c.ingressos || []).map((i) => `
            <div class="ja-ingresso">
              <span>${escapar(i.convidado || 'sem nome')}</span>
              <code>${escapar(i.codigo || '')}</code>
            </div>`).join('')
        : ''}
      ${c.etapa === 'falta_assinar' && c.assinaturaUrl ? `
        <a class="link-inline" href="${escapar(c.assinaturaUrl)}" target="_blank" rel="noopener">assinar o aditivo agora</a>`
        : ''}
      ${c.etapa === 'processando' ? `
        <p class="rodape-nota">Assinado. O ingresso aparece aqui em alguns minutos.</p>` : ''}
      ${c.etapa === 'aguardando_pagamento' ? `
        <p class="rodape-nota">Assim que o pagamento for confirmado, seguimos para a assinatura.</p>` : ''}
      <button type="button" class="link-inline" data-ver="${escapar(c.compraId || '')}">
        ${pronta ? 'ver, enviar e baixar o ingresso' : 'acompanhar esta compra'}
      </button>
    </div>`;
}

function telaMeusIngressos() {
  const tem = (compraEvento.jaComprados || []).length;
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento.nome)}</div>
        <h1>${tem ? 'Seus <span class="grifo">ingressos</span>' : 'Compras <span class="grifo">encerradas</span>'}</h1>
        <p class="sub">
          ${tem
            ? 'Apresente na entrada, impresso ou na tela do celular.'
            : 'As compras para esta festa já se encerraram e você não tem ingresso comprado por aqui. Fale com a equipe da sua formatura.'}
        </p>

        ${(compraEvento.jaComprados || []).map(blocoDaCompraDoEvento).join('')}
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelectorAll('[data-ver]').forEach((b) => {
    b.addEventListener('click', () => telaIngressoDoEvento(b.getAttribute('data-ver')));
  });
}

/* ───────────────────────────────────────────────────────────────────────────
   A COMPRA NA PRÓPRIA PÁGINA DO EVENTO (19/10/2026)

   O formando NÃO entra no portal aqui (pedido do Dani): o portal ainda não foi
   liberado para os alunos, e o link precisa funcionar antes disso. Então a
   compra inteira acontece nesta página — quantidade, nomes, pagamento,
   aditivo e ingresso —, usando as mesmas rotas e o mesmo contrato de sempre.

   A ORDEM É A DE UM SITE DE INGRESSO: escolher quantos, dizer quem usa cada
   um, pagar, assinar, receber o ingresso. Os nomes vêm ANTES do pagamento de
   propósito: o link é mandado perto da festa, quando a operação já precisa
   saber quem entra, e pedir depois de cobrar seria deixar a equipe correndo
   atrás de nome com o dinheiro já na conta.
   ────────────────────────────────────────────────────────────────────────── */

/** O estado da compra nesta página. Vive só aqui; sair da página o descarta. */
const compraEvento = {
  token: null,
  acesso: null,
  evento: null,
  festa: null,
  unitario: 0,
  quantidade: 1,
  forma: 'pix',
  parcelas: 1,
  nomes: [],
  /** Comprovantes das compras já concluídas desta festa. */
  jaComprados: [],
  /** 'nomear' quando entrou pelo botão "Dizer quem usa meus convites". */
  destino: null,
  /**
   * Preenchido quando a pessoa foi incluída NESTA festa vindo de outra turma
   * (27/10/2026): traz o preço do convite dela, que é próprio. Null = ela
   * participa pela turma, como todo mundo.
   */
  participacaoAvulsa: null,
  /** O rascunho da compra avulsa: quantidade, forma e a conta do servidor. */
  avulso: null,
};

async function pedirComAcesso(caminho, opcoes = {}) {
  const base = baseEventoPublico();
  const r = await fetch(`${base}${caminho}`, {
    method: opcoes.method || 'GET',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${compraEvento.acesso}`,
    },
    ...(opcoes.body ? { body: opcoes.body } : {}),
  });
  const envelope = await r.json().catch(() => ({}));
  if (!r.ok) {
    const erro = new Error(envelope.message || 'Não foi possível agora.');
    erro.status = r.status;
    throw erro;
  }
  return envelope.data ?? envelope;
}

/**
 * O servidor não disse quanto custa.
 *
 * Acontece com a rede do salão, um cold start ou a conta da turma ainda sem
 * preço cadastrado. Em qualquer um dos casos a resposta honesta é a mesma:
 * não dá para comprar agora, e não é culpa de quem está do outro lado.
 */
function telaPrecoIndisponivel() {
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento?.nome ?? 'Convite')}</div>
        <h1>Não <span class="grifo">carregou</span></h1>
        <p class="sub">
          Não conseguimos confirmar o valor do convite da sua turma agora. Tente de novo em instantes — se continuar,
          fale com a equipe da sua formatura.
        </p>
        <button class="botao" id="tentar">Tentar de novo</button>
      </div>
      ${notaRodape()}
    </div>`;
  app.querySelector('#tentar').addEventListener('click', () =>
    entrarComToken(compraEvento.acesso, compraEvento.token, compraEvento.evento),
  );
}

/**
 * NÃO DÁ PARA COMPRAR — E O MOTIVO (22/10/2026).
 *
 * Quase sempre é parcela vencida (cláusula 8.1 do contrato): 29 dos 66
 * formandos de 13/11 estão nessa situação. A outra causa é cadastro
 * incompleto. Os dois têm solução, e nenhum dos dois é "tente de novo".
 *
 * O QUE ESTA TELA NÃO FAZ é fechar a porta inteira. Quem não pode comprar
 * ainda pode ter convite do pacote, convite já comprado e nome para
 * informar — travar isso junto puniria duas vezes pela mesma dívida.
 */
function telaCompraBloqueada() {
  const temConvites = !!(compraEvento.meusConvites && compraEvento.meusConvites.convites > 0);
  const temIngressos = (compraEvento.jaComprados || []).length > 0;

  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento?.nome ?? 'Convite')}</div>
        <h1>Compra <span class="grifo">em espera</span></h1>
        <p class="sub">${escapar(compraEvento.bloqueio)}</p>

        <div class="faixa alerta" style="margin-top:12px"><div>
          Assim que estiver regularizado, a compra de convites libera sozinha nesta mesma página —
          não precisa pedir nada à equipe.
        </div></div>

        ${temConvites ? `
          <button class="botao" id="nomear" style="margin-top:14px">
            ${compraEvento.meusConvites.faltam > 0 ? 'Dizer quem usa meus convites' : 'Ver e mudar os nomes'}
          </button>` : ''}
        ${temIngressos ? `
          <button class="botao ${temConvites ? 'secundario' : ''}" id="ver-ingressos" style="margin-top:10px">
            Ver meus ingressos
          </button>` : ''}
        ${/*
          SEM BOTÃO DE WHATSAPP (decisão do Dani, 22/10/2026).

          A tela diz o que está pendendo e sai do caminho. Quem está em
          atraso já tem o canal da equipe — e um botão aqui transformaria o
          aviso num convite a negociar boleto por esta porta, que não é o
          lugar: esta página vende convite.
        */''}
        <p class="rodape-nota" style="margin-top:14px">
          ${temConvites || temIngressos
            ? 'Os convites que você já tem continuam valendo, e os nomes podem ser informados aqui.'
            : 'A equipe da sua formatura resolve a 2ª via do boleto.'}
        </p>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#nomear')?.addEventListener('click', () => telaNomearConvites());
  app.querySelector('#ver-ingressos')?.addEventListener('click', () => telaMeusIngressos());
}

/** Depois do login: escolher quantos convites e como pagar. */
/**
 * A COMPRA DE QUEM ENTROU AVULSA (27/10/2026).
 *
 * Ela é de outra turma e foi incluída nesta festa uma a uma. O convite dela
 * tem preço próprio e é pago À PARTE — Pix ou cartão, agora —, porque o
 * contrato dela é com a turma dela, e esta festa não é a daquele contrato.
 *
 * Por isso a tela é outra: a de sempre soma o convite na adesão e dilui nas
 * parcelas, o que aqui mandaria o convite para a festa errada e cobraria num
 * contrato que não cobre esta noite.
 */
function telaComprarAvulso(erro) {
  const e = compraEvento.evento;
  const f = compraEvento.meusConvites || {};
  const estadoCompra = compraEvento.avulso || (compraEvento.avulso = { qtd: 1, forma: 'pix', parcelas: 1, conta: null });

  const unitario = Number(compraEvento.participacaoAvulsa?.valorConvite ?? 0);

  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(e.nome)}</div>
        <h1>Comprar <span class="grifo">convite</span></h1>
        <p class="sub">
          Você foi incluída nesta festa pela equipe. O convite custa <b>${brl(unitario)}</b> e é pago agora,
          separado das suas parcelas — ele não entra no contrato da sua turma.
        </p>

        ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}

        <div class="campo">
          <label for="qtd-avulso">Quantos convites</label>
          <input id="qtd-avulso" inputmode="numeric" value="${estadoCompra.qtd}" />
        </div>

        ${/* O mesmo desenho da compra de sempre: a pessoa já viu essa caixa. */''}
        <div class="secao-titulo">Como pagar</div>
        <div class="formas-pag" id="formas-avulso">
          <div class="forma-opcao ${estadoCompra.forma === 'pix' ? 'ativo' : ''}">
            <button type="button" data-forma="pix" class="${estadoCompra.forma === 'pix' ? 'ativo' : ''}">Pix</button>
          </div>
          <div class="forma-opcao ${estadoCompra.forma === 'cartao' ? 'ativo' : ''}">
            <button type="button" data-forma="cartao" class="${estadoCompra.forma === 'cartao' ? 'ativo' : ''}">Cartão de crédito</button>
          </div>
        </div>

        ${estadoCompra.forma === 'cartao' ? `
          <div class="campo">
            <label for="parc-avulso">Em quantas vezes</label>
            <select id="parc-avulso">
              ${/* Dez, não doze: MAX_PARCELAS_CARTAO é 10 e o servidor recusa acima
                    disso. Oferecer 11x e 12x era entregar a recusa no fim. */''}
              ${[1,2,3,4,5,6,7,8,9,10].map((n) => `
                <option value="${n}" ${n === estadoCompra.parcelas ? 'selected' : ''}>${n}x</option>`).join('')}
            </select>
          </div>` : ''}

        <div class="dados" style="margin-top:12px">
          <div class="dado"><span>Convites</span><b>${estadoCompra.qtd} × ${brl(unitario)}</b></div>
          ${estadoCompra.conta ? `
            <div class="dado"><span>Total</span><b>${brl(estadoCompra.conta.valorCobrado)}</b></div>
            ${estadoCompra.forma === 'cartao' && estadoCompra.conta.valorCobrado > estadoCompra.conta.valorConvites ? `
              <div class="dado"><span>Convites sem a taxa do cartão</span><b>${brl(estadoCompra.conta.valorConvites)}</b></div>` : ''}
          ` : ''}
        </div>

        ${/* "LI E ACEITO" (B7, 16/11/2026): esta compra não tem aditivo, então
              as regras são aceitas aqui. O servidor recusa sem o aceite. */''}
        <label class="aceite-avulso" style="display:flex;gap:10px;align-items:flex-start;margin-top:14px;font-size:14px">
          <input type="checkbox" id="aceite-avulso" ${estadoCompra.aceite ? 'checked' : ''} style="margin-top:3px" />
          <span>Li e aceito: o convite pago <b>não tem devolução</b>, e os nomes de quem usa podem ser trocados
            até <b>15 dias antes da festa</b>. Depois disso, só com a equipe.</span>
        </label>

        <button class="botao" id="pagar-avulso" style="margin-top:14px">
          ${estadoCompra.forma === 'pix' ? 'Gerar o Pix' : 'Abrir o pagamento no cartão'}
        </button>
        <button class="botao secundario" id="voltar-avulso" style="margin-top:10px">Voltar</button>

        <p class="rodape-nota" style="margin-top:10px">
          O convite só é liberado depois do pagamento confirmado. Assim que entrar, você volta aqui para
          dizer quem usa cada um.
        </p>
      </div>
      ${notaRodape()}
    </div>`;

  const lerQtd = () => {
    const n = parseInt(app.querySelector('#qtd-avulso').value, 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  };

  // A conta vem do servidor, e não de uma multiplicação na tela: a taxa do
  // cartão é regra da casa e muda sem a página saber.
  const recalcular = async () => {
    estadoCompra.qtd = lerQtd();
    try {
      estadoCompra.conta = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/avulso/simular`, {
        method: 'POST',
        body: JSON.stringify({ quantidade: estadoCompra.qtd, forma: estadoCompra.forma, parcelas: estadoCompra.parcelas }),
      });
      telaComprarAvulso();
    } catch (err) {
      telaComprarAvulso(err.message);
    }
  };

  app.querySelector('#qtd-avulso').addEventListener('change', recalcular);
  app.querySelectorAll('#formas-avulso [data-forma]').forEach((b) =>
    b.addEventListener('click', () => {
      estadoCompra.forma = b.dataset.forma;
      estadoCompra.parcelas = 1;
      recalcular();
    }),
  );
  app.querySelector('#parc-avulso')?.addEventListener('change', (ev) => {
    estadoCompra.parcelas = parseInt(ev.target.value, 10) || 1;
    recalcular();
  });

  app.querySelector('#voltar-avulso').addEventListener('click', () => voltarDaNomeacao());
  app.querySelector('#aceite-avulso').addEventListener('change', (ev) => { estadoCompra.aceite = ev.target.checked; });

  app.querySelector('#pagar-avulso').addEventListener('click', async () => {
    if (!estadoCompra.aceite) return telaComprarAvulso('Para comprar, marque que leu e aceita as regras do convite.');
    const botao = app.querySelector('#pagar-avulso');
    botao.disabled = true;
    botao.textContent = 'Abrindo…';
    try {
      estadoCompra.qtd = lerQtd();
      const cobranca = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/avulso/comprar`, {
        method: 'POST',
        body: JSON.stringify({ quantidade: estadoCompra.qtd, forma: estadoCompra.forma, parcelas: estadoCompra.parcelas, aceite: true }),
      });
      telaPagarAvulso(cobranca);
    } catch (err) {
      telaComprarAvulso(err.message);
    }
  });
}

/** O Pix para copiar, ou o link do cartão. */
function telaPagarAvulso(cobranca) {
  app.className = 'entrar';
  const ehPix = cobranca.forma === 'pix';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento.nome)}</div>
        <h1>${ehPix ? 'Pague o <span class="grifo">Pix</span>' : 'Pagamento no <span class="grifo">cartão</span>'}</h1>
        <p class="sub">
          ${cobranca.quantidade} convite(s) · <b>${brl(cobranca.valorCobrado)}</b>${
            !ehPix && cobranca.parcelas > 1 ? ` em ${cobranca.parcelas}x` : ''
          }
        </p>

        ${ehPix ? `
          ${cobranca.copiaECola ? `
            <div class="campo">
              <label for="pix-cc">Pix copia e cola</label>
              <textarea id="pix-cc" rows="4" readonly>${escapar(cobranca.copiaECola)}</textarea>
            </div>
            <button class="botao" id="copiar-pix">Copiar o código</button>
          ` : '<p class="erro">O código do Pix não veio. Tente de novo em instantes.</p>'}
        ` : `
          ${cobranca.url ? `
            <a class="botao" href="${escapar(cobranca.url)}" target="_blank" rel="noopener noreferrer">Abrir o pagamento</a>
          ` : '<p class="erro">O link do cartão não veio. Tente de novo em instantes.</p>'}
        `}

        <button class="botao secundario" id="ja-paguei" style="margin-top:10px">Já paguei</button>

        <p class="rodape-nota" style="margin-top:10px">
          O convite entra na sua lista assim que o pagamento for confirmado — costuma levar alguns minutos.
          Você pode fechar esta página; é só voltar pelo mesmo link.
        </p>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#copiar-pix')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(cobranca.copiaECola);
      avisar('Código copiado');
    } catch (_) {
      app.querySelector('#pix-cc').select();
    }
  });

  // Recarrega do servidor: se o webhook já passou, os convites aparecem.
  app.querySelector('#ja-paguei').addEventListener('click', async () => {
    try {
      const festas = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/meus-convites`);
      compraEvento.meusConvites = Array.isArray(festas) ? (festas[0] ?? compraEvento.meusConvites) : compraEvento.meusConvites;
    } catch (_) {
      /* sem isto a tela segue */
    }
    if (Number(compraEvento.meusConvites?.convites ?? 0) > 0) return telaEscolherAcao();
    avisar('O pagamento ainda não foi confirmado');
  });
}

function telaComprarIngresso(erro) {
  // Quem entrou avulsa compra por outra porta — preço próprio, pago à parte.
  if (compraEvento.meusConvites?.avulso) return telaComprarAvulso(erro);

  const e = compraEvento.evento;

  // SEM PREÇO NÃO SE COMPRA (21/10/2026). `unitario` nulo quer dizer que o
  // servidor não respondeu quanto custa o convite da turma dele. Seguir com
  // zero mostraria "R$ 0,00 cada" numa tela onde a pessoa decide pagar.
  //
  // E quando ele disse POR QUE não respondeu, é isso que a pessoa precisa
  // ler — não "tente de novo", que não resolve um boleto vencido.
  if (compraEvento.unitario == null) {
    return compraEvento.bloqueio ? telaCompraBloqueada() : telaPrecoIndisponivel();
  }

  const total = compraEvento.unitario * compraEvento.quantidade;
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(e.nome)}</div>
        <h1>Quantos <span class="grifo">convites</span>?</h1>
        <p class="sub">
          ${escapar(e.data ? dataLonga(e.data) : 'data a confirmar')}${e.hora ? ` · ${escapar(String(e.hora).slice(0, 5))}` : ''}
          ${e.local?.nome ? ` · ${escapar(e.local.nome)}` : ''}
        </p>

        ${/*
          OS CONVITES QUE ELE TEM, com os nomes que faltam (22/10/2026).

          Vem do contrato, não da compra: quem teve o convite lançado na
          adesão pela equipe não aparecia em lugar nenhum desta tela, e não
          tinha como informar quem usa cada um.
        */''}
        ${compraEvento.meusConvites && compraEvento.meusConvites.convites > 0 ? `
          <div class="ja-comprados">
            <div class="ja-titulo">Seus convites nesta festa</div>
            <div class="convites-conta">
              <b>${compraEvento.meusConvites.convites}</b> convite(s)
              ${compraEvento.meusConvites.faltam > 0
                ? `· <span class="falta-nome">${compraEvento.meusConvites.faltam} sem nome</span>`
                : '· todos nomeados'}
            </div>
            ${(compraEvento.meusConvites.nomes || []).length ? `
              <div class="convites-nomes">
                ${compraEvento.meusConvites.nomes.map((n) => `<div class="ja-ingresso"><span>${escapar(n.nome)}</span></div>`).join('')}
              </div>` : ''}
            <button type="button" class="botao secundario" id="nomear" style="margin-top:10px">
              ${compraEvento.meusConvites.faltam > 0 ? 'Dizer quem usa cada convite' : 'Mudar os nomes'}
            </button>
            ${compraEvento.meusConvites.janela && compraEvento.meusConvites.janela.fechaEm ? `
              <p class="rodape-nota" style="margin-top:8px">
                A lista fecha em ${escapar(dataCurta(compraEvento.meusConvites.janela.fechaEm))}, quando a equipe
                fecha o número com a portaria.
              </p>` : ''}
          </div>
        ` : ''}

        ${(compraEvento.jaComprados || []).length ? `
          <div class="ja-comprados">
            <div class="ja-titulo">Ingressos comprados por aqui</div>
            ${compraEvento.jaComprados.map(blocoDaCompraDoEvento).join('')}
          </div>
        ` : ''}

        <div class="convite-item">
          <div class="convite-cab">
            <div>
              <b>Convite avulso</b>
              <span class="convite-sub">${escapar(brl(compraEvento.unitario))} cada</span>
            </div>
            <div class="passo">
              <button type="button" class="passo-btn" id="menos" aria-label="Menos um">−</button>
              <span class="passo-qtd">${compraEvento.quantidade}</span>
              <button type="button" class="passo-btn" id="mais" aria-label="Mais um">+</button>
            </div>
          </div>
          <div class="convite-linha-valor">
            <span>${compraEvento.quantidade} × ${escapar(brl(compraEvento.unitario))}</span>
            <b class="destaque-valor">${escapar(brl(total))}</b>
          </div>
        </div>

        <div class="secao-titulo">Como pagar</div>
        <div class="festas-escolha">
          <button type="button" class="festa-chip ${compraEvento.forma === 'pix' ? 'ativo' : ''}" data-forma="pix">
            <span class="nome">Pix</span><span class="preco">sem taxa</span>
          </button>
          <button type="button" class="festa-chip ${compraEvento.forma === 'cartao' ? 'ativo' : ''}" data-forma="cartao">
            <span class="nome">Cartão</span><span class="preco">até 10x</span>
          </button>
        </div>

        ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
        <button class="botao" id="seguir" style="margin-top:14px">Continuar</button>

        ${compraEvento.comoConvidado ? '' : `
          <button class="botao secundario" id="compartilhar" style="margin-top:10px">Outra pessoa vai pagar</button>
        `}

        <p class="rodape-nota" style="margin-top:10px">
          ${compraEvento.comoConvidado
            ? `<b>Estes convites entram no contrato de ${escapar(compraEvento.convidadoDe || '')}.</b> Assim que o pagamento confirmar, ${escapar(compraEvento.convidadoDe || '')} recebe um e-mail com a compra e assina o aditivo.`
            : 'No Pix você paga o valor dos convites, sem acréscimo. No cartão, a operadora cobra taxa e juros, que aparecem antes de você confirmar.'}
        </p>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelectorAll('[data-ver]').forEach((b) => {
    b.addEventListener('click', () => telaIngressoDoEvento(b.getAttribute('data-ver')));
  });

  app.querySelector('#compartilhar')?.addEventListener('click', () => telaCompartilhar());
  app.querySelector('#nomear')?.addEventListener('click', () => telaNomearConvites());

  app.querySelector('#menos').addEventListener('click', () => {
    if (compraEvento.quantidade > 1) compraEvento.quantidade--;
    telaComprarIngresso();
  });
  app.querySelector('#mais').addEventListener('click', () => {
    if (compraEvento.quantidade < 20) compraEvento.quantidade++;
    telaComprarIngresso();
  });
  app.querySelectorAll('[data-forma]').forEach((b) =>
    b.addEventListener('click', () => {
      compraEvento.forma = b.dataset.forma;
      telaComprarIngresso();
    }),
  );
  app.querySelector('#seguir').addEventListener('click', () => telaNomesDosIngressos());
}

/**
 * QUEM USA CADA CONVITE (22/10/2026).
 *
 * Antes isto só existia dentro da compra pela página (os nomes vão junto) e
 * no portal completo, que não foi liberado aos alunos. Quem teve o convite
 * lançado na adesão pela equipe não tinha como informar os nomes de jeito
 * nenhum — eles chegariam por WhatsApp, um a um, para alguém digitar.
 *
 * A lista é gravada INTEIRA, como no portal: a tela manda os campos todos, e
 * o servidor troca a lista da festa. Um "só o que mudou" teria de adivinhar
 * qual campo é qual convite, e o formando reordena os nomes o tempo todo.
 *
 * Campo em branco não vira convidado sem nome: ele simplesmente fica para
 * depois, e a tela diz quantos faltam.
 */
/**
 * Onde a tela de nomes termina: na escolha, quando ela existe.
 *
 * Quem tem convite voltou para o balcão; quem não tem nunca chegou aqui pela
 * escolha e cai na compra, como antes.
 */
function voltarDaNomeacao() {
  const temConvite = Number(compraEvento.meusConvites?.convites ?? 0) > 0;
  if (temConvite) return telaEscolherAcao();
  return telaComprarIngresso();
}

function telaNomearConvites(erro) {
  const f = compraEvento.meusConvites;
  if (!f) return telaComprarIngresso();
  // A NOMEAÇÃO É NO PORTAL (B9, 16/11/2026). O formando da turma diz quem usa
  // cada convite na Área do Formando, em "Contrato e convites"; o link fica só
  // para comprar depois do prazo. Fica aqui só quem entrou nesta festa vindo
  // de outra turma: o convite dele é deste evento e não aparece no portal da
  // turma dele.
  if (!compraEvento.participacaoAvulsa) return telaNomearNoPortal();

  const quantos = f.convites;
  const atuais = (f.nomes || []).map((n) => ({ nome: n.nome ?? '', documento: n.documento ?? '' }));
  while (atuais.length < quantos) atuais.push({ nome: '', documento: '' });

  // O PRAZO NA TELA, NÃO NO FIM DO FORMULÁRIO (22/10/2026).
  //
  // Trocar um nome já dado sempre foi permitido até o prazo — e é normal
  // trocar de convidado em três semanas. Mas a tela não dizia até quando, e
  // depois da data ela ainda oferecia os campos: a pessoa digitava tudo,
  // apertava Salvar e só então ouvia "a lista fechou". Agora o aviso vem
  // antes, e passado o prazo o formulário não aparece — quem precisa trocar
  // algo fala com a equipe, que pode mexer a qualquer momento.
  const janela = f.janela || { aberta: true };
  const fecha = janela.fechaEm ? dataCurta(janela.fechaEm) : null;

  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento.nome)}</div>
        <h1>Quem usa cada <span class="grifo">convite</span></h1>
        <p class="sub">
          ${janela.aberta
            ? `Você tem ${quantos} convite(s) nesta festa. Escreva o nome de quem vai usar cada um — é por ele que a
               portaria deixa entrar. Pode deixar em branco e voltar depois.`
            : 'A lista desta festa já foi fechada com a produção.'}
        </p>

        ${!janela.aberta ? `
          <div class="faixa alerta"><div>
            ${escapar(janela.motivo || 'A lista já fechou.')}
          </div></div>
          ${(f.nomes || []).length ? `
            <div class="ja-comprados" style="margin-top:12px">
              <div class="ja-titulo">Os nomes que estão na portaria</div>
              ${(f.nomes || []).map((n) => `
                <div class="ja-ingresso">
                  <span>${escapar(n.nome)}</span>
                  ${n.documento ? `<code>${escapar(n.documento)}</code>` : ''}
                </div>`).join('')}
            </div>` : ''}
          <button class="botao" id="voltar" style="margin-top:14px">Voltar</button>
        ` : ''}

        ${janela.aberta ? `
        ${fecha ? `
          <div class="faixa"><div>
            Dá para mudar os nomes até <b>${escapar(fecha)}</b>. Depois disso a lista já foi para a portaria e
            qualquer troca passa a ser com a equipe.
          </div></div>` : ''}

        <form id="form-nomes" novalidate>
          ${atuais.map((n, i) => `
            <div class="campo">
              <label for="n${i}">Convite ${i + 1}</label>
              <input id="n${i}" data-nome="${i}" autocomplete="off" placeholder="nome completo"
                     value="${escapar(n.nome)}" />
              <input id="d${i}" data-doc="${i}" autocomplete="off" placeholder="documento (opcional)"
                     value="${escapar(n.documento)}" style="margin-top:6px" />
            </div>`).join('')}
          ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
          <button class="botao" type="submit">Salvar a lista</button>
        </form>
        <button class="botao secundario" id="voltar" style="margin-top:10px">Voltar</button>
        ` : ''}
      </div>
      ${notaRodape()}
    </div>`;

  // Voltar para onde se veio: desde 27/10 a primeira tela depois do login é a
  // escolha, não a compra. Mandar para a compra quem só queria conferir um
  // nome é oferecer gasto a quem não pediu.
  app.querySelector('#voltar').addEventListener('click', () => voltarDaNomeacao());

  app.querySelector('#form-nomes')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nomes = [];
    for (let i = 0; i < quantos; i++) {
      const nome = app.querySelector(`[data-nome="${i}"]`).value.trim();
      if (!nome) continue;
      nomes.push({ nome, documento: app.querySelector(`[data-doc="${i}"]`).value.trim() || null });
    }

    const botao = app.querySelector('button[type=submit]');
    botao.disabled = true;
    botao.textContent = 'Salvando…';
    try {
      const festas = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/meus-convites`, {
        method: 'PUT',
        body: JSON.stringify({ nomes }),
      });
      compraEvento.meusConvites = Array.isArray(festas) ? (festas[0] ?? compraEvento.meusConvites) : compraEvento.meusConvites;
      avisar(nomes.length ? 'Lista salva' : 'Lista limpa');
      voltarDaNomeacao();
    } catch (e) {
      telaNomearConvites(e.message);
    }
  });
}

/**
 * O LINK PARA OUTRA PESSOA PAGAR (20/10/2026).
 *
 * Pedido do Dani: o formando quer que a mãe, o namorado ou o amigo pague o
 * convite. Sem isto ele teria de passar o CPF e o código do WhatsApp — que é
 * exatamente o que a trava de acesso existe para impedir.
 *
 * O endereço que sai daqui já sabe de quem é o convite: quem abrir compra
 * sem CPF nenhum, e o convite entra como DELE. Vale o mesmo tempo que o link
 * da equipe, e apertar de novo devolve o mesmo endereço em vez de espalhar
 * mais um.
 */
async function telaCompartilhar() {
  app.innerHTML = `<div class="entrar-caixa">${marca()}<div class="cartao"><div class="vazio">Preparando o link…</div></div></div>`;

  let r;
  try {
    r = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/compartilhar`, { method: 'POST' });
  } catch (e) {
    return telaComprarIngresso(e.message);
  }

  const texto = `Oi! Pode comprar meu convite para ${compraEvento.evento.nome}? É só abrir: ${r.url}`;

  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento.nome)}</div>
        <h1>Outra pessoa <span class="grifo">paga</span></h1>
        <p class="sub">
          Mande este link para quem vai pagar. Quem abrir compra sem precisar do seu CPF, e o convite entra como seu —
          com o nome que a pessoa informar.
        </p>

        <div class="campo">
          <label for="url">O link</label>
          <textarea id="url" class="pix-codigo" readonly rows="3">${escapar(r.url)}</textarea>
        </div>

        <button class="botao" id="copiar">Copiar o link</button>
        <a class="botao secundario" style="margin-top:10px" id="whats"
           href="https://wa.me/?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener">Mandar no WhatsApp</a>
        <button class="botao secundario" id="voltar" style="margin-top:10px">Voltar</button>

        <p class="rodape-nota" style="margin-top:12px">
          O link vale por mais ${escapar(horasLegiveis(r.horasRestantes))} — o mesmo prazo que a equipe liberou.
          Depois disso ele para de abrir. Você continua podendo comprar por aqui.
        </p>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#copiar').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(r.url);
      avisar('Link copiado');
    } catch {
      avisar('Copie o link da caixa acima');
    }
  });
  app.querySelector('#voltar').addEventListener('click', () => telaComprarIngresso());
}

/**
 * Os nomes, um por ingresso — obrigatórios.
 *
 * Quem recebeu este link está comprando perto da festa, e a portaria precisa
 * da lista fechada. Pedir aqui, e não depois, é o que impede a compra paga sem
 * nome — que vira trabalho manual para a equipe na véspera.
 */
function telaNomesDosIngressos(erro) {
  const n = compraEvento.quantidade;
  while (compraEvento.nomes.length < n) compraEvento.nomes.push({ nome: '', documento: '', telefone: '' });
  compraEvento.nomes = compraEvento.nomes.slice(0, n);

  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento.nome)}</div>
        <h1>Quem vai <span class="grifo">usar</span>?</h1>
        <p class="sub">Um nome por convite. A portaria confere pelo nome e pelo documento, então escreva como está no documento.</p>

        ${compraEvento.nomes.map((c, i) => `
          <div class="convite-item">
            <div class="secao-titulo" style="margin-top:0">Convite ${i + 1}</div>
            <div class="campo">
              <label for="nome-${i}">Nome completo</label>
              <input id="nome-${i}" data-campo="nome" data-i="${i}" value="${escapar(c.nome)}" autocomplete="off" />
            </div>
            <div class="campo">
              <label for="doc-${i}">Documento (opcional)</label>
              <input id="doc-${i}" data-campo="documento" data-i="${i}" value="${escapar(c.documento)}" autocomplete="off" />
            </div>
            <div class="campo">
              <label for="tel-${i}">Telefone (opcional)</label>
              <input id="tel-${i}" data-campo="telefone" data-i="${i}" value="${escapar(c.telefone)}" inputmode="numeric" autocomplete="off" />
            </div>
          </div>`).join('')}

        ${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}
        <button class="botao" id="pagar">Ir para o pagamento</button>
        <button class="link-inline" id="voltar" style="margin-top:10px">voltar</button>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelectorAll('[data-campo]').forEach((campo) =>
    campo.addEventListener('input', () => {
      compraEvento.nomes[Number(campo.dataset.i)][campo.dataset.campo] = campo.value;
    }),
  );
  app.querySelector('#voltar').addEventListener('click', () => telaComprarIngresso());
  app.querySelector('#pagar').addEventListener('click', async () => {
    const faltando = compraEvento.nomes.filter((c) => c.nome.trim().length < 3).length;
    if (faltando) return telaNomesDosIngressos(`Falta o nome de ${faltando} convidado(s).`);
    await confirmarCompraDoEvento();
  });
}

/** Mostra a conta e cobra. */
async function confirmarCompraDoEvento() {
  app.innerHTML = `<div class="entrar-caixa">${marca()}<div class="cartao"><div class="vazio">Preparando o pagamento…</div></div></div>`;
  const itens = [{ festa: compraEvento.festa, quantidade: compraEvento.quantidade }];

  try {
    const previa = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/simular`, {
      method: 'POST',
      body: JSON.stringify({ itens, forma: compraEvento.forma, parcelasCartao: compraEvento.parcelas }),
    });

    const compra = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/comprar`, {
      method: 'POST',
      body: JSON.stringify({
        itens,
        forma: compraEvento.forma,
        parcelasCartao: compraEvento.parcelas,
        nomes: compraEvento.nomes.map((c) => ({
          nome: c.nome.trim(),
          documento: c.documento.trim() || null,
          telefone: c.telefone.trim() || null,
        })),
      }),
    });

    telaPagamentoDoEvento(compra, previa);
  } catch (e) {
    telaNomesDosIngressos(e.message);
  }
}

/** O Pix ou o cartão, e o caminho para o ingresso depois de pago. */
function telaPagamentoDoEvento(compra, previa) {
  const pix = compra.forma === 'pix';
  // PIX DE TESTE TEM DE SE ANUNCIAR (20/10/2026).
  //
  // Na turma de teste o Pix nasce e morre no CRM, e o código devolvido começa
  // com `SIMULACAO-NAO-PAGUE`. A tela o mostrava como qualquer outro, dentro
  // de "Copie o código e pague no seu banco" — e quem estava testando tentou
  // pagar, achou que o sistema estava quebrado e ficou com a compra pendurada.
  // O código já era visivelmente falso; o que faltava era a tela dizer isso.
  const pixDeTeste = pix && String(compra.pixCopiaECola ?? '').startsWith('SIMULACAO');
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">${escapar(compraEvento.evento.nome)}</div>
        <h1>${pix ? 'Pague com <span class="grifo">Pix</span>' : 'Pague no <span class="grifo">cartão</span>'}</h1>
        <p class="sub">${compraEvento.quantidade} convite(s) · <b>${escapar(brl(compra.valor))}</b></p>

        ${pixDeTeste ? `
          <div class="aviso-teste">
            <b>Este é um Pix de teste.</b> Esta turma está em modo de avaliação:
            o código abaixo não é cobrável e nenhum banco vai aceitá-lo. Para um
            pagamento de verdade, volte e escolha o cartão.
          </div>
        ` : ''}

        ${pix && compra.pixCopiaECola ? `
          <div class="campo">
            <label for="pix">${pixDeTeste ? 'Código de teste (não pague)' : 'Copie o código e pague no seu banco'}</label>
            <textarea id="pix" class="pix-codigo" readonly rows="4">${escapar(compra.pixCopiaECola)}</textarea>
          </div>
          <button class="botao" id="copiar">Copiar código Pix</button>
          ${compra.pixExpiraEm ? `<p class="rodape-nota">O código vale até ${escapar(dataCurta(compra.pixExpiraEm))}.</p>` : ''}
        ` : `
          <a class="botao" href="${escapar(compra.url)}" target="_blank" rel="noopener">Abrir o pagamento</a>
        `}

        <p class="rodape-nota" style="margin-top:12px">
          Assim que o pagamento cair, você assina o aditivo por e-mail e o ingresso fica disponível aqui.
          Protocolo da compra guardado — toque em “Já paguei” para conferir.
        </p>
        <button class="botao secundario" id="conferir" style="margin-top:10px">Já paguei, ver meu ingresso</button>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#copiar')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(compra.pixCopiaECola);
      avisar('Código copiado');
    } catch {
      avisar('Copie o código da caixa acima');
    }
  });
  app.querySelector('#conferir').addEventListener('click', async (ev) => {
    // POR QUE NÃO ENTROU (03/11/2026).
    //
    // A página da operadora diz só "Transação não processada. Refused.", e
    // quem lê isso tenta de novo achando que o site falhou — uma formanda
    // tentou dez vezes em cinco dias, sempre recusada por limite. O motivo
    // vem no código da resposta; aqui ele vira frase antes de a pessoa cair
    // na tela do ingresso e não achar ingresso nenhum.
    const botao = ev.currentTarget;
    botao.disabled = true;
    try {
      const sit = await pedirComAcesso(
        `/${encodeURIComponent(compraEvento.token)}/compra/${encodeURIComponent(compra.compraId)}/cartao`,
      );
      if (sit?.estado === 'recusado' && sit.recusa) {
        return telaCartaoRecusado(compra, sit);
      }
    } catch (_) {
      /* não saber o motivo não pode travar o caminho de sempre */
    } finally {
      botao.disabled = false;
    }
    telaIngressoDoEvento(compra.compraId);
  });
}

/**
 * O CARTÃO FOI RECUSADO, E POR QUÊ.
 *
 * O que a pessoa precisa em dez segundos: que não foi o site, qual foi o
 * motivo, e o que fazer agora. O botão de tentar de novo só aparece quando
 * insistir tem chance — senão ele é um convite a repetir o erro.
 */
function telaCartaoRecusado(compra, sit) {
  const r = sit.recusa;
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">Pagamento não aprovado</div>
        <h1>O cartão foi <span class="grifo">recusado</span></h1>
        <p class="sub">${escapar(r.frase)}</p>
        <p class="sub" style="margin-top:6px">${escapar(r.saida)}</p>
        ${r.outroCartaoAdianta ? `
          <p class="sub" style="margin-top:6px">
            A cobrança continua valendo — dá para passar outro cartão nela mesma, sem refazer a compra.
          </p>` : ''}

        ${/*
          A MESMA COBRANÇA ACEITA OUTRO CARTÃO (03/11/2026).

          A fatura continua aberta depois da recusa — foi assim que a Maria
          Clara pôde tentar dez vezes. Então, quando o problema é o cartão
          (limite, vencido, bloqueado), o caminho mais curto não é refazer a
          compra: é abrir a MESMA cobrança e passar outro cartão.

          "Tentar de novo" é outra coisa: só aparece quando insistir no mesmo
          cartão tem chance, que é falha momentânea do banco.
        */''}
        ${r.insistirAdianta && sit.url ? `
          <a class="botao" href="${escapar(sit.url)}" target="_blank" rel="noopener" style="margin-top:14px">
            Tentar de novo
          </a>` : ''}
        ${r.outroCartaoAdianta && sit.url ? `
          <a class="botao ${r.insistirAdianta ? 'secundario' : ''}" href="${escapar(sit.url)}"
             target="_blank" rel="noopener" style="margin-top:${r.insistirAdianta ? '10' : '14'}px">
            Tentar com outro cartão
          </a>` : ''}
        <button class="botao secundario" id="trocar-forma" style="margin-top:10px">
          Pagar com Pix
        </button>
        <button class="botao secundario" id="voltar-recusa" style="margin-top:10px">Voltar</button>

        ${r.codigo ? `<p class="rodape-nota" style="margin-top:12px">
          Se falar com o seu banco, o código da recusa é <b>${escapar(r.codigo)}</b>.
        </p>` : ''}
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#trocar-forma').addEventListener('click', () => telaComprarIngresso());
  app.querySelector('#voltar-recusa').addEventListener('click', () => voltarDaNomeacao());
}

/** O ingresso: protocolo, códigos e o PDF. */
/** O PDF dos ingressos desta compra, como arquivo. */
async function pdfDaCompra(compraId) {
  const base = baseEventoPublico();
  const r = await fetch(`${base}/${encodeURIComponent(compraEvento.token)}/compra/${encodeURIComponent(compraId)}/pdf`, {
    headers: { authorization: `Bearer ${compraEvento.acesso}` },
  });
  if (!r.ok) throw new Error('falha');
  return r.blob();
}

/**
 * MANDAR O INGRESSO PARA QUEM VAI USAR (22/10/2026).
 *
 * O convite é comprado pelo formando e usado por outra pessoa. Até aqui o
 * caminho era baixar o PDF e descobrir sozinho como repassar — num celular,
 * achar o arquivo baixado para anexar no WhatsApp já é obstáculo.
 *
 * Então o envio usa o compartilhamento do próprio aparelho, com o arquivo
 * anexado: no celular ele abre a lista de contatos do WhatsApp e manda o PDF
 * direto. Onde isso não existe — navegador de computador, em geral —, o
 * arquivo é baixado, que é o que dá para fazer ali.
 *
 * O servidor não manda por nós de propósito: o convidado não tem e-mail
 * cadastrado (só nome, documento e telefone), e mandar por WhatsApp exigiria
 * um modelo de mensagem aprovado pela Meta, que não existe para ingresso.
 * Quem tem a relação com o convidado é o formando.
 */
async function enviarIngresso(compraId, protocolo, festa) {
  let blob;
  try {
    blob = await pdfDaCompra(compraId);
  } catch {
    return avisar('Não foi possível gerar o PDF agora');
  }

  const nome = `ingresso-${protocolo}.pdf`;
  const arquivo = new File([blob], nome, { type: 'application/pdf' });
  const texto = `Seu ingresso para ${festa}. Apresente na entrada, impresso ou na tela do celular.`;

  if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
    try {
      await navigator.share({ files: [arquivo], title: 'Ingresso', text: texto });
      return;
    } catch (e) {
      // Cancelar o compartilhamento não é erro: a pessoa mudou de ideia, e
      // baixar o arquivo por cima disso seria fazer o que ela desfez.
      if (e && e.name === 'AbortError') return;
    }
  }

  baixarBlob(blob, nome);
  avisar('Ingresso baixado — anexe no WhatsApp do convidado');
}

/** Salva um arquivo que já está na mão. */
function baixarBlob(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

async function telaIngressoDoEvento(compraId) {
  app.innerHTML = `<div class="entrar-caixa">${marca()}<div class="cartao"><div class="vazio">Buscando seu ingresso…</div></div></div>`;

  let c;
  try {
    c = await pedirComAcesso(`/${encodeURIComponent(compraEvento.token)}/compra/${encodeURIComponent(compraId)}`);
  } catch (e) {
    app.innerHTML = `<div class="entrar-caixa">${marca()}<div class="cartao">
      <h1>Ainda <span class="grifo">não</span></h1>
      <p class="sub">${escapar(e.message)}</p>
      <button class="botao" id="tentar">Tentar de novo</button></div>${notaRodape()}</div>`;
    app.querySelector('#tentar').addEventListener('click', () => telaIngressoDoEvento(compraId));
    return;
  }

  const pago = !!c.pagoEm;
  // SEM INGRESSO NÃO SE OFERECE O PDF (20/10/2026).
  //
  // O botão "Baixar ingresso em PDF" aparecia sempre, inclusive quando a
  // compra ainda não tinha convite nenhum — e aí o arquivo baixava em branco.
  // Quem estava do outro lado tinha pago, assinado, e recebeu uma folha
  // vazia; parecia sistema quebrado, e era só uma etapa que faltava.
  // Enquanto o ingresso não existe, o lugar do botão é do "Atualizar", com a
  // frase que diz o que está faltando.
  const temIngresso = c.ingressos.length > 0;
  app.className = 'entrar';
  app.innerHTML = `
    <div class="entrar-caixa">
      ${marca()}
      <div class="cartao">
        <div class="kicker">Protocolo ${escapar(c.protocolo)}</div>
        <h1>${pago ? 'Ingresso <span class="grifo">confirmado</span>' : 'Pagamento <span class="grifo">pendente</span>'}</h1>
        <p class="sub">
          ${escapar(c.festa.nome)} · ${escapar(c.festa.data ? dataLonga(c.festa.data) : 'data a confirmar')}
          ${c.festa.hora ? ` · ${escapar(faixaDeHorario(c.festa.hora, c.festa.horaFim))}` : ''}
        </p>

        ${!pago ? `
          <div class="faixa alerta"><div>
            Ainda não recebemos a confirmação do pagamento. Se você acabou de pagar, aguarde alguns minutos e
            atualize esta página.
          </div></div>` : ''}

        ${c.assinaturaUrl && !c.assinadoEm ? `
          <div class="faixa"><div>
            Falta <b>assinar o aditivo</b> — ele formaliza a compra no seu contrato.
            <br><a class="link-inline" href="${escapar(c.assinaturaUrl)}" target="_blank" rel="noopener">assinar agora</a>
          </div></div>` : ''}

        ${c.ingressos.map((i) => `
          <div class="convite-item">
            <div class="convite-cab">
              <div>
                <b>${escapar(i.convidado)}</b>
                ${i.documento ? `<span class="convite-sub">${escapar(i.documento)}</span>` : ''}
              </div>
              <code class="pix-codigo" style="font-size:1.05rem">${escapar(i.codigo)}</code>
            </div>
          </div>`).join('')}

        ${temIngresso ? `
          <button class="botao" id="enviar" style="margin-top:12px">Enviar para o convidado</button>
          <button class="botao secundario" id="baixar" style="margin-top:10px">Baixar em PDF</button>
          <button class="botao secundario" id="comprar-mais" style="margin-top:10px">Comprar outro convite</button>
          <button class="botao secundario" id="atualizar" style="margin-top:10px">Atualizar</button>
        ` : `
          <div class="faixa"><div>
            O ingresso aparece aqui assim que o aditivo for assinado pelos dois lados.
            Se você acabou de assinar, toque em atualizar.
          </div></div>
          <button class="botao" id="atualizar" style="margin-top:12px">Atualizar</button>
        `}

        <p class="rodape-nota" style="margin-top:10px">
          Apresente o ingresso na entrada, impresso ou na tela do celular.
          ${c.festa.regrasEntrada ? escapar(c.festa.regrasEntrada) : ''}
        </p>
      </div>
      ${notaRodape()}
    </div>`;

  app.querySelector('#atualizar').addEventListener('click', () => telaIngressoDoEvento(compraId));

  // COMPRAR DE NOVO SEM REFAZER O LOGIN (20/10/2026).
  //
  // Quem comprou um convite e descobre que precisa de outro tinha de fechar a
  // página e voltar pelo link, repetindo CPF e código. O acesso já está na
  // mão: o que muda é a compra, não quem está comprando.
  //
  // A quantidade e os nomes voltam ao começo de propósito — são de uma compra
  // que acabou. O que a tela seguinte disser sobre preço, teto e prazo
  // continua vindo do servidor, como em qualquer outra compra.
  app.querySelector('#comprar-mais')?.addEventListener('click', () => {
    compraEvento.quantidade = 1;
    compraEvento.nomes = [];
    telaComprarIngresso();
  });

  app.querySelector('#enviar')?.addEventListener('click', () =>
    enviarIngresso(compraId, c.protocolo, c.festa.nome),
  );

  app.querySelector('#baixar')?.addEventListener('click', async () => {
    try {
      baixarBlob(await pdfDaCompra(compraId), `ingresso-${c.protocolo}.pdf`);
    } catch {
      avisar('Não foi possível gerar o PDF agora');
    }
  });
}
