# MultBot pessoal

O seu WhatsApp respondido pelo Muse, com a cota da sua própria conta. Sem OpenRouter, sem página de vendas, sem licença.

**[Guia de instalação e texto para colar no Muse](muse/INSTALAR.md)**

## Como funciona

1. O MultBot roda na máquina do Muse e se conecta ao WhatsApp como um aparelho vinculado, por QR Code.
2. Chega uma mensagem de um contato autorizado. Um gancho acorda o Muse, só quando há algo a responder.
3. O Muse lê a conversa e escreve. O MultBot confere (preços e links que você nunca informou são barrados) e envia, ou guarda para você aprovar.
4. Você acompanha tudo no Espaço **MultBot**, dentro do Muse.

| Pasta | O que é |
| --- | --- |
| [`server/`](server) | conexão com o WhatsApp, banco e linha de comando `multbot` |
| [`espaco/`](espaco) | o painel que aparece em Espaços |
| [`muse/`](muse) | guia de instalação e gancho |
| [`painel/`](painel) | painel completo já compilado (CRM, agenda, campanhas), só na própria máquina: `multbot painel` |
| [`src/`](src) | código do painel completo |
| [`AGENTS.md`](AGENTS.md) | instruções que o Muse segue |

Os dados ficam em `~/.multbot`, fora do repositório.

## Requisitos

Node.js 22.16 ou mais novo. Nada é compilado na instalação, e o processo usa pouca memória. Para usar fora do Muse: `bash instalar.sh`, ou, no Windows, `npm ci --omit=dev --prefix server` e `multbot iniciar`.

## Desenvolver

```bash
npm ci && npm ci --prefix server
npm run typecheck && npm run lint -- --quiet && npm test && npm run test:server
npm run build      # atualiza painel/, que vai junto no commit
npm run test:e2e
```

## Aviso

O WhatsApp não autoriza robôs em contas comuns e pode bloquear o número: prefira um secundário. O formato dos Espaços do Muse não tem documentação pública completa. Este projeto não tem vínculo com a Meta.
