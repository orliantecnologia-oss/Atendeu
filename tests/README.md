# Testes

| Comando | O que cobre |
| :-- | :-- |
| `npm run test:server` | Backend: login, isolamento entre empresas, pagamentos, robô, agenda, pedidos, disparos |
| `npm test` | Funções do frontend |
| `npm run test:e2e` | Painel no navegador, com servidor e banco descartáveis |

O e2e usa as portas 3000 e 3001; feche o sistema antes. Na primeira vez rode `npx playwright install chromium`,
ou use o Chrome instalado com a variável `PW_CHANNEL=chrome`.

Nenhum teste fala com WhatsApp, OpenRouter ou Efí de verdade.

`load/stress.yml` é um roteiro antigo do Artillery, que saiu das dependências, e chama rotas que não existem mais.
