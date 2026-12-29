import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import { readFileSync } from "node:fs";

// O navegador nunca vê a chave nem o endereço: só o servidor deste Espaço fala com o MultBot, dentro da própria máquina.
export const privileged = definePrivilegedContracts({
  acessoLocal: {
    request: z.object({}),
    response: z.object({ endereco: z.string(), chave: z.string() }),
    timeoutMs: 5_000,
  },
});

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  acessoLocal() {
    const env = process.env;
    const pasta = env.USER_DATA_PATH || `${env.HOME || "/home/hatch"}/.multbot`;
    let chave = "";
    try {
      chave = readFileSync(`${pasta}/.chave_local`, "utf8").trim();
    } catch {
      // MultBot ainda não instalado: a tela explica.
    }
    return { endereco: `http://127.0.0.1:${env.MULTBOT_PORTA || "3701"}`, chave };
  },
});
