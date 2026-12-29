# MultBot 🚀

> **Enterprise Edition** - Automação de WhatsApp, CRM e IA Integrada.

O **MultBot** é uma plataforma robusta para gerenciamento de múltiplos atendimentos via WhatsApp, integrando inteligência artificial (OpenRouter), CRM tipo Kanban e Dashboards de performance. Construído com tecnologias modernas para garantir escalabilidade e facilidade de manutenção.

## 🛠️ Stack Tecnológica

| Camada | Tecnologia | Detalhes |
| :--- | :--- | :--- |
| **Frontend** | React 19 + Vite | TypeScript, TailwindCSS v3, Recharts, Drag & Drop. |
| **Desktop** | Electron 45 | Wrapper para criar o executável Windows. |
| **Backend** | Node.js (Express 5) | API REST, Socket.IO, SQLite. |
| **WhatsApp** | Baileys | Biblioteca low-level para conexão WhatsApp Web. |
| **Qualidade** | ESLint + Prettier | Vitest (Unit) + Playwright (E2E). |

---

## 🚀 Como Iniciar

### Pré-requisitos
- Node.js **22.22+** (recomendado: 24 LTS).

### 1. Instalação
O projeto utiliza uma estrutura híbrida (Raiz = Frontend/Electron, Pasta `server` = Backend). É necessário instalar dependências em ambos.

```bash
# 1. Instalar dependências da raiz (Frontend/Electron)
npm install

# 2. Instalar dependências do servidor (Backend)
cd server
npm install
cd ..
```

### 2. Configuração (.env)
Copie o arquivo de exemplo e configure suas chaves (se necessário):
```bash
cp .env.example server/.env
```
> A chave da OpenRouter é informada em cada bot, pelo painel.

Crie o administrador (o e-mail de `MASTER_ADMIN_EMAIL` não pode ser cadastrado pela tela):
```bash
cd server
npm run create-admin
```

### 3. Executando em Desenvolvimento
Para desenvolver, você precisa rodar o servidor e o frontend simultaneamente.

**Terminal 1 (Backend):**
```bash
cd server
npm run dev
# Roda na porta 3001
```

**Terminal 2 (Frontend):**
```bash
npm run dev
# Roda na porta 3000
```

### 4. Executando como Desktop App (Electron)
Para testar a versão final empacotada em desenvolvimento:
```bash
npm run electron:dev
```

---

## 🧪 Testes e Qualidade

O projeto possui um pipeline de CI/CD rigoroso. Antes de commitar, execute:

```bash
# Verificar e corrigir estilo de código
npm run format
npm run lint

# Rodar testes unitários (Utilitários)
npm run test

# Rodar testes do backend
npm run test:server

# Rodar testes E2E (Simula navegação)
npm run test:e2e
```

## ✨ Novidades da 3.0

- **Copiloto do atendente** no Chat ao Vivo: resume a conversa e sugere a próxima resposta, que você revisa antes de enviar.
- **Detecção de atendimento humano**: se alguém responde pelo celular, o robô pausa naquela conversa.
- **Mensagens agrupadas**: várias mensagens seguidas do cliente recebem uma resposta só.
- **Modelo reserva de IA**: se o modelo principal falhar, outro assume.
- **Descadastro**: quem responde SAIR não recebe mais disparos; VOLTAR reativa.
- **Webhooks assinados** (HMAC) e API com login em todas as rotas.
- **Radar**: lista as conversas que podem se perder (cliente esperando, insatisfeito, negócio quente parado) e avisa a equipe.
- **Automações** QUANDO / SE / ENTÃO, com intervalo por contato e histórico. Nascem desligadas.
- **Evolução da IA**: mostra o que ela não soube responder. Você ensina uma vez e ela passa a usar. Mostra também o custo por tipo de uso.
- **Memória do cliente**: anotações da IA e da equipe usadas nas próximas conversas.
- **Proteção & Ritmo**: confere preços e descontos antes de enviar, para conversas entre robôs, controla horário de atendimento, limite diário, aquecimento de número novo e limite mensal de gasto com IA.
- **Privacidade (LGPD)**: exporta ou apaga os dados de um contato direto no Chat Interno.
- **Cópia de segurança diária** do banco, com as 7 mais recentes na pasta `backups`, ao lado do `database.sqlite`: a raiz do projeto no servidor, a pasta de dados do aplicativo (em `%APPDATA%`) no Windows. É no mesmo disco: copie para fora de tempos em tempos.

Parte destas ideias foi inspirada no [DeskcommCRM](https://github.com/melgarafael/DeskcommCRM), de Rafael Melgaço (licença MIT). O código aqui foi escrito do zero.

### Restaurar uma cópia de segurança

1. Feche o MultBot.
2. **Mova** (não copie) para outro lugar os arquivos `database.sqlite`, `database.sqlite-wal` e `database.sqlite-shm`. Um `-wal` antigo ao lado da cópia estraga o banco.
3. Copie `backups/multbot-AAAA-MM-DD.sqlite` para o lugar do banco, com o nome `database.sqlite`.
4. Abra o MultBot. Contatos apagados depois da data da cópia voltam e precisam ser apagados de novo.

## 📂 Estrutura de Diretórios

```
/
├── .github/          # Workflows de CI/CD
├── electron/         # Processo Main do Electron
├── server/           # Backend (API + Socket + WhatsApp)
│   ├── services/     # Lógica de negócio (CRM, IA, Logs)
│   └── logs/         # Arquivos de log (em produção)
├── src/              # Frontend (React)
│   ├── components/   # UI Kit e Funcionalidades (Kanban, Chat)
│   ├── services/     # Comunicação com API/Socket
│   └── utils/        # Formatadores e Helpers
└── tests/            # Testes End-to-End (Playwright)
```

## 📝 Logs e Observabilidade
Em produção, os logs são salvos em `server/logs/combined.log` no formato JSON estruturado, contendo `requestId`, duração e status HTTP para rastreabilidade total.

---

**Versão:** 3.0.0
