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
