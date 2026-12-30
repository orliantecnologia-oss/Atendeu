# MultBot

Atendimento de WhatsApp feito pelo Muse. O MultBot recebe as mensagens, o Muse escreve as respostas com a cota da própria conta e o MultBot as envia. Não há chave de API nem outro serviço no meio.

Este repositório tem o programa que roda na máquina do Muse. As telas do painel vêm no pacote de instalação, um arquivo zip com o texto para colar no Muse.

## O que ele faz

- **Conversas**: caixa de entrada com texto, áudio, foto, vídeo e documento. O dono assume quando quiser, e o Muse sai.
- **Muse**: instruções, conhecimento, perguntas ensinadas, produtos, voz e horários. Preço, desconto ou prazo que não está nas informações é barrado antes de sair.
- **Funil e contatos**: etapas, valores, etiquetas, notas, lembretes e importação de planilha.
- **Agenda**: o Muse oferece só os horários livres, marca e lembra a pessoa.
- **Prospecção**: o Muse pesquisa empresas por nicho e região, o dono aprova cada uma e o MultBot aborda aos poucos, uma vez só.
- **Disparos**: lista por planilha, TXT ou colada, versões em rodízio, ritmo com limite por dia e saída por PARAR.
- **Automações**: regras, sequências e links de entrada com QR Code.
- **Relatórios** e resumo do dia no WhatsApp do dono.

## Como funciona

1. O programa se conecta ao WhatsApp como um aparelho vinculado, por QR Code.
2. Um gancho confere a cada poucos segundos se há algo esperando e só então acorda o Muse. Esperar não gasta cota.
   Uma tarefa agendada, o plantão, evita que a máquina durma quando ninguém usa o Muse.
3. O Muse lê a conversa e responde pela linha de comando `multbot`.
4. O dono acompanha tudo no Espaço MultBot, dentro do Muse.

| Pasta | O que é |
| --- | --- |
| [`server/`](server) | WhatsApp, banco, regras e linha de comando |
| [`muse/`](muse) | gancho que acorda o Muse |
| [`AGENTS.md`](AGENTS.md) | instruções que o Muse segue |
| [`pacote/`](pacote) | instalador e guia que vão no zip, sem as telas |
| [`tests/`](tests) | ensaios da instalação em Ubuntu |

Os dados ficam em `~/.multbot`, fora do repositório, com uma cópia de segurança por dia.

## Requisitos

Node.js 22.16 ou mais novo. Nada é compilado na instalação.

## Desenvolver

```bash
npm ci --prefix server
npm test --prefix server
npm run lint --prefix server
```

## Avisos

O MultBot usa a mesma conexão do WhatsApp no computador, e não a API oficial da Meta. O WhatsApp não autoriza robôs em contas comuns e pode bloquear o número: prefira um secundário e escreva só para quem espera a sua mensagem. Este projeto não tem vínculo com a Meta.
