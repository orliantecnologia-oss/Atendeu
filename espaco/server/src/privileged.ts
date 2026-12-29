import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import { readFileSync } from "node:fs";

// Preenchidos por "multbot espaco <slug>" nesta máquina.
const ARQUIVO_DA_CHAVE = "";
const CHAVE_EMBUTIDA = "";

// O navegador nunca vê a chave nem o endereço: só o servidor deste Espaço fala com o MultBot, dentro da própria máquina.
export const privileged = definePrivilegedContracts({
  acessoLocal: {
    request: z.object({}),
    response: z.object({ endereco: z.string(), chave: z.string(), problema: z.string() }),
    timeoutMs: 5_000,
  },
});

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  acessoLocal() {
    const env = process.env;
    const endereco = `http://127.0.0.1:${env.MULTBOT_PORTA || "3701"}`;
    const casas = [env.HOME, "/home/hatch"].filter(Boolean);
    const lugares = [
      env.MULTBOT_ARQUIVO_CHAVE,
      ARQUIVO_DA_CHAVE,
      ...casas.map((casa) => `${casa}/workspace/multbot-painel/chave`),
      ...casas.map((casa) => `${casa}/.multbot/.chave_espaco`),
    ].filter((lugar): lugar is string => !!lugar);
    const problemas: string[] = [];
    for (const lugar of new Set(lugares)) {
      try {
        const chave = readFileSync(lugar, "utf8").trim();
        if (chave) return { endereco, chave, problema: "" };
        problemas.push(`${lugar}: vazio`);
      } catch (e) {
        problemas.push(`${lugar}: ${(e as { code?: string }).code ?? "erro"}`);
      }
    }
    return { endereco, chave: CHAVE_EMBUTIDA, problema: problemas.join("; ") };
  },
});
