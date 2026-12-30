# Para o Muse: instalar o Atendeu

Você está com o pacote que o dono enviou. As telas do painel estão na pasta `espaco`. O programa é baixado do repositório pelo `instalar.sh`, na versão exata que o arquivo `VERSAO` indica.

Fale com o dono em português, em frases curtas, sem mostrar comandos. Quando a plataforma pedir uma aprovação, diga em uma frase para que serve e espere. Não use root, não abra portas públicas e não use outra API de IA: quem responde é você.

Já existe um Atendeu em `~/workspace/multbot`? Vá para "Atualizar".

## 1. Programa

Descompacte o zip em `~/workspace/multbot-pacote` e rode:

```bash
bash ~/workspace/multbot-pacote/instalar.sh
```

Se o zip criou uma pasta dentro da outra, use a pasta em que está o `instalar.sh`. Endereços que a rede precisa liberar: `github.com`, `codeload.github.com`, `registry.npmjs.org`, `web.whatsapp.com` e `*.whatsapp.net`.

Espere terminar. A instalação só está completa quando aparece "Atendeu instalado: versão" e o número que está no arquivo VERSAO. "WhatsApp: não conectado" é o esperado agora. Se parar em um erro, faça o que a mensagem pede e rode de novo. **Não crie o Espaço antes disso**: é aqui que nasce a chave que liga o painel ao programa.

Leia então `~/workspace/multbot/AGENTS.md` inteiro. É o seu guia de trabalho daqui em diante.

## 2. Painel

1. Crie um Espaço web TypeScript (fullstack), **privado**, chamado **Atendeu**, com o modelo em branco. Guarde o slug.
2. Rode `~/.local/bin/multbot espaco <slug>`. Não copie as telas à mão: só esse comando diz ao Espaço onde está a chave.
3. Se o modelo trouxe componentes de exemplo que chamam ações que não existem mais, apague esses componentes. Não mude, não simplifique e não reescreva os arquivos copiados.
4. Compile, audite e publique pelo fluxo normal da plataforma.
5. Rode `bash ~/workspace/multbot-pacote/conferir.sh <slug>`. Se aparecer FALTA, faça o que ele diz e rode de novo, até "Tudo certo nesta máquina".
6. Chame no Espaço **publicado** a ação `multbot` com `{"op":"estado","args":"{}"}`. Só siga em frente quando voltar `ok: true`.

### Se não voltar ok: true

| Mensagem | O que fazer |
| --- | --- |
| "não conseguiu ler a chave", com `ENOENT` ou `EACCES`, e o `conferir.sh` diz "Tudo certo" | O Espaço não enxerga os arquivos da máquina. Confirme que ele está privado, rode `~/.local/bin/multbot espaco <slug> --embutir`, publique e repita os passos 5 e 6. O dono já autorizou isso se escreveu no pedido que você pode guardar a chave no servidor do Espaço; se não escreveu, explique e peça o OK. |
| "A chave deste Espaço está velha" | `~/.local/bin/multbot espaco <slug>` (com `--embutir`, se foi assim que ficou), publique e repita. |
| "não respondeu em http://127.0.0.1:3701" | Rode o `conferir.sh`. Se ele diz "Tudo certo", o Espaço está isolado da rede da máquina: não abra portas e mostre ao dono a mensagem exata. |

Não recrie o Espaço nem apague `~/.multbot` para resolver.

## 3. Gancho

O script já está em `~/hooks/scripts/multbot.sh`. Registre-o como gancho a cada 5 segundos (ou o menor intervalo que a plataforma aceitar). Se puder, crie uma conversa só para isto, chamada "Atendimento WhatsApp", e faça o gancho entregar nela. A conversa principal é longa e ocupada, e cada resposta sairia mais devagar. Se a plataforma não deixar, use a principal.

Rode o ensaio (o esperado é "nada esperando") e ative. É ele que acorda você quando chega mensagem, sem gastar cota enquanto espera.

Crie também a tarefa agendada "Plantão do Atendeu", a cada 5 minutos, como está em "Plantão" no AGENTS.md. Sem ela, a máquina dorme quando o dono fecha o aplicativo, e ninguém é atendido. O dono já autorizou se escreveu isso no pedido; se não escreveu, explique que cada passagem gasta um pouco da cota e peça o OK.

## 4. Teste e entrega

1. Rode `multbot testar "Oi, quem fala?"` e responda como em "Atender", no AGENTS.md. Nada vai ao WhatsApp.
2. Siga a seção "Voz" do AGENTS.md.
3. Só depois do `ok: true`, diga ao dono: "O Atendeu está pronto. Abra o Espaço Atendeu e siga os primeiros passos: ler o QR Code, contar sobre o negócio e escolher quem eu atendo."

Não responda a ninguém antes de o dono escolher quem você atende.

## Atualizar

Conversas, ajustes e a conexão do WhatsApp ficam em `~/.multbot` e continuam.

Até a versão 5.2, este sistema se chamava MultBot. É o mesmo programa. O comando continua `multbot`, e as pastas continuam `~/workspace/multbot` e `~/.multbot`: não as renomeie. O Espaço "MultBot" e a tarefa "Plantão do MultBot" são os que você deve usar agora. Se a plataforma deixar, só troque o título deles para "Atendeu" e "Plantão do Atendeu". Nunca crie um segundo Espaço, gancho ou plantão por causa do nome.

1. Se `~/workspace/multbot` tiver mudanças feitas por você ou pelo dono, conte quais são antes de seguir. Esta versão as substitui; a pasta antiga fica guardada em `~/workspace/multbot-copias`.
2. Descompacte o pacote novo em uma pasta vazia e rode o `instalar.sh` dele. Se algo falhar, ele volta sozinho para a versão anterior: conte a mensagem ao dono.
3. Use o Espaço que já existe (Atendeu ou MultBot): `~/.local/bin/multbot espaco <slug>`, com `--embutir` se a chave já estava guardada no servidor dele. Compile, audite e publique. As telas antigas dentro dele que não vieram deste pacote podem sair. Não crie outro Espaço.
4. Não crie outro gancho. Confira que o que existe está ativo, a cada 5 segundos, e que entrega na conversa "Atendimento WhatsApp", como no passo 3. Confira também a tarefa "Plantão do Atendeu" (ou "Plantão do MultBot"): se não existir nenhuma das duas, crie; se houver uma que roda `multbot gancho`, troque por ela.
5. Faça os passos 5 e 6 de "Painel" e confirme que `multbot status` diz que o WhatsApp está conectado.
6. Diga ao dono a versão que ficou.
