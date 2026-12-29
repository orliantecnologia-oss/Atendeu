import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import "./painel.css";

/** Painel do MultBot. O mesmo arquivo roda no Espaço do Muse e na aba "Muse" do painel local. */

export interface Estado {
  connected: boolean;
  paired: boolean;
  qr: string | null;
  busy: boolean;
  pairing: { code: string; phone: string } | null;
  error: string | null;
  phone: string | null;
  active: boolean;
  provider: "agent" | "openrouter";
  agentMode: "auto" | "approve";
  audience: "list" | "all";
  authorized: string[];
  ownerName: string;
  persona: string;
  strangers: { phone: string; name: string; at: number }[];
  lastSeen: { gancho: number | null; leitura: number | null; resposta: number | null };
  queue: { ref: string; name: string; phone: string; since: number; text: string; draft: string | null; writing: boolean }[];
  test: { role: string; content: string; timestamp: number }[];
  conversations: { chat: string; name: string; phone: string; paused: boolean; needsYou: boolean; last: string; at: number }[];
  messages: { id: number; role: string; content: string; timestamp: number }[];
}
export type Chamar = (op: string, args?: Record<string, unknown>) => Promise<Estado>;
type Fazer = (op: string, args?: Record<string, unknown>) => Promise<boolean>;

const telefone = (d: string) => {
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${d}`;
};
const hora = (t: number) => {
  const d = new Date(t);
  const mesmoDia = d.toDateString() === new Date().toDateString();
  return d.toLocaleString("pt-BR", mesmoDia ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};
const ha = (t: number) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? "agora há pouco" : s < 3600 ? `há ${Math.round(s / 60)} min` : `há ${Math.round(s / 3600)} h`;
};

export function Painel({ chamar }: { chamar: Chamar }) {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [erro, setErro] = useState("");
  const [foraDoAr, setForaDoAr] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [aba, setAba] = useState<"inicio" | "conversas" | "ajustes">("inicio");
  const [aberta, setAberta] = useState<string | null>(null);
  const pedido = useRef(0);

  const consultar = useCallback(
    async (op: string, args: Record<string, unknown> = {}) => {
      const numero = ++pedido.current;
      const novo = await chamar(op, aberta ? { ...args, aberta } : args);
      if (numero === pedido.current) setEstado(novo); // uma resposta atrasada não apaga a mais nova
      setForaDoAr("");
    },
    [chamar, aberta],
  );

  const aguardandoCelular = !!estado && !estado.connected && (estado.busy || !!estado.qr);
  useEffect(() => {
    let vivo = true;
    let timer = 0;
    const ciclo = async () => {
      if (!document.hidden) {
        try {
          await consultar("estado");
        } catch (e) {
          if (vivo) setForaDoAr((e as Error).message);
        }
      }
      // O QR Code muda a cada 20 s: enquanto ele está na tela, a consulta é mais rápida.
      if (vivo) timer = window.setTimeout(ciclo, aguardandoCelular ? 2000 : 4000);
    };
    void ciclo();
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [consultar, aguardandoCelular]);

  const fazer: Fazer = async (op, args) => {
    setOcupado(true);
    setErro("");
    try {
      await consultar(op, args);
      return true;
    } catch (e) {
      setErro((e as Error).message);
      return false;
    } finally {
      setOcupado(false);
    }
  };

  if (!estado) {
    return (
      <div className="mb">
        <p className={foraDoAr ? "mb-aviso mb-ruim" : "mb-fraco"}>{foraDoAr || "Abrindo o MultBot..."}</p>
      </div>
    );
  }

  const rascunhos = estado.queue.filter((q) => q.draft).length;
  const situacao = estado.connected ? (estado.active ? "Respondendo" : "Conectado, respostas desligadas") : estado.paired ? "Reconectando" : "WhatsApp não conectado";
  return (
    <div className="mb" aria-busy={ocupado}>
      <header className="mb-topo">
        <div>
          <h1>MultBot</h1>
          <p className="mb-situacao">
            <span className={`mb-ponto ${estado.connected ? (estado.active ? "mb-ok" : "mb-meio") : "mb-fora"}`} />
            {situacao}
            {estado.phone && ` em ${estado.phone}`}
          </p>
        </div>
        {estado.paired && (
          <Chave rotulo="Respostas" ligada={estado.active} trava={ocupado} mudar={(valor) => fazer("ativo", { valor })} />
        )}
      </header>

      {foraDoAr && <p className="mb-aviso mb-ruim" role="alert">{foraDoAr}</p>}
      {erro && (
        <p className="mb-aviso mb-ruim" role="alert">
          {erro} <button className="mb-link" onClick={() => setErro("")}>Fechar</button>
        </p>
      )}

      {!estado.paired ? (
        <Conectar estado={estado} fazer={fazer} ocupado={ocupado} />
      ) : (
        <>
          <nav className="mb-abas">
            {([["inicio", "Início"], ["conversas", "Conversas"], ["ajustes", "Ajustes"]] as const).map(([id, nome]) => (
              <button key={id} aria-current={aba === id ? "page" : undefined} onClick={() => setAba(id)}>
                {nome}
                {id === "inicio" && rascunhos > 0 && <b className="mb-conta">{rascunhos}</b>}
              </button>
            ))}
          </nav>
          {aba === "inicio" && <Inicio estado={estado} fazer={fazer} ocupado={ocupado} />}
          {aba === "conversas" && <Conversas estado={estado} fazer={fazer} ocupado={ocupado} aberta={aberta} abrir={setAberta} />}
          {aba === "ajustes" && <Ajustes estado={estado} fazer={fazer} ocupado={ocupado} />}
        </>
      )}
    </div>
  );
}

interface Parte {
  estado: Estado;
  fazer: Fazer;
  ocupado: boolean;
}

function Conectar({ estado, fazer, ocupado }: Parte) {
  const [porNumero, setPorNumero] = useState(false);
  const [numero, setNumero] = useState("");
  const pedirCodigo = (e: FormEvent) => {
    e.preventDefault();
    void fazer("codigo", { numero });
  };
  return (
    <section className="mb-cartao mb-conectar">
      <div>
        <h2>Conecte o seu WhatsApp</h2>
        <ol>
          <li>No celular, abra o WhatsApp e toque em <b>Aparelhos conectados</b>.</li>
          <li>Toque em <b>Conectar um aparelho</b>.</li>
          <li>{porNumero ? <>Escolha <b>Conectar com número de telefone</b> e digite o código.</> : "Aponte a câmera para o QR Code."}</li>
        </ol>
        <p className="mb-fraco">Prefira um número secundário: o WhatsApp não autoriza robôs em contas comuns e pode bloquear o número.</p>
        <button className="mb-link" onClick={() => setPorNumero(!porNumero)}>
          {porNumero ? "Usar o QR Code" : "Está só com o celular? Conecte com um código"}
        </button>
      </div>
      <div className="mb-quadro">
        {porNumero ? (
          estado.pairing ? (
            <>
              <output className="mb-codigo">{estado.pairing.code}</output>
              <p className="mb-fraco">Para {telefone(estado.pairing.phone)}. Vale por poucos minutos.</p>
            </>
          ) : (
            <form onSubmit={pedirCodigo}>
              <label htmlFor="mb-numero">Número deste WhatsApp, com DDD</label>
              <input id="mb-numero" inputMode="tel" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="11 98765-4321" required />
              <button className="mb-principal" disabled={ocupado}>{ocupado ? "Gerando..." : "Gerar código"}</button>
            </form>
          )
        ) : estado.qr ? (
          <img src={estado.qr} alt="QR Code para conectar o WhatsApp" width={264} height={264} />
        ) : estado.busy || ocupado ? (
          <p className="mb-fraco">Pedindo o QR Code ao WhatsApp...</p>
        ) : (
          <>
            {estado.error && <p className="mb-aviso mb-ruim">{estado.error}</p>}
            <button className="mb-principal" onClick={() => fazer("conectar")}>Mostrar QR Code</button>
          </>
        )}
      </div>
    </section>
  );
}

function Inicio({ estado, fazer, ocupado }: Parte) {
  const semNinguem = estado.audience === "list" && !estado.authorized.length;
  const gancho = estado.lastSeen.gancho;
  return (
    <>
      <section className="mb-cartao">
        <h2>Quem o Muse pode responder</h2>
        <div className="mb-opcoes">
          <Opcao nome="publico" marcada={estado.audience === "list"} trava={ocupado} escolher={() => fazer("publico", { valor: "list" })} titulo="Só quem eu autorizar" texto="As mensagens dos outros não são guardadas nem mostradas ao Muse." />
          <Opcao nome="publico" marcada={estado.audience === "all"} trava={ocupado} escolher={() => fazer("publico", { valor: "all" })} titulo="Todos que me escreverem" texto="Grupos continuam de fora." />
        </div>
        {estado.audience === "list" && <Autorizados estado={estado} fazer={fazer} ocupado={ocupado} />}
        {semNinguem && <p className="mb-aviso">Ninguém autorizado ainda: o Muse não responde a nenhuma conversa.</p>}
      </section>

      <section className="mb-cartao">
        <h2>Esperando resposta</h2>
        {estado.queue.length === 0 ? (
          <p className="mb-fraco">Nenhuma conversa esperando.</p>
        ) : (
          <ul className="mb-lista">
            {estado.queue.map((q) => <Espera key={q.ref} item={q} fazer={fazer} ocupado={ocupado} />)}
          </ul>
        )}
      </section>

      <section className="mb-cartao">
        <h2>Testar sem usar o WhatsApp</h2>
        <Teste estado={estado} fazer={fazer} ocupado={ocupado} />
        <p className="mb-fraco">
          {estado.provider !== "agent"
            ? "As respostas estão saindo pela OpenRouter, não pelo Muse."
            : gancho
              ? `O aviso automático ao Muse funcionou ${ha(gancho)}.`
              : "O aviso automático ao Muse ainda não rodou. Peça a ele: \"ative o gancho do MultBot\"."}
        </p>
      </section>
    </>
  );
}

function Autorizados({ estado, fazer, ocupado }: Parte) {
  const [numeros, setNumeros] = useState("");
  const incluir = async (e: FormEvent) => {
    e.preventDefault();
    if (await fazer("autorizar", { numeros })) setNumeros("");
  };
  return (
    <>
      <ul className="mb-fichas">
        {estado.authorized.map((n) => (
          <li key={n}>
            {telefone(n)}
            <button aria-label={`Remover ${telefone(n)}`} disabled={ocupado} onClick={() => fazer("desautorizar", { numero: n })}>×</button>
          </li>
        ))}
      </ul>
      <form className="mb-linha" onSubmit={incluir}>
        <input aria-label="Números com DDD" value={numeros} onChange={(e) => setNumeros(e.target.value)} placeholder="Números com DDD, separados por vírgula" required />
        <button className="mb-principal" disabled={ocupado}>Autorizar</button>
      </form>
      {estado.strangers.length > 0 && (
        <details>
          <summary>Escreveram e ficaram sem resposta ({estado.strangers.length})</summary>
          <ul className="mb-lista">
            {estado.strangers.map((s) => (
              <li key={s.phone} className="mb-entre">
                <span>{s.name || telefone(s.phone)} <small className="mb-fraco">{s.name && telefone(s.phone)} {hora(s.at)}</small></span>
                <button disabled={ocupado} onClick={() => fazer("autorizar", { numeros: `+${s.phone}` })}>Autorizar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Espera({ item, fazer, ocupado }: { item: Estado["queue"][number]; fazer: Fazer; ocupado: boolean }) {
  const [texto, setTexto] = useState(item.draft ?? "");
  useEffect(() => setTexto(item.draft ?? ""), [item.draft]);
  return (
    <li>
      <div className="mb-entre">
        <b>{item.name}</b>
        <small className="mb-fraco">{item.draft ? "Rascunho pronto" : item.writing ? "Muse escrevendo" : `Desde ${hora(item.since)}`}</small>
      </div>
      <p className="mb-texto">{item.text}</p>
      {item.draft && (
        <>
          <textarea aria-label={`Resposta para ${item.name}`} rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} />
          <div className="mb-linha">
            <button className="mb-principal" disabled={ocupado || !texto.trim()} onClick={() => fazer("aprovar", { ref: item.ref, texto })}>Enviar</button>
            <button disabled={ocupado} onClick={() => fazer("ignorar", { ref: item.ref })}>Não responder</button>
          </div>
        </>
      )}
    </li>
  );
}

function Teste({ estado, fazer, ocupado }: Parte) {
  const [texto, setTexto] = useState("");
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (await fazer("testar", { texto })) setTexto("");
  };
  return (
    <>
      {estado.test.length > 0 && <Baloes mensagens={estado.test.map((m, i) => ({ ...m, id: i }))} />}
      <form className="mb-linha" onSubmit={enviar}>
        <input aria-label="Mensagem de teste" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva como se fosse um contato" required />
        <button disabled={ocupado}>Testar</button>
      </form>
    </>
  );
}

function Conversas({ estado, fazer, ocupado, aberta, abrir }: Parte & { aberta: string | null; abrir: (chat: string | null) => void }) {
  const [texto, setTexto] = useState("");
  const atual = estado.conversations.find((c) => c.chat === aberta);
  if (!atual) {
    return (
      <section className="mb-cartao">
        <h2>Conversas</h2>
        {estado.conversations.length === 0 ? (
          <p className="mb-fraco">As conversas dos contatos autorizados aparecem aqui.</p>
        ) : (
          <ul className="mb-lista">
            {estado.conversations.map((c) => (
              <li key={c.chat}>
                <button className="mb-conversa" onClick={() => abrir(c.chat)}>
                  <span className="mb-entre"><b>{c.name}</b><small className="mb-fraco">{hora(c.at)}</small></span>
                  <span className="mb-corta">{c.last}</span>
                  {(c.needsYou || c.paused) && <small className="mb-marca">{c.needsYou ? "Precisa de você" : "Você assumiu"}</small>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (await fazer("enviar", { chat: atual.chat, texto })) setTexto("");
  };
  return (
    <section className="mb-cartao">
      <button className="mb-link" onClick={() => abrir(null)}>← Conversas</button>
      <div className="mb-entre">
        <h2>{atual.name}</h2>
        <Chave rotulo="Muse responde" ligada={!atual.paused} trava={ocupado} mudar={(v) => fazer("pausar", { chat: atual.chat, valor: !v })} />
      </div>
      <Baloes mensagens={estado.messages} />
      <form className="mb-linha" onSubmit={enviar}>
        <input aria-label="Mensagem" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Responder você mesmo" required />
        <button className="mb-principal" disabled={ocupado}>Enviar</button>
      </form>
      <small className="mb-fraco">Ao responder, você assume a conversa e o Muse fica fora dela por 2 horas.</small>
    </section>
  );
}

function Ajustes({ estado, fazer, ocupado }: Parte) {
  const [nome, setNome] = useState(estado.ownerName);
  const [persona, setPersona] = useState(estado.persona);
  const [pergunta, setPergunta] = useState("");
  const [resposta, setResposta] = useState("");
  const [salvo, setSalvo] = useState("");
  const [sair, setSair] = useState(false);
  const enviar = (aviso: string, acao: () => Promise<boolean>) => async (e: FormEvent) => {
    e.preventDefault();
    setSalvo("");
    if (await acao()) setSalvo(aviso);
  };
  return (
    <>
      <section className="mb-cartao">
        <h2>Como as respostas saem</h2>
        <div className="mb-opcoes">
          <Opcao nome="modo" marcada={estado.agentMode === "auto"} trava={ocupado} escolher={() => fazer("modo", { valor: "auto" })} titulo="Direto" texto="O Muse escreve e o MultBot envia." />
          <Opcao nome="modo" marcada={estado.agentMode === "approve"} trava={ocupado} escolher={() => fazer("modo", { valor: "approve" })} titulo="Eu aprovo antes" texto="Cada resposta espera por você no Início." />
        </div>
      </section>
      <section className="mb-cartao">
        <h2>Instruções para o Muse</h2>
        <form onSubmit={enviar("Instruções salvas.", async () => (await fazer("dono", { nome })) && fazer("persona", { texto: persona }))}>
          <label htmlFor="mb-dono">Seu nome</label>
          <input id="mb-dono" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} />
          <label htmlFor="mb-persona">Como ele deve atender</label>
          <textarea id="mb-persona" rows={9} value={persona} onChange={(e) => setPersona(e.target.value)} maxLength={12000} />
          <small className="mb-fraco">{"{DONO}"} vira o seu nome.</small>
          <button className="mb-principal" disabled={ocupado}>Salvar instruções</button>
        </form>
      </section>
      <section className="mb-cartao">
        <h2>Ensinar uma resposta</h2>
        <form
          onSubmit={enviar("Resposta ensinada.", async () => {
            const ok = await fazer("ensinar", { pergunta, resposta });
            if (ok) {
              setPergunta("");
              setResposta("");
            }
            return ok;
          })}
        >
          <label htmlFor="mb-pergunta">Quando perguntarem</label>
          <input id="mb-pergunta" value={pergunta} onChange={(e) => setPergunta(e.target.value)} placeholder="Qual é o endereço do escritório?" required />
          <label htmlFor="mb-resposta">Responder com</label>
          <textarea id="mb-resposta" rows={3} value={resposta} onChange={(e) => setResposta(e.target.value)} required />
          <button disabled={ocupado}>Ensinar</button>
        </form>
      </section>
      {salvo && <p className="mb-aviso mb-bom" role="status">{salvo}</p>}
      <section className="mb-cartao mb-entre">
        <span>{sair ? "Desvincular este WhatsApp? Para voltar, será preciso ler outro QR Code." : "Trocar de número ou parar de usar"}</span>
        <span className="mb-linha">
          {sair && <button onClick={() => setSair(false)}>Manter</button>}
          <button className="mb-perigo" disabled={ocupado} onClick={() => (sair ? fazer("desconectar") : setSair(true))}>Desconectar</button>
        </span>
      </section>
    </>
  );
}

function Baloes({ mensagens }: { mensagens: { id: number; role: string; content: string; timestamp: number }[] }) {
  const fim = useRef<HTMLDivElement>(null);
  const ultima = mensagens[mensagens.length - 1]?.timestamp;
  useEffect(() => {
    const caixa = fim.current;
    if (caixa) caixa.scrollTop = caixa.scrollHeight;
  }, [ultima]);
  return (
    <div className="mb-baloes" ref={fim}>
      {mensagens.map((m) => (
        <p key={m.id} className={m.role === "assistant" ? "mb-nosso" : ""}>
          {m.content}
          <small>{hora(m.timestamp)}</small>
        </p>
      ))}
    </div>
  );
}

function Opcao(p: { nome: string; marcada: boolean; trava: boolean; escolher: () => void; titulo: string; texto: ReactNode }) {
  return (
    <label className="mb-opcao">
      <input type="radio" name={`mb-${p.nome}`} checked={p.marcada} disabled={p.trava} onChange={p.escolher} />
      <span><b>{p.titulo}</b><small>{p.texto}</small></span>
    </label>
  );
}

function Chave(p: { rotulo: string; ligada: boolean; trava: boolean; mudar: (valor: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={p.ligada} className="mb-chave" disabled={p.trava} onClick={() => p.mudar(!p.ligada)}>
      {p.rotulo} <i aria-hidden="true" />
    </button>
  );
}
